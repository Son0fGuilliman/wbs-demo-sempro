// isi-server.js: logika halaman Isi Server.
//
// Halaman ini memanggil GET /api/isi-server untuk menampilkan isi tabel
// `hasil_agregasi` dan `laporan` apa adanya, guna membuktikan kepada penguji
// bahwa administrator server hanya melihat ciphertext terenkripsi.

const el = (id) => document.getElementById(id);

let dataTerakhir = null;

function aturPesan(teks, jenis = "", sedangMuat = false) {
  const kotak = el("status-server");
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

function buatSel(teks, kelas = "") {
  const td = document.createElement("td");
  if (kelas) td.className = kelas;
  td.textContent = teks;
  return td;
}

function buatSelStatusAgregasi(idAgregasi) {
  const td = document.createElement("td");
  const lencana = document.createElement("span");
  if (idAgregasi) {
    lencana.className = "lencana-status sudah";
    lencana.textContent = `#${idAgregasi} · teragregasi`;
  } else {
    lencana.className = "lencana-status belum";
    lencana.textContent = "belum diagregasi";
  }
  td.appendChild(lencana);
  return td;
}

function tampilkanTabelAgregasi(daftarHasil) {
  const tbody = el("tabel-agregasi");
  tbody.textContent = "";

  if (daftarHasil.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "Belum ada hasil agregasi. Jalankan agregasi terlebih dahulu dari Halaman UIA.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const baris of daftarHasil) {
    const tr = document.createElement("tr");
    tr.appendChild(buatSel(String(baris.id_agregasi ?? "-"), "sel-kode"));
    tr.appendChild(buatSel(String(baris.periode ?? "-")));
    tr.appendChild(buatSel(String(baris.tanggal_diperbarui ?? "-")));
    tr.appendChild(buatSel(String(baris.jumlah_laporan ?? 0), "rata-kanan"));
    tr.appendChild(buatSel(`${baris.ct_agregasi ?? ""}…`, "sel-kode"));
    tbody.appendChild(tr);
  }
}

function tampilkanTabelLaporan(daftarLaporan) {
  const tbody = el("tabel-laporan");
  tbody.textContent = "";

  if (daftarLaporan.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.textContent = "Belum ada laporan tersimpan di server.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  const urutan = el("terbaru-dulu").checked
    ? [...daftarLaporan].reverse()
    : daftarLaporan;

  for (const baris of urutan) {
    const tr = document.createElement("tr");
    tr.appendChild(buatSel(String(baris.id_laporan ?? "-"), "sel-kode"));
    tr.appendChild(buatSel(String(baris.tanggal_diterima ?? "-")));
    tr.appendChild(buatSel(String(baris.status ?? "-")));
    tr.appendChild(buatSelStatusAgregasi(baris.id_agregasi));
    tr.appendChild(buatSel(`${baris.ct_counter ?? ""}…`, "sel-kode"));
    tr.appendChild(buatSel(String(baris.kunci_efemeral ?? "-"), "sel-kode"));
    tr.appendChild(buatSel(String(baris.iv_uraian ?? "-"), "sel-kode"));
    tr.appendChild(buatSel(`${baris.ct_uraian ?? ""}…`, "sel-kode"));
    tbody.appendChild(tr);
  }
}

async function muatIsiServer() {
  el("tombol-muat-ulang").disabled = true;
  aturPesan("Mengambil isi basis data dari server…", "", true);

  try {
    let balasan;
    try {
      balasan = await fetch("/api/isi-server");
    } catch {
      throw new Error("Server tidak dapat dihubungi. Pastikan server FastAPI sedang berjalan di http://localhost:8000.");
    }

    const jenis = balasan.headers.get("content-type") ?? "";
    if (!jenis.includes("application/json")) {
      throw new Error("API server tidak merespons dengan benar. Pastikan halaman dibuka lewat http://localhost:8000.");
    }

    const data = await balasan.json();
    if (!balasan.ok) {
      throw new Error(data?.detail || `Gagal memuat isi server (kode ${balasan.status}).`);
    }

    dataTerakhir = data;
    const daftarLaporan = Array.isArray(data.laporan) ? data.laporan : [];
    const daftarHasil = Array.isArray(data.hasil_agregasi) ? data.hasil_agregasi : [];
    const belumAgregasi = daftarLaporan.filter((b) => !b.id_agregasi).length;

    el("jumlah-laporan").textContent = String(daftarLaporan.length);
    el("jumlah-belum-agregasi").textContent = String(belumAgregasi);
    el("jumlah-hasil-agregasi").textContent = String(daftarHasil.length);

    tampilkanTabelAgregasi(daftarHasil);
    tampilkanTabelLaporan(daftarLaporan);

    const jam = new Date().toLocaleTimeString("id-ID");
    aturPesan(
      `Data server berhasil dimuat pukul ${jam}. Seluruh isi laporan dan rekap tampil dalam bentuk ciphertext.`,
      "sukses"
    );
  } catch (galat) {
    aturPesan(galat.message, "galat");
    el("tabel-agregasi").innerHTML = '<tr><td colspan="5">Data tidak dapat dimuat.</td></tr>';
    el("tabel-laporan").innerHTML = '<tr><td colspan="8">Data tidak dapat dimuat.</td></tr>';
  } finally {
    el("tombol-muat-ulang").disabled = false;
  }
}

el("tombol-muat-ulang").addEventListener("click", () => {
  muatIsiServer();
});

el("terbaru-dulu").addEventListener("change", () => {
  if (!dataTerakhir) return;
  tampilkanTabelLaporan(Array.isArray(dataTerakhir.laporan) ? dataTerakhir.laporan : []);
});

muatIsiServer();
