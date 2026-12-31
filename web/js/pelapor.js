// pelapor.js: logika halaman Pelapor.
//
// Alur kerja:
//   1. Ambil konfigurasi (daftar kategori, unit, parameter) dan kunci publik dari server.
//   2. Siapkan 6 bilangan acak Paillier (r^n mod n^2) di Web Worker melalui diPekerja
//      supaya halaman tidak macet saat menghitung.
//   3. Saat tombol Kirim ditekan:
//      - Ubah pilihan kategori & unit menjadi 6 bilangan counter (susunCounter).
//      - Enkripsi counter dengan bilangan acak sekali pakai (enkripsiCounter).
//      - Enkripsi objek { kategori, unit, uraian } dengan ECDH + HKDF + AES-GCM (enkripsiUraian).
//      - Kirim HANYA data terenkripsi ke POST /api/laporan.
//   4. Setelah terkirim, tampilkan ID laporan dan waktu enkripsi (termasuk meteran target S10),
//      lalu segera siapkan bilangan acak baru untuk laporan berikutnya.

import { susunCounter, enkripsiCounter, enkripsiUraian, dariHex } from "./kripto.js";
import { diPekerja } from "./pekerja.js";

const el = (id) => document.getElementById(id);

let konfig = null;           // balasan GET /api/konfigurasi
let publik = null;           // balasan GET /api/kunci-publik
let nPaillier = null;        // BigInt dari publik.paillier_n
let acakSiap = null;         // hasil siapkanAcak, berlaku untuk SATU laporan saja
let waktuSiapMs = 0;         // lama siapkanAcak (ms)
let sedangMemproses = false;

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

function aturLencanaMesin(status, teks) {
  const lencana = el("lencana-mesin");
  const titik = el("titik-mesin");
  el("teks-mesin").textContent = teks;

  if (status === "siap") {
    lencana.className = "pil pil-hijau";
    titik.className = "titik-hidup";
  } else if (status === "galat") {
    lencana.className = "pil pil-merah";
    titik.className = "titik-hidup merah";
  } else {
    lencana.className = "pil pil-kuning";
    titik.className = "titik-hidup kuning";
  }
}

function aturTahap(tahapAktif) {
  // tahapAktif: 1 = siapkan acak, 2 = siap/mengenkripsi, 3 = terkirim
  const daftar = [el("step-1"), el("step-2"), el("step-3")];
  daftar.forEach((node, idx) => {
    const no = idx + 1;
    node.classList.remove("aktif", "selesai");
    if (no < tahapAktif) node.classList.add("selesai");
    else if (no === tahapAktif) node.classList.add(tahapAktif === 3 ? "selesai" : "aktif");
  });
}

function formatWaktu(ms) {
  const detik = (ms / 1000).toFixed(2).replace(".", ",");
  return `${Math.round(ms)} ms (${detik} detik)`;
}

// Tunggu sampai tab benar-benar terlihat sebelum menghitung siapkanAcak,
// supaya browser tidak memperlambat Web Worker di latar belakang.
function tungguTabTerlihat() {
  if (document.visibilityState === "visible") return Promise.resolve();
  return new Promise((selesai) => {
    const saatBerubah = () => {
      if (document.visibilityState === "visible") {
        document.removeEventListener("visibilitychange", saatBerubah);
        selesai();
      }
    };
    document.addEventListener("visibilitychange", saatBerubah);
  });
}

async function ambilJson(url) {
  let balasan;
  try {
    balasan = await fetch(url);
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

function sinkronPilKategori(nilaiTerpilih) {
  const tombolPil = el("pil-kategori").querySelectorAll("button.pil-pilih");
  tombolPil.forEach((btn) => {
    btn.setAttribute("aria-pressed", btn.dataset.indeks === nilaiTerpilih ? "true" : "false");
  });
}

function isiPilihanKategori(daftarKategori) {
  const select = el("kategori");
  const wadahPil = el("pil-kategori");
  select.textContent = "";
  wadahPil.textContent = "";

  const awal = document.createElement("option");
  awal.value = "";
  awal.textContent = "-- Pilih kategori --";
  select.appendChild(awal);

  for (const item of daftarKategori) {
    const opsi = document.createElement("option");
    opsi.value = String(item.indeks);
    opsi.textContent = item.nama;
    select.appendChild(opsi);

    const tombol = document.createElement("button");
    tombol.type = "button";
    tombol.className = "pil-pilih";
    tombol.dataset.indeks = String(item.indeks);
    tombol.setAttribute("aria-pressed", "false");
    tombol.textContent = item.nama;
    tombol.disabled = true;
    tombol.addEventListener("click", () => {
      select.value = String(item.indeks);
      sinkronPilKategori(select.value);
    });
    wadahPil.appendChild(tombol);
  }
}

function isiPilihanUnit(daftarUnit, kataKunci = "") {
  const select = el("unit");
  const nilaiLama = select.value;
  const saring = kataKunci.trim().toLowerCase();

  const cocok = saring
    ? daftarUnit.filter((item) => item.nama.toLowerCase().includes(saring))
    : daftarUnit;

  select.textContent = "";
  const awal = document.createElement("option");
  awal.value = "";
  awal.textContent = cocok.length > 0 ? "-- Pilih unit --" : "-- Tidak ada unit yang cocok --";
  select.appendChild(awal);

  for (const item of cocok) {
    const opsi = document.createElement("option");
    opsi.value = String(item.indeks);
    opsi.textContent = item.nama;
    select.appendChild(opsi);
  }

  if (nilaiLama && cocok.some((item) => String(item.indeks) === nilaiLama)) {
    select.value = nilaiLama;
  } else if (saring && cocok.length === 1) {
    select.value = String(cocok[0].indeks);
  }

  el("info-unit").textContent = saring
    ? `Menampilkan ${cocok.length} dari ${daftarUnit.length} unit.`
    : `Tersedia ${daftarUnit.length} unit.`;
}

function aktifkanFormulir(aktif) {
  el("kategori").disabled = !aktif;
  el("cari-unit").disabled = !aktif;
  el("unit").disabled = !aktif;
  el("uraian").disabled = !aktif;
  el("pil-kategori").querySelectorAll("button.pil-pilih").forEach((btn) => {
    btn.disabled = !aktif;
  });
}

function perbaruiTombolKirim() {
  const siap = Boolean(konfig && publik && acakSiap && !sedangMemproses);
  el("tombol-kirim").disabled = !siap;
}

// Menyiapkan 6 bilangan acak sekali pakai di Web Worker.
async function siapkanBilanganAcak() {
  acakSiap = null;
  perbaruiTombolKirim();
  aturTahap(1);
  aturLencanaMesin("proses", "Menghitung acak Paillier…");
  aturPesan("status-halaman", "Menyiapkan enkripsi di browser (menghitung bilangan acak)…", "", true);

  await tungguTabTerlihat();
  const mulai = performance.now();
  acakSiap = await diPekerja("siapkanAcak", nPaillier, konfig.J);
  waktuSiapMs = performance.now() - mulai;

  aturTahap(2);
  aturLencanaMesin("siap", "Enkripsi lokal siap");
  aturPesan(
    "status-halaman",
    `Siap mengirim laporan. Penyiapan enkripsi selesai dalam ${formatWaktu(waktuSiapMs)}.`,
    "sukses"
  );
  perbaruiTombolKirim();
}

async function muatAwal() {
  el("tombol-muat-ulang").hidden = true;
  aktifkanFormulir(false);
  perbaruiTombolKirim();

  if (!window.crypto?.subtle) {
    aturLencanaMesin("galat", "Browser tak mendukung");
    aturPesan(
      "status-halaman",
      "Enkripsi browser tidak tersedia. Buka halaman ini melalui http://localhost:8000, bukan dengan klik dua kali pada berkas HTML.",
      "galat"
    );
    return;
  }

  aturLencanaMesin("proses", "Menghubungi server…");
  aturPesan("status-halaman", "Memeriksa server dan memuat konfigurasi…", "", true);

  try {
    const resKonfig = await ambilJson("/api/konfigurasi");
    if (!resKonfig.ok) {
      throw new Error(`Gagal memuat konfigurasi (kode ${resKonfig.status}).`);
    }
    konfig = resKonfig.data;
    isiPilihanKategori(konfig.kategori);
    isiPilihanUnit(konfig.unit);

    const resPublik = await ambilJson("/api/kunci-publik");
    if (resPublik.status === 404) {
      aturLencanaMesin("galat", "Kunci belum dibuat");
      const kotak = el("status-halaman");
      kotak.className = "kotak-pesan peringatan";
      kotak.textContent = "Kunci publik belum dibuat di server. Petugas UIA perlu membuat dan mengirim kunci publik terlebih dahulu di ";
      const tautan = document.createElement("a");
      tautan.href = "kunci.html";
      tautan.textContent = "Halaman Kunci";
      kotak.appendChild(tautan);
      kotak.appendChild(document.createTextNode("."));
      el("tombol-muat-ulang").hidden = false;
      return;
    }
    if (!resPublik.ok) {
      throw new Error(`Gagal mengambil kunci publik (kode ${resPublik.status}).`);
    }

    publik = resPublik.data;
    nPaillier = dariHex(publik.paillier_n);

    aktifkanFormulir(true);
    await siapkanBilanganAcak();
  } catch (galat) {
    aturLencanaMesin("galat", "Server tidak terjangkau");
    aturPesan("status-halaman", galat.message, "galat");
    el("tombol-muat-ulang").hidden = false;
  }
}

el("kategori").addEventListener("change", (e) => {
  sinkronPilKategori(e.target.value);
});

el("cari-unit").addEventListener("input", (e) => {
  if (!konfig) return;
  isiPilihanUnit(konfig.unit, e.target.value);
});

el("uraian").addEventListener("input", (e) => {
  el("hitung-karakter").textContent = `${e.target.value.length} karakter`;
});

el("tombol-muat-ulang").addEventListener("click", () => {
  muatAwal();
});

el("form-laporan").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (sedangMemproses || !acakSiap) return;

  const nilaiKategori = el("kategori").value;
  const nilaiUnit = el("unit").value;
  const teksUraian = el("uraian").value.trim();

  if (nilaiKategori === "") {
    aturPesan("pesan-kirim", "Pilih kategori pelanggaran terlebih dahulu.", "peringatan");
    el("kategori").focus();
    return;
  }
  if (nilaiUnit === "") {
    aturPesan("pesan-kirim", "Pilih unit terkait terlebih dahulu.", "peringatan");
    el("unit").focus();
    return;
  }
  if (teksUraian === "") {
    aturPesan("pesan-kirim", "Tuliskan uraian laporan terlebih dahulu.", "peringatan");
    el("uraian").focus();
    return;
  }

  const a = Number(nilaiKategori);
  const u = Number(nilaiUnit);

  sedangMemproses = true;
  perbaruiTombolKirim();
  aturTahap(2);
  aturLencanaMesin("proses", "Mengenkripsi di browser…");
  aturPesan("pesan-kirim", "Mengenkripsi counter dan uraian di browser…", "", true);

  let acakSudahDipakai = false;

  try {
    // Kunci diambil lagi, karena bisa saja sudah diganti sejak halaman dibuka.
    const resPublik = await ambilJson("/api/kunci-publik");
    if (!resPublik.ok) {
      throw new Error("Kunci publik belum ada di server. Buat dan kirim kunci dulu di Halaman Kunci.");
    }
    if (resPublik.data.paillier_n !== publik.paillier_n) {
      nPaillier = dariHex(resPublik.data.paillier_n);
      publik = resPublik.data;
      await siapkanBilanganAcak();
    }
    publik = resPublik.data;

    // 1. Enkripsi di browser (hanya memanggil fungsi dari kripto.js).
    const mulaiEnkripsi = performance.now();
    const m = susunCounter(a, u, konfig);
    const ctCounter = enkripsiCounter(m, acakSiap, nPaillier);
    acakSudahDipakai = true; // enkripsiCounter mengosongkan acakSiap agar hanya sekali pakai.
    const paketUraian = await enkripsiUraian(
      { kategori: a, unit: u, uraian: teksUraian },
      publik.uia_pub
    );
    const waktuKirimMs = performance.now() - mulaiEnkripsi;
    const totalEnkripsiMs = waktuSiapMs + waktuKirimMs;

    // 2. Kirim HANYA 4 field terenkripsi sesuai kontrak API bagian 5.4.
    aturPesan("pesan-kirim", "Mengirim data terenkripsi ke server…", "", true);
    let balasan;
    try {
      balasan = await fetch("/api/laporan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ct_counter: ctCounter,
          kunci_efemeral: paketUraian.kunci_efemeral,
          iv_uraian: paketUraian.iv_uraian,
          ct_uraian: paketUraian.ct_uraian,
        }),
      });
    } catch {
      throw new Error("Server tidak dapat dihubungi saat mengirim laporan. Pastikan server masih berjalan.");
    }

    const hasil = await balasan.json().catch(() => null);
    if (balasan.status === 409) {
      throw new Error("Kunci publik belum ada di server. Buat dan kirim kunci dulu di Halaman Kunci.");
    }
    if (balasan.status === 422) {
      throw new Error("Server menolak format kiriman terenkripsi (kode 422).");
    }
    if (!balasan.ok || !hasil?.id_laporan) {
      throw new Error(`Pengiriman gagal (kode ${balasan.status}).`);
    }

    // 3. Tampilkan hasil sukses, waktu enkripsi, dan meteran target S10 (<= 3000 ms).
    aturTahap(3);
    el("hasil-id").textContent = hasil.id_laporan;
    el("hasil-waktu-total").textContent = formatWaktu(totalEnkripsiMs);
    el("hasil-waktu-rinci").textContent =
      `Siap acak: ${Math.round(waktuSiapMs)} ms · Enkripsi kirim: ${Math.round(waktuKirimMs)} ms`;

    const meteran = el("meteran-s10");
    const persen = Math.min(100, Math.max(6, Math.round((totalEnkripsiMs / 3000) * 100)));
    meteran.style.width = `${persen}%`;
    meteran.className = totalEnkripsiMs > 3000 ? "isi-meteran lambat" : "isi-meteran";
    el("ringkasan-enkripsi").hidden = false;

    aturPesan(
      "pesan-kirim",
      "Laporan terenkripsi berhasil dikirim ke server. Data polos tidak pernah meninggalkan browser.",
      "sukses"
    );

    // Kosongkan formulir untuk laporan berikutnya.
    el("form-laporan").reset();
    el("hitung-karakter").textContent = "0 karakter";
    sinkronPilKategori("");
    isiPilihanUnit(konfig.unit, "");
  } catch (galat) {
    aturPesan("pesan-kirim", `Gagal mengirim laporan: ${galat.message}`, "galat");
  } finally {
    sedangMemproses = false;
    if (acakSudahDipakai && konfig && nPaillier) {
      try {
        await siapkanBilanganAcak();
      } catch (galatAcak) {
        aturLencanaMesin("galat", "Gagal menyiapkan acak");
        aturPesan("status-halaman", `Gagal menyiapkan enkripsi baru: ${galatAcak.message}`, "galat");
      }
    } else {
      perbaruiTombolKirim();
    }
  }
});

muatAwal();
