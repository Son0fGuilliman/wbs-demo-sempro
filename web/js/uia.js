// uia.js: logika halaman Petugas UIA.
//
// Alur kerja:
//   1. Memuat konfigurasi (kategori, unit, k_min, periode) dan daftar laporan dari server.
//   2. Petugas membuka dua berkas kunci terpisah di browser menggunakan bukaBerkasKunci:
//      - rekap.kunci.json (Paillier) untuk membuka hasil agregasi rekap.
//      - laporan.kunci.json (ECDH/UIA) untuk membuka uraian masing-masing laporan.
//      Passphrase dan kunci privat tidak pernah dikirim ke server dan tidak dicatat ke log.
//   3. Petugas dapat menjalankan agregasi di server (POST /api/agregasi).
//   4. Rekap diambil dari GET /api/agregasi, didekripsi lewat Web Worker (diPekerja),
//      lalu dibaca slotnya (bacaSlot). Angka di bawah k_min (3) ditampilkan sebagai "< 3".
//      Pada tabel 200 unit, unit yang jumlahnya >= 3 ditampilkan lebih dulu.
//   5. Pada daftar laporan, tombol "Buka laporan" mengambil ciphertext GET /api/laporan/{id}
//      dan mendekripsinya secara lokal dengan dekripsiUraian.

import { bukaBerkasKunci, bacaSlot, dekripsiUraian } from "./kripto.js";
import { diPekerja } from "./pekerja.js";

const el = (id) => document.getElementById(id);

let konfig = null;          // balasan GET /api/konfigurasi
let kunciRekap = null;      // { n, p, q } hanya di memori browser
let kunciLaporan = null;    // { privat } hanya di memori browser
let barisUnitTerakhir = []; // cache baris rekap unit untuk pencarian & filter cepat
let maksUnitTerakhir = 1;   // nilai tertinggi unit untuk skala grafik batang
let modeFilterUnit = "semua";

function aturPesan(id, teks, jenis = "", sedangMuat = false) {
  const kotak = el(id);
  kotak.className = jenis ? `kotak-pesan ${jenis}` : "kotak-pesan";
  kotak.textContent = "";
  if (!teks) return;
  if (sedangMuat) {
    const span = document.createElement("span");
    span.className = "indikator-proses";
    span.textContent = teks;
    kotak.appendChild(span);
  } else {
    kotak.textContent = teks;
  }
}

function perbaruiPilKunci(jenis, terbuka) {
  if (jenis === "rekap") {
    el("pil-status-rekap").className = terbuka ? "pil pil-hijau" : "pil pil-kuning";
    el("titik-rekap").className = terbuka ? "titik-hidup" : "titik-hidup kuning";
    el("teks-status-rekap").textContent = terbuka ? "Kunci Rekap: Terbuka" : "Kunci Rekap: Terkunci";
  } else {
    el("pil-status-laporan").className = terbuka ? "pil pil-hijau" : "pil pil-kuning";
    el("titik-laporan").className = terbuka ? "titik-hidup" : "titik-hidup kuning";
    el("teks-status-laporan").textContent = terbuka ? "Kunci Laporan: Terbuka" : "Kunci Laporan: Terkunci";
  }
}

async function ambilJson(url, opsi = undefined) {
  let balasan;
  try {
    balasan = await fetch(url, opsi);
  } catch {
    throw new Error("Server tidak dapat dihubungi. Pastikan server FastAPI sedang berjalan di http://localhost:8000.");
  }
  const jenis = balasan.headers.get("content-type") ?? "";
  if (!jenis.includes("application/json")) {
    throw new Error("API server tidak merespons dengan benar. Pastikan halaman dibuka lewat http://localhost:8000.");
  }
  const data = await balasan.json();
  return { ok: balasan.ok, status: balasan.status, data };
}

function buatSelGrafik(angka, kMin, maks, kelasTambahan = "") {
  const td = document.createElement("td");
  td.className = "sel-grafik";
  const jalur = document.createElement("div");
  jalur.className = "jalur-batang";
  jalur.setAttribute("aria-hidden", "true");

  const isi = document.createElement("div");
  if (angka < kMin) {
    // Lebar dibuat seragam untuk semua angka < kMin (0, 1, 2) agar tidak membocorkan nilainya.
    isi.className = "isi-batang kecil";
    isi.style.width = "10%";
  } else {
    const persen = Math.max(14, Math.round((angka / Math.max(1, maks)) * 100));
    isi.className = kelasTambahan ? `isi-batang ${kelasTambahan}` : "isi-batang";
    isi.style.width = `${persen}%`;
  }
  jalur.appendChild(isi);
  td.appendChild(jalur);
  return td;
}

function buatSelJumlah(angka, kMin) {
  const td = document.createElement("td");
  td.className = "rata-kanan";
  const span = document.createElement("span");
  if (angka < kMin) {
    span.className = "angka-kecil";
    span.textContent = `< ${kMin}`;
  } else {
    span.className = "angka-tampil";
    span.textContent = String(angka);
  }
  td.appendChild(span);
  return td;
}

function aturFilterUnit(mode) {
  modeFilterUnit = mode;
  el("filter-semua").setAttribute("aria-pressed", mode === "semua" ? "true" : "false");
  el("filter-tampil").setAttribute("aria-pressed", mode === "tampil" ? "true" : "false");
  el("filter-kecil").setAttribute("aria-pressed", mode === "kecil" ? "true" : "false");
  tampilkanTabelUnit(el("saring-rekap-unit").value);
}

function tampilkanTabelUnit(kataKunci = "") {
  const tbody = el("tabel-rekap-unit");
  tbody.textContent = "";
  const kMin = konfig?.k_min ?? 3;
  const saring = kataKunci.trim().toLowerCase();

  let daftar = barisUnitTerakhir;
  if (modeFilterUnit === "tampil") {
    daftar = daftar.filter((item) => item.jumlah >= kMin);
  } else if (modeFilterUnit === "kecil") {
    daftar = daftar.filter((item) => item.jumlah < kMin);
  }

  if (saring) {
    daftar = daftar.filter((item) => item.nama.toLowerCase().includes(saring));
  }

  if (daftar.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 3;
    td.textContent = "Tidak ada unit yang cocok dengan filter atau pencarian.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const item of daftar) {
    const tr = document.createElement("tr");
    const tdNama = document.createElement("td");
    tdNama.textContent = item.nama;
    if (item.jumlah >= kMin) tdNama.style.fontWeight = "700";
    tr.appendChild(tdNama);
    tr.appendChild(buatSelGrafik(item.jumlah, kMin, maksUnitTerakhir, "unit"));
    tr.appendChild(buatSelJumlah(item.jumlah, kMin));
    tbody.appendChild(tr);
  }
}

async function muatDanDekripsiRekap() {
  if (!konfig) {
    aturPesan("pesan-agregasi", "Konfigurasi server belum dimuat.", "galat");
    return false;
  }
  if (!kunciRekap) {
    aturPesan(
      "pesan-agregasi",
      "Buka berkas kunci rekap (rekap.kunci.json) terlebih dahulu untuk melihat angka rekap.",
      "peringatan"
    );
    return false;
  }

  aturPesan("pesan-agregasi", "Mengambil hasil agregasi dan mendekripsi di browser…", "", true);

  try {
    const res = await ambilJson("/api/agregasi");
    if (res.status === 404) {
      el("ringkasan-rekap").hidden = true;
      el("wadah-rekap").hidden = true;
      aturPesan(
        "pesan-agregasi",
        "Agregasi belum pernah dijalankan. Tekan tombol \"Jalankan Agregasi di Server\" terlebih dahulu.",
        "peringatan"
      );
      return false;
    }
    if (!res.ok) {
      throw new Error(res.data?.detail || `Gagal mengambil rekap (kode ${res.status}).`);
    }

    const hasil = res.data;
    const mulai = performance.now();
    const M = await diPekerja("dekripsiRekap", hasil.ct_agregasi, kunciRekap);
    const X = bacaSlot(M, konfig);
    const waktuDekripsiMs = performance.now() - mulai;

    const kMin = konfig.k_min;

    // 1. Rekap per kategori + grafik batang.
    const barisKategori = konfig.kategori.map((kat, a) => ({
      nama: kat.nama,
      jumlah: X[a].reduce((total, nilai) => total + nilai, 0),
    }));
    const maksKategori = Math.max(1, ...barisKategori.map((b) => b.jumlah));

    const tbodyKategori = el("tabel-rekap-kategori");
    tbodyKategori.textContent = "";
    for (const item of barisKategori) {
      const tr = document.createElement("tr");
      const tdNama = document.createElement("td");
      tdNama.textContent = item.nama;
      tdNama.style.fontWeight = "700";
      tr.appendChild(tdNama);
      tr.appendChild(buatSelGrafik(item.jumlah, kMin, maksKategori));
      tr.appendChild(buatSelJumlah(item.jumlah, kMin));
      tbodyKategori.appendChild(tr);
    }

    // 2. Rekap per unit (200 unit).
    // Unit >= k_min ditampilkan lebih dulu (jumlah menurun, lalu indeks).
    // Unit < k_min diurutkan murni berdasarkan indeks agar 0, 1, dan 2 tidak bisa dibedakan.
    const semuaUnit = konfig.unit.map((unit, u) => {
      const jumlah = X.reduce((total, baris) => total + baris[u], 0);
      return { indeks: unit.indeks, nama: unit.nama, jumlah };
    });

    const unitTampil = semuaUnit
      .filter((item) => item.jumlah >= kMin)
      .sort((a, b) => b.jumlah - a.jumlah || a.indeks - b.indeks);

    const unitKecil = semuaUnit
      .filter((item) => item.jumlah < kMin)
      .sort((a, b) => a.indeks - b.indeks);

    barisUnitTerakhir = [...unitTampil, ...unitKecil];
    maksUnitTerakhir = Math.max(1, ...unitTampil.map((u) => u.jumlah));

    el("filter-semua").textContent = `Semua (${semuaUnit.length})`;
    el("filter-tampil").textContent = `Tampil Angka (≥ ${kMin}: ${unitTampil.length})`;
    el("filter-kecil").textContent = `Disamarkan (< ${kMin}: ${unitKecil.length})`;

    tampilkanTabelUnit(el("saring-rekap-unit").value);

    el("rekap-periode").textContent = String(hasil.periode);
    el("rekap-total").textContent = String(hasil.jumlah_laporan);
    el("rekap-waktu").textContent = `${Math.round(waktuDekripsiMs)} ms`;
    el("rekap-kmin").textContent = `< ${kMin}`;
    el("ringkasan-rekap").hidden = false;
    el("wadah-rekap").hidden = false;

    // Setiap laporan menambah tepat satu counter, jadi kedua jumlah harus sama.
    const jumlahIsi = X.flat().reduce((total, nilai) => total + nilai, 0);
    if (jumlahIsi !== hasil.jumlah_laporan) {
      aturPesan(
        "pesan-agregasi",
        "Isi rekap tidak sama dengan jumlah laporan. Ada laporan yang isinya tidak wajar, jadi angka ini jangan dipakai.",
        "galat"
      );
      return false;
    }

    aturPesan(
      "pesan-agregasi",
      `Rekap berhasil didekripsi secara lokal (${hasil.jumlah_laporan} laporan, ${unitTampil.length} unit mencapai minimal ${kMin} laporan).`,
      "sukses"
    );
    return true;
  } catch (galat) {
    el("ringkasan-rekap").hidden = true;
    el("wadah-rekap").hidden = true;
    aturPesan("pesan-agregasi", `Gagal membuka rekap: ${galat.message}`, "galat");
    return false;
  }
}

async function muatDaftarLaporan() {
  const tbody = el("tabel-daftar-laporan");
  try {
    const res = await ambilJson("/api/laporan");
    if (!res.ok) {
      throw new Error(`Gagal memuat daftar laporan (kode ${res.status}).`);
    }
    const daftar = res.data;
    el("ringkasan-daftar").textContent = `Terdapat ${daftar.length} laporan tersimpan di server.`;
    tbody.textContent = "";

    if (daftar.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = "Belum ada laporan yang masuk.";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    daftar.forEach((item, indeks) => {
      const tr = document.createElement("tr");

      const tdNo = document.createElement("td");
      tdNo.textContent = String(indeks + 1);
      tr.appendChild(tdNo);

      const tdId = document.createElement("td");
      const kode = document.createElement("code");
      kode.textContent = item.id_laporan;
      tdId.appendChild(kode);
      tr.appendChild(tdId);

      const tdTanggal = document.createElement("td");
      tdTanggal.textContent = item.tanggal_diterima;
      tr.appendChild(tdTanggal);

      const tdStatus = document.createElement("td");
      const pilStatus = document.createElement("span");
      pilStatus.className = "pil pil-ungu";
      pilStatus.textContent = item.status;
      tdStatus.appendChild(pilStatus);
      tr.appendChild(tdStatus);

      const tdAksi = document.createElement("td");
      const tombol = document.createElement("button");
      tombol.type = "button";
      tombol.className = "tombol-kecil";
      tombol.textContent = "Buka laporan";
      tombol.addEventListener("click", () => bukaIsiLaporan(item.id_laporan, tombol));
      tdAksi.appendChild(tombol);
      tr.appendChild(tdAksi);

      tbody.appendChild(tr);
    });
  } catch (galat) {
    el("ringkasan-daftar").textContent = "Daftar laporan belum dapat dimuat.";
    aturPesan("pesan-laporan", galat.message, "galat");
  }
}

async function bukaIsiLaporan(idLaporan, tombol) {
  if (!kunciLaporan) {
    aturPesan(
      "pesan-laporan",
      "Buka berkas kunci laporan (laporan.kunci.json) terlebih dahulu sebelum membaca isi laporan.",
      "peringatan"
    );
    el("berkas-laporan").focus();
    return;
  }

  tombol.disabled = true;
  aturPesan("pesan-laporan", "Mengambil dan mendekripsi isi laporan di browser…", "", true);

  try {
    const res = await ambilJson(`/api/laporan/${encodeURIComponent(idLaporan)}`);
    if (res.status === 404) {
      throw new Error("Laporan tidak ditemukan di server.");
    }
    if (!res.ok) {
      throw new Error(`Gagal mengambil laporan (kode ${res.status}).`);
    }

    const isi = await dekripsiUraian(res.data, kunciLaporan);
    const namaKategori =
      konfig?.kategori.find((k) => k.indeks === isi.kategori)?.nama ?? `Kategori #${isi.kategori}`;
    const namaUnit =
      konfig?.unit.find((u) => u.indeks === isi.unit)?.nama ?? `Unit #${isi.unit}`;

    el("uraian-id").textContent = idLaporan;
    el("uraian-kategori").textContent = namaKategori;
    el("uraian-unit").textContent = namaUnit;
    el("uraian-teks").textContent = isi.uraian ?? "";
    el("panel-uraian").hidden = false;

    aturPesan("pesan-laporan", "Isi laporan berhasil didekripsi di browser.", "sukses");
    el("judul-uraian").focus();
  } catch (galat) {
    el("panel-uraian").hidden = true;
    aturPesan("pesan-laporan", `Gagal membuka laporan: ${galat.message}`, "galat");
  } finally {
    tombol.disabled = false;
  }
}

async function bacaBerkasJson(inputBerkas) {
  const berkas = inputBerkas.files?.[0];
  if (!berkas) {
    throw new Error("Pilih berkas kunci terlebih dahulu.");
  }
  try {
    return JSON.parse(await berkas.text());
  } catch {
    throw new Error("Berkas tidak dapat dibaca sebagai JSON kunci yang sah.");
  }
}

el("tampil-sandi-rekap").addEventListener("change", (e) => {
  el("sandi-rekap").type = e.target.checked ? "text" : "password";
});

el("tampil-sandi-laporan").addEventListener("change", (e) => {
  el("sandi-laporan").type = e.target.checked ? "text" : "password";
});

el("form-kunci-rekap").addEventListener("submit", async (e) => {
  e.preventDefault();
  const inputSandi = el("sandi-rekap");
  const sandi = inputSandi.value;

  if (!sandi) {
    aturPesan("pesan-kunci-rekap", "Masukkan passphrase kunci rekap.", "peringatan");
    inputSandi.focus();
    return;
  }

  el("tombol-buka-rekap").disabled = true;
  aturPesan("pesan-kunci-rekap", "Membuka berkas kunci rekap…", "", true);

  try {
    const isiBerkas = await bacaBerkasJson(el("berkas-rekap"));
    if (isiBerkas.jenis && isiBerkas.jenis !== "paillier") {
      throw new Error("Berkas ini bukan kunci rekap (Paillier). Pilih berkas rekap.kunci.json.");
    }
    const kunci = await bukaBerkasKunci(isiBerkas, sandi);
    kunciRekap = kunci;
    perbaruiPilKunci("rekap", true);
    el("tombol-tutup-rekap").hidden = false;
    aturPesan("pesan-kunci-rekap", "Kunci rekap berhasil dibuka di browser.", "sukses");
    await muatDanDekripsiRekap();
  } catch (galat) {
    kunciRekap = null;
    perbaruiPilKunci("rekap", false);
    el("tombol-tutup-rekap").hidden = true;
    aturPesan("pesan-kunci-rekap", galat.message, "galat");
  } finally {
    inputSandi.value = "";
    inputSandi.type = "password";
    el("tampil-sandi-rekap").checked = false;
    el("tombol-buka-rekap").disabled = false;
  }
});

el("tombol-tutup-rekap").addEventListener("click", () => {
  kunciRekap = null;
  barisUnitTerakhir = [];
  perbaruiPilKunci("rekap", false);
  el("form-kunci-rekap").reset();
  el("tombol-tutup-rekap").hidden = true;
  el("ringkasan-rekap").hidden = true;
  el("wadah-rekap").hidden = true;
  aturPesan("pesan-kunci-rekap", "Kunci rekap telah dihapus dari memori browser.", "peringatan");
  aturPesan("pesan-agregasi", "");
});

el("form-kunci-laporan").addEventListener("submit", async (e) => {
  e.preventDefault();
  const inputSandi = el("sandi-laporan");
  const sandi = inputSandi.value;

  if (!sandi) {
    aturPesan("pesan-kunci-laporan", "Masukkan passphrase kunci laporan.", "peringatan");
    inputSandi.focus();
    return;
  }

  el("tombol-buka-laporan").disabled = true;
  aturPesan("pesan-kunci-laporan", "Membuka berkas kunci laporan…", "", true);

  try {
    const isiBerkas = await bacaBerkasJson(el("berkas-laporan"));
    if (isiBerkas.jenis && isiBerkas.jenis !== "uia") {
      throw new Error("Berkas ini bukan kunci laporan (UIA). Pilih berkas laporan.kunci.json.");
    }
    const kunci = await bukaBerkasKunci(isiBerkas, sandi);
    kunciLaporan = kunci;
    perbaruiPilKunci("laporan", true);
    el("tombol-tutup-laporan").hidden = false;
    aturPesan(
      "pesan-kunci-laporan",
      "Kunci laporan berhasil dibuka di browser. Kini Anda dapat menekan tombol \"Buka laporan\".",
      "sukses"
    );
  } catch (galat) {
    kunciLaporan = null;
    perbaruiPilKunci("laporan", false);
    el("tombol-tutup-laporan").hidden = true;
    aturPesan("pesan-kunci-laporan", galat.message, "galat");
  } finally {
    inputSandi.value = "";
    inputSandi.type = "password";
    el("tampil-sandi-laporan").checked = false;
    el("tombol-buka-laporan").disabled = false;
  }
});

el("tombol-tutup-laporan").addEventListener("click", () => {
  kunciLaporan = null;
  perbaruiPilKunci("laporan", false);
  el("form-kunci-laporan").reset();
  el("tombol-tutup-laporan").hidden = true;
  el("panel-uraian").hidden = true;
  el("uraian-teks").textContent = "";
  aturPesan("pesan-kunci-laporan", "Kunci laporan telah dihapus dari memori browser.", "peringatan");
});

el("tombol-agregasi").addEventListener("click", async () => {
  el("tombol-agregasi").disabled = true;
  aturPesan("pesan-agregasi", "Menjalankan agregasi ciphertext di server…", "", true);

  try {
    const res = await ambilJson("/api/agregasi", { method: "POST" });
    if (res.status === 409) {
      throw new Error(res.data?.detail || "Kunci publik belum ada di server.");
    }
    if (!res.ok) {
      throw new Error(res.data?.detail || `Agregasi gagal (kode ${res.status}).`);
    }

    const { laporan_baru: baru, jumlah_laporan: total, waktu_ms: waktu } = res.data;
    await muatDaftarLaporan();

    if (total === 0) {
      el("ringkasan-rekap").hidden = true;
      el("wadah-rekap").hidden = true;
      aturPesan("pesan-agregasi", "Belum ada laporan yang masuk untuk diagregasi (total 0 laporan).", "peringatan");
      return;
    }

    const keteranganBaru =
      baru > 0
        ? `Menambahkan ${baru} laporan baru (total ${total} laporan) dalam ${waktu} ms.`
        : `Tidak ada laporan baru. Hasil agregasi tetap (${total} laporan, ${waktu} ms).`;

    if (kunciRekap) {
      const suksesDekripsi = await muatDanDekripsiRekap();
      if (suksesDekripsi) {
        aturPesan("pesan-agregasi", `Agregasi selesai. ${keteranganBaru} Rekap telah diperbarui.`, "sukses");
      }
    } else {
      aturPesan(
        "pesan-agregasi",
        `Agregasi selesai. ${keteranganBaru} Buka kunci rekap untuk melihat hasilnya.`,
        "sukses"
      );
    }
  } catch (galat) {
    aturPesan("pesan-agregasi", `Gagal menjalankan agregasi: ${galat.message}`, "galat");
  } finally {
    el("tombol-agregasi").disabled = false;
  }
});

el("tombol-muat-rekap").addEventListener("click", () => {
  muatDanDekripsiRekap();
});

el("saring-rekap-unit").addEventListener("input", (e) => {
  tampilkanTabelUnit(e.target.value);
});

el("filter-semua").addEventListener("click", () => aturFilterUnit("semua"));
el("filter-tampil").addEventListener("click", () => aturFilterUnit("tampil"));
el("filter-kecil").addEventListener("click", () => aturFilterUnit("kecil"));

el("tombol-muat-laporan").addEventListener("click", () => {
  aturPesan("pesan-laporan", "");
  muatDaftarLaporan();
});

el("tombol-tutup-uraian").addEventListener("click", () => {
  el("panel-uraian").hidden = true;
  el("uraian-teks").textContent = "";
});

async function muatAwal() {
  if (!window.crypto?.subtle) {
    aturPesan(
      "status-server",
      "Web Cryptography API tidak tersedia. Buka halaman ini melalui http://localhost:8000.",
      "galat"
    );
    return;
  }

  try {
    const resKonfig = await ambilJson("/api/konfigurasi");
    if (!resKonfig.ok) {
      throw new Error(`Gagal memuat konfigurasi (kode ${resKonfig.status}).`);
    }
    konfig = resKonfig.data;

    const resPublik = await ambilJson("/api/kunci-publik");
    if (resPublik.status === 404) {
      const kotak = el("status-server");
      kotak.className = "kotak-pesan peringatan";
      kotak.textContent = "Server aktif, tetapi kunci publik belum dibuat. Buat dan kirim kunci publik dulu di ";
      const tautan = document.createElement("a");
      tautan.href = "kunci.html";
      tautan.textContent = "Halaman Kunci";
      kotak.appendChild(tautan);
      kotak.appendChild(document.createTextNode("."));
    } else if (!resPublik.ok) {
      throw new Error(`Gagal memeriksa kunci publik (kode ${resPublik.status}).`);
    } else {
      aturPesan("status-server", "Server aktif dan kunci publik tersedia. Silakan buka berkas kunci di bawah.", "sukses");
    }

    await muatDaftarLaporan();
  } catch (galat) {
    aturPesan("status-server", galat.message, "galat");
    el("ringkasan-daftar").textContent = "Server tidak dapat dihubungi.";
  }
}

muatAwal();
