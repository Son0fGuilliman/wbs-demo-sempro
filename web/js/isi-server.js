// isi-server.js: menampilkan isi basis data apa adanya, dengan nama kolom asli.
// Halaman ini tidak mengimpor kripto.js, karena tidak ada yang dapat dibuka.

const el = (id) => document.getElementById(id);

function pesan(teks, jenis = "") {
  el("pesan").textContent = teks;
  el("pesan").dataset.jenis = jenis;
}

function isiTabel(id, daftar) {
  const barisTabel = (nilai, nama) => {
    const tr = document.createElement("tr");
    tr.append(...nilai.map((isi) => {
      const sel = document.createElement(nama);
      if (nama === "th") sel.scope = "col";
      sel.textContent = isi ?? "NULL";
      return sel;
    }));
    return tr;
  };
  const kepala = document.createElement("thead");
  const badan = document.createElement("tbody");
  if (daftar.length === 0) {
    badan.append(barisTabel(["Tabel ini masih kosong."], "td"));
  } else {
    kepala.append(barisTabel(Object.keys(daftar[0]), "th"));
    badan.append(...daftar.toReversed().map((baris) => barisTabel(Object.values(baris), "td")));
  }
  el(id).replaceChildren(kepala, badan);
}

async function muat() {
  pesan("Memuat data…", "proses");
  try {
    let balasan;
    try {
      balasan = await fetch("/api/isi-server");
    } catch {
      throw new Error("Server tidak dapat dihubungi. Pastikan server menyala, lalu tekan Muat ulang data.");
    }
    if (!balasan.ok) throw new Error(`Server menolak permintaan (kode ${balasan.status}).`);
    const isi = await balasan.json();
    isiTabel("hasil_agregasi", isi.hasil_agregasi);
    isiTabel("laporan", isi.laporan);
    pesan(`${isi.laporan.length} laporan tersimpan.`);
  } catch (galat) {
    pesan(galat.message, "salah");
  }
}

el("tombol-muat").addEventListener("click", muat);
muat();
