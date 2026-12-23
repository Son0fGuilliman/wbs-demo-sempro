// kripto.js: seluruh fungsi enkripsi dan dekripsi demo WBS.
//
// Berkas ini hanya memakai BigInt dan Web Cryptography API, tanpa library
// tambahan, sehingga dapat dijalankan di browser maupun di Node.js.
//
// Isi berkas:
//   1. Pengubah format data
//   2. Aritmetika modular
//   3. Paillier: kunci, packing, enkripsi, dekripsi (untuk rekap)
//   4. ECDH + HKDF + AES-GCM (untuk uraian laporan)
//   5. Berkas kunci yang dilindungi passphrase
//
// Batasan: operasi BigInt tidak berjalan dalam waktu tetap (constant time),
// jadi kode ini untuk demo dengan data sintetis, bukan untuk laporan asli.

const BIT_KUNCI = 3072;
const PANJANG_HEX_CT = 1536;          // 768 byte, ukuran satu ciphertext Paillier
const ITERASI_PBKDF2 = 600000;
const KURVA = { name: "ECDH", namedCurve: "P-256" };

const penyandi = new TextEncoder();
const pembaca = new TextDecoder();

// ---------------------------------------------------------------------------
// 1. Pengubah format data
// ---------------------------------------------------------------------------

// BigInt menjadi heksadesimal huruf kecil, diisi nol di depan sampai `panjang`.
export function keHex(nilai, panjang) {
  return nilai.toString(16).padStart(panjang, "0");
}

export function dariHex(hex) {
  if (typeof hex !== "string" || !/^[0-9a-f]+$/.test(hex)) {
    throw new Error("Data bukan heksadesimal huruf kecil.");
  }
  return BigInt("0x" + hex);
}

export function keB64(data) {
  let teks = "";
  for (const b of new Uint8Array(data)) teks += String.fromCharCode(b);
  return btoa(teks);
}

export function dariB64(b64) {
  return Uint8Array.from(atob(b64), (huruf) => huruf.charCodeAt(0));
}

function bytesKeBigInt(bytes) {
  let nilai = 0n;
  for (const b of bytes) nilai = (nilai << 8n) | BigInt(b);
  return nilai;
}

// ---------------------------------------------------------------------------
// 2. Aritmetika modular
// ---------------------------------------------------------------------------

// Menghitung basis^pangkat mod modulus dengan cara kuadrat berulang.
export function pangkatMod(basis, pangkat, modulus) {
  let hasil = 1n;
  basis %= modulus;
  while (pangkat > 0n) {
    if (pangkat & 1n) hasil = (hasil * basis) % modulus;
    basis = (basis * basis) % modulus;
    pangkat >>= 1n;
  }
  return hasil;
}

function fpb(a, b) {
  while (b > 0n) [a, b] = [b, a % b];
  return a;
}

// Mencari x sehingga (a * x) mod modulus = 1 (algoritma Euclid diperluas).
function inversMod(a, modulus) {
  let [r0, r1] = [modulus, a % modulus];
  let [s0, s1] = [0n, 1n];
  while (r1 > 0n) {
    const hasilBagi = r0 / r1;
    [r0, r1] = [r1, r0 - hasilBagi * r1];
    [s0, s1] = [s1, s0 - hasilBagi * s1];
  }
  if (r0 !== 1n) throw new Error("Bilangan tidak punya invers.");
  return ((s0 % modulus) + modulus) % modulus;
}

// ---------------------------------------------------------------------------
// 3. Paillier (rekap)
// ---------------------------------------------------------------------------

// Membuat kunci Paillier 3072 bit: {n, p, q}.
// Paillier dan RSA sama-sama memerlukan dua bilangan prima besar. Karena itu,
// prima p dan q diambil dari pembangkit kunci RSA bawaan browser, yang sudah
// teruji. Kunci RSA-nya sendiri tidak dipakai.
export async function buatKunciPaillier() {
  for (;;) {
    const pasangan = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: BIT_KUNCI,
        publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true, ["sign", "verify"]);
    const jwk = await crypto.subtle.exportKey("jwk", pasangan.privateKey);
    const bacaB64Url = (s) =>
      bytesKeBigInt(dariB64(s.replace(/-/g, "+").replace(/_/g, "/")));
    const p = bacaB64Url(jwk.p);
    const q = bacaB64Url(jwk.q);
    const n = p * q;
    // Syarat Paillier: n tidak punya faktor bersama dengan (p-1)(q-1).
    if (p !== q && n.toString(2).length === BIT_KUNCI &&
        fpb(n, (p - 1n) * (q - 1n)) === 1n) {
      return { n, p, q };
    }
  }
}

// Bilangan acak r dengan 0 < r < n yang tidak punya faktor bersama dengan n.
function acakUntukPaillier(n) {
  const jumlahBit = n.toString(2).length;
  const bytes = new Uint8Array(Math.ceil(jumlahBit / 8));
  for (;;) {
    crypto.getRandomValues(bytes);
    const r = bytesKeBigInt(bytes);
    if (r > 0n && r < n && fpb(r, n) === 1n) return r;
  }
}

// Menghitung J nilai r^n mod n^2. Ini bagian enkripsi yang paling lama, tetapi
// tidak bergantung pada isi laporan, sehingga dihitung saat halaman dibuka.
export function siapkanAcak(n, J) {
  const n2 = n * n;
  return Array.from({ length: J }, () => pangkatMod(acakUntukPaillier(n), n, n2));
}

// Packing: mengubah pilihan kategori a dan unit u menjadi J bilangan.
// Tepat satu slot bernilai 1, dan semua slot lain bernilai 0.
export function susunCounter(a, u, konfig) {
  const { U, b, k, J } = konfig;
  if (!Number.isInteger(a) || a < 0 || a >= konfig.kategori.length) {
    throw new Error("Indeks kategori di luar rentang.");
  }
  if (!Number.isInteger(u) || u < 0 || u >= U) {
    throw new Error("Indeks unit di luar rentang.");
  }
  const l = a * U + u;                // nomor urut counter
  const j = Math.floor(l / k);        // counter ini ada di bilangan ke-j
  const s = l % k;                    // dan di slot ke-s
  const m = Array(J).fill(0n);
  m[j] = 1n << BigInt(b * s);
  return m;
}

// Enkripsi: c = (1 + m*n) * r^n mod n^2.
// `acak` adalah hasil siapkanAcak dan DIKOSONGKAN setelah dipakai. Jika nilai
// yang sama dipakai untuk dua laporan, server dapat mengetahui selisih isinya.
export function enkripsiCounter(m, acak, n) {
  if (acak.length !== m.length) {
    throw new Error("Nilai acak kosong atau sudah dipakai. Panggil siapkanAcak lagi.");
  }
  const sekaliPakai = acak.splice(0);
  const n2 = n * n;
  return m.map((mj, j) => {
    if (mj < 0n || mj >= n) throw new Error("Isi counter di luar rentang.");
    return keHex(((1n + mj * n) * sekaliPakai[j]) % n2, PANJANG_HEX_CT);
  });
}

// Menghitung M mod p = L(C^(p-1) mod p^2) * h mod p, dengan L(x) = (x-1)/p.
// `h` adalah invers dari -q mod p, `lain` adalah prima yang satunya.
function dekripsiModPrima(p, lain) {
  const p2 = p * p;
  const h = inversMod(p - (lain % p), p);
  return (C) => (((pangkatMod(C, p - 1n, p2) - 1n) / p) * h) % p;
}

// Dekripsi hasil agregasi. Hasilnya sama dengan rumus dasar Paillier,
// M = L(C^lambda mod n^2) * mu mod n, tetapi dihitung terpisah untuk p dan q,
// lalu digabung dengan Chinese Remainder Theorem (CRT). Bilangannya setengah
// lebih pendek, sehingga lebih cepat.
export function dekripsiRekap(ctAgregasi, kunci) {
  if (typeof kunci?.p !== "bigint" || typeof kunci?.q !== "bigint") {
    throw new Error("Ini bukan kunci rekap.");
  }
  const { p, q } = kunci;
  const n = p * q;
  const n2 = n * n;
  const modP = dekripsiModPrima(p, q);
  const modQ = dekripsiModPrima(q, p);
  const inversP = inversMod(p, q);
  return ctAgregasi.map((hex) => {
    const C = dariHex(hex);
    if (C <= 0n || C >= n2 || fpb(C, n) !== 1n) {
      throw new Error("Kunci rekap tidak cocok dengan data ini.");
    }
    const Mp = modP(C);
    const selisih = (((modQ(C) - Mp) % q) + q) % q;     // tidak boleh negatif
    return Mp + p * ((selisih * inversP) % q);
  });
}

// Unpacking: membaca isi setiap slot menjadi tabel X[a][u].
// Dekripsi Paillier dengan kunci yang salah tidak gagal, tetapi menghasilkan
// bilangan acak. Bilangan acak hampir pasti mengisi tempat di luar slot yang
// dipakai, sehingga kunci yang salah dapat dikenali di sini.
export function bacaSlot(M, konfig) {
  const { U, b, k } = konfig;
  const jumlahCounter = konfig.kategori.length * U;
  M.forEach((Mj, j) => {
    const slotTerpakai = Math.min(k, jumlahCounter - j * k);
    if (Mj >> BigInt(b * slotTerpakai) !== 0n) {
      throw new Error("Kunci rekap tidak cocok dengan data ini.");
    }
  });
  const topeng = (1n << BigInt(b)) - 1n;
  return konfig.kategori.map((_, a) =>
    Array.from({ length: U }, (_, u) => {
      const l = a * U + u;
      return Number((M[Math.floor(l / k)] >> BigInt(b * (l % k))) & topeng);
    }));
}

// ---------------------------------------------------------------------------
// 4. ECDH + HKDF + AES-GCM (uraian)
// ---------------------------------------------------------------------------

// Kunci UIA untuk membuka uraian: privat (PKCS#8) dan publik (65 byte), base64.
export async function buatKunciUIA() {
  const pasangan = await crypto.subtle.generateKey(KURVA, true, ["deriveBits"]);
  return {
    privat: keB64(await crypto.subtle.exportKey("pkcs8", pasangan.privateKey)),
    publikB64: keB64(await crypto.subtle.exportKey("raw", pasangan.publicKey)),
  };
}

// Kunci AES yang sama diperoleh pelapor (dari kunci privat sekali pakai dan
// kunci publik UIA) dan petugas (dari kunci privat UIA dan kunci efemeral).
async function turunkanKunciAes(privat, publik, efemeral, kegunaan) {
  const rahasia = await crypto.subtle.deriveBits({ name: "ECDH", public: publik }, privat, 256);
  const bahan = await crypto.subtle.importKey("raw", rahasia, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: efemeral },
    bahan, { name: "AES-GCM", length: 256 }, false, [kegunaan]);
}

export async function enkripsiUraian(objek, publikB64) {
  const publik = await crypto.subtle.importKey("raw", dariB64(publikB64), KURVA, false, []);
  const sekaliPakai = await crypto.subtle.generateKey(KURVA, true, ["deriveBits"]);
  const efemeral = new Uint8Array(await crypto.subtle.exportKey("raw", sekaliPakai.publicKey));
  const kunci = await turunkanKunciAes(sekaliPakai.privateKey, publik, efemeral, "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, kunci, penyandi.encode(JSON.stringify(objek)));
  return { kunci_efemeral: keB64(efemeral), iv_uraian: keB64(iv), ct_uraian: keB64(ct) };
}

export async function dekripsiUraian(laporan, kunci) {
  if (typeof kunci?.privat !== "string") throw new Error("Ini bukan kunci laporan.");
  let isi;
  try {
    const efemeral = dariB64(laporan.kunci_efemeral);
    const publik = await crypto.subtle.importKey("raw", efemeral, KURVA, false, []);
    const privat = await crypto.subtle.importKey(
      "pkcs8", dariB64(kunci.privat), KURVA, false, ["deriveBits"]);
    const kunciAes = await turunkanKunciAes(privat, publik, efemeral, "decrypt");
    isi = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: dariB64(laporan.iv_uraian) }, kunciAes, dariB64(laporan.ct_uraian));
  } catch {
    throw new Error("Laporan gagal dibuka: kunci tidak cocok atau data telah berubah.");
  }
  return JSON.parse(pembaca.decode(isi));
}

// ---------------------------------------------------------------------------
// 5. Berkas kunci
// ---------------------------------------------------------------------------

// PBKDF2 sengaja dibuat lambat agar passphrase sulit ditebak satu per satu.
async function kunciDariPassphrase(passphrase, salt, iterasi, kegunaan) {
  const bahan = await crypto.subtle.importKey(
    "raw", penyandi.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: iterasi },
    bahan, { name: "AES-GCM", length: 256 }, false, [kegunaan]);
}

export async function tutupBerkasKunci(isi, passphrase, jenis) {
  if (!passphrase) throw new Error("Passphrase tidak boleh kosong.");
  let polos;
  if (jenis === "paillier") polos = { p: isi.p.toString(16), q: isi.q.toString(16) };
  else if (jenis === "uia") polos = { privat: isi.privat };
  else throw new Error("Jenis kunci tidak dikenal.");

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const kunci = await kunciDariPassphrase(passphrase, salt, ITERASI_PBKDF2, "encrypt");
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, kunci, penyandi.encode(JSON.stringify(polos)));
  return {
    versi: 1, jenis, kdf: "PBKDF2-SHA-256", iterasi: ITERASI_PBKDF2,
    salt: keB64(salt), iv: keB64(iv), ct: keB64(ct),
  };
}

export async function bukaBerkasKunci(berkas, passphrase) {
  if (berkas?.versi !== 1 || berkas.kdf !== "PBKDF2-SHA-256" ||
      berkas.iterasi !== ITERASI_PBKDF2) {
    throw new Error("Ini bukan berkas kunci yang dikenal.");
  }
  let polos;
  try {
    const kunci = await kunciDariPassphrase(
      passphrase, dariB64(berkas.salt), berkas.iterasi, "decrypt");
    polos = JSON.parse(pembaca.decode(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: dariB64(berkas.iv) }, kunci, dariB64(berkas.ct))));
  } catch {
    throw new Error("Passphrase salah atau berkas kunci rusak.");
  }
  if (berkas.jenis === "paillier" && polos.p && polos.q) {
    const p = dariHex(polos.p);
    const q = dariHex(polos.q);
    return { n: p * q, p, q };
  }
  if (berkas.jenis === "uia" && polos.privat) return { privat: polos.privat };
  throw new Error("Jenis dan isi berkas kunci tidak sesuai.");
}
