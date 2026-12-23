// kunci.js: halaman untuk membuat, menyimpan, dan memeriksa kunci.
// Yang dikirim ke server hanya kunci publik. Kunci privat keluar dari halaman
// ini hanya sebagai berkas unduhan yang sudah dienkripsi dengan passphrase.

import {
  buatKunciPaillier, buatKunciUIA, tutupBerkasKunci, bukaBerkasKunci,
  enkripsiUraian, dekripsiUraian, keHex, dariB64,
} from "./kripto.js";

const PANJANG_HEX_N = 768;
const el = (id) => document.getElementById(id);

let publik = null;               // { paillier_n, uia_pub } dari kunci yang baru dibuat
let berkasSiap = null;           // { rekap, laporan } yang sudah terenkripsi
const sudahDiunduh = new Set();

function tulis(id, teks) { el(id).textContent = teks; }

// SHA-256 dari kunci publik, dipakai untuk mencocokkan kunci dengan mata.
async function sidikJari(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("").match(/.{8}/g).join(" ");
}
const bytesDariHex = (hex) => Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16));

// Kunci publik di server; null jika belum ada. Melempar galat jika server mati.
async function ambilKunciServer() {
  const balasan = await fetch("/api/kunci-publik");
  if (balasan.ok) return balasan.json();
  const jenis = balasan.headers.get("content-type") ?? "";
  if (balasan.status === 404 && jenis.includes("json")) return null;
  throw new Error("API server belum tersedia.");
}

async function periksaServer() {
  try {
    const kunci = await ambilKunciServer();
    tulis("keadaan-server", kunci
      ? "Server sudah punya kunci publik. Untuk menggantinya, jalankan: python skrip/reset.py --semua"
      : "Server siap dan belum punya kunci publik.");
  } catch {
    tulis("keadaan-server", "API server belum tersedia. Kunci tetap dapat dibuat, tetapi belum dapat dikirim.");
  }
}

el("tampilkan").addEventListener("change", (e) => {
  for (const id of ["sandi-rekap", "sandi-laporan"]) el(id).type = e.target.checked ? "text" : "password";
});

el("form-buat").addEventListener("submit", async (e) => {
  e.preventDefault();
  el("tombol-buat").disabled = true;
  el("bagian-simpan").hidden = el("bagian-kirim").hidden = true;
  tulis("pesan-buat", "Membuat kunci. Tunggu beberapa detik…");
  try {
    const rekap = await buatKunciPaillier();
    const laporan = await buatKunciUIA();
    berkasSiap = {
      rekap: await tutupBerkasKunci(rekap, el("sandi-rekap").value, "paillier"),
      laporan: await tutupBerkasKunci(laporan, el("sandi-laporan").value, "uia"),
    };
    publik = { paillier_n: keHex(rekap.n, PANJANG_HEX_N), uia_pub: laporan.publikB64 };
    tulis("sidik-rekap", await sidikJari(bytesDariHex(publik.paillier_n)));
    tulis("sidik-laporan", await sidikJari(dariB64(publik.uia_pub)));
    sudahDiunduh.clear();
    el("tombol-kirim").disabled = true;
    tulis("pesan-kirim", "Unduh kedua berkas kunci terlebih dahulu.");
    el("form-buat").reset();
    for (const id of ["sandi-rekap", "sandi-laporan"]) el(id).type = "password";
    el("bagian-simpan").hidden = el("bagian-kirim").hidden = false;
    tulis("pesan-buat", "Kunci selesai dibuat.");
  } catch (galat) {
    tulis("pesan-buat", `Kunci gagal dibuat: ${galat.message}`);
  } finally {
    el("tombol-buat").disabled = false;
  }
});

function unduh(nama) {
  const tautan = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(berkasSiap[nama], null, 2)], { type: "application/json" }));
  tautan.href = url;
  tautan.download = `${nama}.kunci.json`;
  tautan.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  sudahDiunduh.add(nama);
  if (sudahDiunduh.size === 2) {
    el("tombol-kirim").disabled = false;
    tulis("pesan-kirim", "Kunci publik siap dikirim.");
  }
}
el("unduh-rekap").addEventListener("click", () => unduh("rekap"));
el("unduh-laporan").addEventListener("click", () => unduh("laporan"));

el("tombol-kirim").addEventListener("click", async () => {
  el("tombol-kirim").disabled = true;
  try {
    const balasan = await fetch("/api/kunci-publik", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(publik),
    });
    if (balasan.status === 409) {
      throw new Error("server sudah punya kunci. Jalankan python skrip/reset.py --semua, lalu kirim lagi.");
    }
    if (!balasan.ok) throw new Error(`server membalas dengan kode ${balasan.status}.`);
    tulis("pesan-kirim", "Kunci publik tersimpan di server.");
    await periksaServer();
  } catch (galat) {
    tulis("pesan-kirim", `Gagal mengirim: ${galat.message}`);
    el("tombol-kirim").disabled = false;
  }
});

el("form-periksa").addEventListener("submit", async (e) => {
  e.preventDefault();
  tulis("pesan-periksa", "Memeriksa…");
  try {
    let berkas;
    try {
      berkas = JSON.parse(await el("berkas").files[0].text());
    } catch {
      throw new Error("Ini bukan berkas kunci yang dikenal.");
    }
    const kunci = await bukaBerkasKunci(berkas, el("sandi-periksa").value);
    const nama = berkas.jenis === "paillier" ? "Kunci rekap" : "Kunci laporan";
    let diServer;
    try { diServer = await ambilKunciServer(); } catch { diServer = undefined; }
    if (!diServer) {
      tulis("pesan-periksa", `${nama} dapat dibuka. Belum ada kunci di server untuk dicocokkan.`);
      return;
    }
    let cocok;
    if (berkas.jenis === "paillier") {
      cocok = keHex(kunci.n, PANJANG_HEX_N) === diServer.paillier_n;
    } else {
      // Kunci laporan cocok jika dapat membuka pesan untuk kunci publik di server.
      const uji = await enkripsiUraian({ uji: true }, diServer.uia_pub);
      cocok = await dekripsiUraian(uji, kunci).then(() => true, () => false);
    }
    tulis("pesan-periksa", cocok
      ? `${nama} dapat dibuka dan cocok dengan kunci di server.`
      : `${nama} dapat dibuka, tetapi BUKAN pasangan kunci di server.`);
  } catch (galat) {
    tulis("pesan-periksa", galat.message);
  } finally {
    el("sandi-periksa").value = "";
  }
});

periksaServer();
