// pelapor.js: formulir laporan.
// Kategori, unit, dan uraian dienkripsi di sini. Yang dikirim ke server hanya
// ciphertext, dan halaman ini hanya memegang kunci publik.

import { susunCounter, enkripsiCounter, enkripsiUraian, dariHex } from "./kripto.js";
import { diPekerja } from "./pekerja.js";

const el = (id) => document.getElementById(id);
const detik = (ms) => (ms / 1000).toLocaleString("id-ID", { maximumFractionDigits: 2 });

let konfig = null;
let persiapan = null;            // { paillier_n, janji } untuk SATU laporan berikutnya
let sedangMengirim = false;

function pesan(teks, jenis = "") {
  el("pesan").textContent = teks;
  el("pesan").dataset.jenis = jenis;
}

async function panggil(alamat, pilihan) {
  let balasan;
  try {
    balasan = await fetch(alamat, pilihan);
  } catch {
    throw new Error("Server tidak dapat dihubungi. Pastikan server menyala, lalu coba lagi.");
  }
  if (balasan.ok) return balasan.json();
  if (alamat === "/api/kunci-publik" && balasan.status === 404) {
    throw new Error("Kunci publik belum ada. Petugas perlu membuatnya di halaman Kunci.");
  }
  throw new Error(`Server menolak permintaan (kode ${balasan.status}).`);
}

// Bagian enkripsi yang paling lama tidak bergantung pada isi laporan, jadi
// dikerjakan lebih dulu di Web Worker selagi pelapor mengisi formulir.
function siapkan(paillier_n) {
  const janji = (async () => {
    await sampaiTerlihat();
    const mulai = performance.now();
    const acak = await diPekerja("siapkanAcak", dariHex(paillier_n), konfig.J);
    return { acak, ms: performance.now() - mulai };
  })();
  janji.catch(() => {});         // galatnya ditangani saat tombol Kirim ditekan
  persiapan = { paillier_n, janji };
}

// Chrome memperlambat tab yang tidak sedang dilihat. Jika penyiapan dimulai di
// tab seperti itu, waktu tunggunya ikut terhitung sebagai waktu enkripsi.
function sampaiTerlihat() {
  return new Promise((selesai) => {
    const periksa = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", periksa);
      selesai();
    };
    document.addEventListener("visibilitychange", periksa);
    periksa();
  });
}

function isiPilihan() {
  el("kategori").replaceChildren(...konfig.kategori.map(({ indeks, nama }) => {
    const label = document.createElement("label");
    const radio = document.createElement("input");
    Object.assign(radio, { type: "radio", name: "kategori", value: indeks, required: true });
    label.append(radio, nama);
    return label;
  }));
  for (const { indeks, nama } of konfig.unit) el("unit").add(new Option(nama, indeks));
}

function tampilkanKiriman(kiriman) {
  const potong = (teks) => (teks.length > 64 ? `${teks.slice(0, 64)}…` : teks);
  el("kiriman").replaceChildren(...Object.entries(kiriman).flatMap(([nama, nilai]) => {
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.className = dd.className = "sandi";
    dt.textContent = nama;
    dd.textContent = Array.isArray(nilai)
      ? `${potong(nilai[0])} dan ${nilai.length - 1} bilangan lain` : potong(nilai);
    return [dt, dd];
  }));
}

el("form-laporan").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (sedangMengirim) return;
  const uraian = el("uraian").value.trim();
  if (!uraian) {
    pesan("Tulis uraian kejadian terlebih dahulu.", "salah");
    el("uraian").focus();
    return;
  }
  const a = Number(new FormData(e.target).get("kategori"));
  const u = Number(el("unit").value);

  let publik = null;
  sedangMengirim = true;
  el("tombol-kirim").setAttribute("aria-disabled", "true");
  el("terkirim").hidden = true;
  pesan("Mengenkripsi laporan di browser ini…", "proses");
  try {
    // Kunci diambil lagi, karena bisa saja sudah diganti sejak halaman dibuka.
    publik = await panggil("/api/kunci-publik");
    if (persiapan?.paillier_n !== publik.paillier_n) siapkan(publik.paillier_n);
    // Nilai acak hanya untuk satu laporan, jadi langsung dilepas dari variabel
    // `persiapan` begitu diambil.
    const { janji } = persiapan;
    persiapan = null;
    const { acak, ms: msPersiapan } = await janji;

    const mulai = performance.now();
    const kiriman = {
      ct_counter: enkripsiCounter(susunCounter(a, u, konfig), acak, dariHex(publik.paillier_n)),
      ...(await enkripsiUraian({ kategori: a, unit: u, uraian }, publik.uia_pub)),
    };
    const msEnkripsi = performance.now() - mulai;

    pesan("Mengirim…", "proses");
    await panggil("/api/laporan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(kiriman),
    });

    el("waktu").textContent = `Waktu enkripsi ${detik(msPersiapan + msEnkripsi)} detik: ` +
      `${detik(msPersiapan)} detik disiapkan sebelum pengiriman dan ` +
      `${Math.ceil(msEnkripsi)} milidetik untuk isi laporan.`;
    tampilkanKiriman(kiriman);
    e.target.reset();
    pesan("");
    el("terkirim").hidden = false;
    el("judul-terkirim").focus();
  } catch (galat) {
    pesan(`Laporan belum terkirim. ${galat.message}`, "salah");
  } finally {
    // Jika nilai acak sudah diambil, siapkan yang baru untuk laporan berikutnya.
    if (!persiapan && publik) siapkan(publik.paillier_n);
    sedangMengirim = false;
    el("tombol-kirim").removeAttribute("aria-disabled");
  }
});

try {
  konfig = await panggil("/api/konfigurasi");
  isiPilihan();
  el("tombol-kirim").disabled = false;
  siapkan((await panggil("/api/kunci-publik")).paillier_n);
  pesan("");
} catch (galat) {
  pesan(galat.message, "salah");
}
