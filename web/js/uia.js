// uia.js: halaman petugas UIA.
// Berkas kunci dibuka di browser ini. Kunci privat dan passphrase tidak pernah
// dikirim ke server, dan hanya ada di variabel halaman selama halaman terbuka.

import { bukaBerkasKunci, bacaSlot, dekripsiUraian, keHex } from "./kripto.js";
import { diPekerja } from "./pekerja.js";

const PANJANG_HEX_N = 768;
const NAMA_KUNCI = { paillier: "kunci rekap", uia: "kunci laporan" };
const el = (id) => document.getElementById(id);
const jumlah = (daftar) => daftar.reduce((x, y) => x + y, 0);

let konfig = null;
let kunciRekap = null;
let kunciLaporan = null;

function pesan(id, teks, jenis = "") {
  el(id).textContent = teks;
  el(id).dataset.jenis = jenis;
}

function buat(nama, teks = "", kelas = "") {
  const elemen = document.createElement(nama);
  elemen.textContent = teks;               // textContent, supaya isi laporan tidak dibaca sebagai HTML
  if (kelas) elemen.className = kelas;
  return elemen;
}

async function panggil(alamat, pilihan) {
  let balasan;
  try {
    balasan = await fetch(alamat, pilihan);
  } catch {
    throw new Error("Server tidak dapat dihubungi. Pastikan server menyala, lalu coba lagi.");
  }
  if (balasan.ok) return balasan.json();
  if (balasan.status === 404 && alamat === "/api/agregasi") {
    throw new Error("Belum ada hasil agregasi. Tekan Jalankan agregasi terlebih dahulu.");
  }
  if (balasan.status === 404 && alamat === "/api/kunci-publik") {
    throw new Error("Kunci publik belum ada di server. Buat dan kirim kunci di halaman Kunci.");
  }
  if (balasan.status === 404) throw new Error("Data tidak ditemukan di server.");
  throw new Error(`Server menolak permintaan (kode ${balasan.status}).`);
}

async function ambilKonfig() {
  konfig ??= await panggil("/api/konfigurasi");
  return konfig;
}

// Membaca berkas dari isian, memastikan jenisnya benar, lalu membukanya.
async function bukaDariIsian(idBerkas, idSandi, jenis) {
  try {
    let berkas;
    try {
      berkas = JSON.parse(await el(idBerkas).files[0].text());
    } catch {
      throw new Error("Ini bukan berkas kunci yang dikenal.");
    }
    if (Object.hasOwn(NAMA_KUNCI, berkas?.jenis) && berkas.jenis !== jenis) {
      throw new Error(`Ini berkas ${NAMA_KUNCI[berkas.jenis]}. Pilih berkas ${NAMA_KUNCI[jenis]}.`);
    }
    return await bukaBerkasKunci(berkas, el(idSandi).value);
  } finally {
    el(idSandi).value = "";
  }
}

// Mencegah satu tombol dijalankan dua kali bersamaan, tanpa memindahkan fokus.
const sedangJalan = new Set();
async function sekali(nama, idPesan, kerja) {
  if (sedangJalan.has(nama)) return;
  sedangJalan.add(nama);
  try {
    await kerja();
  } catch (galat) {
    pesan(idPesan, galat.message, "salah");
  } finally {
    sedangJalan.delete(nama);
  }
}

// ---------------------------------------------------------------------------
// Agregasi
// ---------------------------------------------------------------------------

el("tombol-agregasi").addEventListener("click", () => sekali("agregasi", "pesan-agregasi", async () => {
  pesan("pesan-agregasi", "Server sedang menjumlahkan…", "proses");
  const hasil = await panggil("/api/agregasi", { method: "POST" });
  pesan("pesan-agregasi", hasil.laporan_baru > 0
    ? `${hasil.laporan_baru} laporan baru dijumlahkan dalam ` +
      `${hasil.waktu_ms.toLocaleString("id-ID")} milidetik. Total ${hasil.jumlah_laporan} laporan.`
    : `Tidak ada laporan baru. Total tetap ${hasil.jumlah_laporan} laporan.`, "benar");
  if (hasil.laporan_baru > 0 && !el("hasil-rekap").hidden) {
    pesan("pesan-rekap", "Rekap di bawah belum memuat laporan baru. Tekan Perbarui rekap.");
  }
}));

// ---------------------------------------------------------------------------
// Rekap
// ---------------------------------------------------------------------------

function baris(nama, angka) {
  const tr = buat("tr");
  const th = buat("th", nama);
  th.scope = "row";
  tr.append(th, buat("td", angka, "angka"));
  return tr;
}

function tampilkanRekap(X, jumlahLaporan) {
  const { k_min } = konfig;
  // Angka kecil dapat menunjuk ke orang tertentu, jadi disembunyikan, termasuk 0.
  const samarkan = (n) => (n < k_min ? `< ${k_min}` : String(n));

  el("total").textContent = `${jumlahLaporan} laporan`;
  el("rekap-kategori").replaceChildren(
    ...konfig.kategori.map(({ indeks, nama }) => baris(nama, samarkan(jumlah(X[indeks])))));

  const perUnit = konfig.unit.map(({ indeks, nama }) =>
    ({ nama, n: jumlah(X.map((barisX) => barisX[indeks])) }));
  // Unit di bawah k_min tetap menurut nomor unit. Jika diurutkan menurut
  // jumlah, urutannya sendiri akan membocorkan angka yang disembunyikan.
  const besar = perUnit.filter(({ n }) => n >= k_min).sort((x, y) => y.n - x.n);
  const kecil = perUnit.filter(({ n }) => n < k_min);
  el("rekap-unit").replaceChildren(...besar.map(({ nama, n }) => baris(nama, String(n))));
  el("ringkasan-kecil").textContent =
    `${kecil.length} unit ${besar.length ? "lain, " : ""}masing-masing < ${k_min}`;
  el("unit-kecil").replaceChildren(...kecil.map(({ nama, n }) => {
    const li = buat("li");
    li.append(buat("span", nama), buat("span", samarkan(n)));
    return li;
  }));
  el("catatan-kecil").textContent =
    `Angka di bawah ${k_min}, termasuk 0, ditulis < ${k_min} supaya tidak menunjuk ke orang tertentu.`;
  el("hasil-rekap").hidden = false;
}

async function perbaruiRekap() {
  pesan("pesan-rekap", "Membuka rekap di browser ini…", "proses");
  const hasil = await panggil("/api/agregasi");
  const M = await diPekerja("dekripsiRekap", hasil.ct_agregasi, kunciRekap);
  const X = bacaSlot(M, konfig);
  tampilkanRekap(X, hasil.jumlah_laporan);
  // Setiap laporan menambah tepat satu counter, jadi kedua jumlah harus sama.
  if (jumlah(X.flat()) === hasil.jumlah_laporan) {
    pesan("pesan-rekap", "Rekap terbuka.", "benar");
  } else {
    pesan("pesan-rekap", "Isi rekap tidak sama dengan jumlah laporan. " +
      "Ada laporan yang isinya tidak wajar, jadi angka ini jangan dipakai.", "salah");
  }
}

el("form-rekap").addEventListener("submit", (e) => {
  e.preventDefault();
  sekali("rekap", "pesan-rekap", async () => {
    pesan("pesan-rekap", "Membuka berkas kunci…", "proses");
    try {
      await ambilKonfig();
      const kunci = await bukaDariIsian("berkas-rekap", "sandi-rekap", "paillier");
      const publik = await panggil("/api/kunci-publik");
      if (keHex(kunci.n, PANJANG_HEX_N) !== publik.paillier_n) {
        throw new Error("Kunci rekap ini bukan pasangan kunci di server.");
      }
      kunciRekap = kunci;
    } catch (galat) {
      el("sandi-rekap").focus();
      throw galat;
    }
    el("form-rekap").reset();
    el("form-rekap").hidden = true;
    el("tombol-perbarui").hidden = false;
    el("tombol-perbarui").focus();
    await perbaruiRekap();
  });
});

el("tombol-perbarui").addEventListener("click", () => sekali("rekap", "pesan-rekap", perbaruiRekap));

// ---------------------------------------------------------------------------
// Laporan
// ---------------------------------------------------------------------------

el("form-laporan").addEventListener("submit", (e) => {
  e.preventDefault();
  sekali("kunci-laporan", "pesan-laporan", async () => {
    pesan("pesan-laporan", "Membuka berkas kunci…", "proses");
    try {
      kunciLaporan = await bukaDariIsian("berkas-laporan", "sandi-laporan", "uia");
    } catch (galat) {
      el("sandi-laporan").focus();
      throw galat;
    }
    el("form-laporan").reset();
    el("form-laporan").hidden = true;
    pesan("pesan-laporan", "Kunci laporan terbuka. Pilih laporan yang ingin dibaca.", "benar");
    (el("daftar").querySelector("button") ?? el("tombol-muat")).focus();
  });
});

async function bukaLaporan(id, tombol) {
  const tr = tombol.closest("tr");
  if (tombol.getAttribute("aria-expanded") === "true") {
    tr.nextElementSibling.remove();
    tombol.setAttribute("aria-expanded", "false");
    tombol.textContent = "Buka laporan";
    return;
  }
  if (!kunciLaporan) {
    pesan("pesan-laporan", "Pilih berkas kunci laporan dan isi passphrase-nya terlebih dahulu.", "salah");
    el("berkas-laporan").focus();
    return;
  }
  const isi = await dekripsiUraian(
    await panggil(`/api/laporan/${encodeURIComponent(id)}`), kunciLaporan);
  const sel = buat("td");
  sel.colSpan = 4;
  // Isi laporan ditulis pelapor, jadi indeksnya belum tentu sah.
  const kategori = konfig.kategori[isi?.kategori]?.nama ?? "Kategori tidak dikenal";
  const unit = konfig.unit[isi?.unit]?.nama ?? "Unit tidak dikenal";
  sel.append(buat("h3", `${kategori}, ${unit}`), buat("p", String(isi?.uraian ?? ""), "uraian"));
  const trIsi = buat("tr", "", "terbuka");
  trIsi.append(sel);
  tr.after(trIsi);
  tombol.setAttribute("aria-expanded", "true");
  tombol.textContent = "Tutup laporan";
  pesan("pesan-daftar", "");
}

async function muatDaftar() {
  pesan("pesan-daftar", "Memuat daftar…", "proses");
  await ambilKonfig();
  const daftar = await panggil("/api/laporan");
  el("daftar").replaceChildren(...daftar.reverse().map(({ id_laporan, tanggal_diterima, status }) => {
    const tr = buat("tr");
    const sel = buat("td");
    const tombol = buat("button", "Buka laporan", "kedua");
    tombol.type = "button";
    tombol.setAttribute("aria-expanded", "false");
    tombol.setAttribute("aria-describedby", `id-${id_laporan}`);
    tombol.addEventListener("click", () =>
      sekali(id_laporan, "pesan-daftar", () => bukaLaporan(id_laporan, tombol)));
    sel.append(tombol);
    const th = buat("th", id_laporan, "sandi");
    th.scope = "row";
    th.id = `id-${id_laporan}`;
    const tanggal = new Date(`${tanggal_diterima}T00:00`)
      .toLocaleDateString("id-ID", { dateStyle: "long" });
    tr.append(th, buat("td", tanggal), buat("td", status), sel);
    return tr;
  }));
  pesan("pesan-daftar", daftar.length
    ? `${daftar.length} laporan, yang terbaru di atas.`
    : "Belum ada laporan. Kirim laporan lewat halaman Pelapor.");
}

const muat = () => sekali("daftar", "pesan-daftar", muatDaftar);
el("tombol-muat").addEventListener("click", muat);
muat();
