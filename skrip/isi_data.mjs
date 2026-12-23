// isi_data.mjs: mengirim 75 laporan sintetis lewat API, sesuai panduan bagian 5.7.
// Jalankan setelah server menyala dan kunci publik sudah dikirim:
//   node skrip/isi_data.mjs
//
// Setiap laporan dienkripsi dengan fungsi yang sama seperti di halaman Pelapor.
// Bagian yang lama (siapkanAcak) dibagi ke beberapa thread supaya lebih cepat.

import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import {
  siapkanAcak, susunCounter, enkripsiCounter, enkripsiUraian, dariHex,
} from "../web/js/kripto.js";

const SERVER = process.env.WBS_SERVER ?? "http://127.0.0.1:8000";

// Baris: [indeks unit, jumlah kategori A, B, C, D, E]. Indeks dimulai dari 0.
// Total kategori: A 12, B 18, C 21, D 15, E 9. Total Unit 007: 9.
const SEBARAN = [
  [0, 1, 2, 2, 2, 1],
  [1, 1, 2, 2, 1, 1],
  [2, 1, 2, 2, 1, 1],
  [3, 1, 2, 3, 1, 0],
  [4, 1, 1, 2, 2, 1],
  [5, 1, 2, 2, 1, 1],
  [6, 2, 3, 2, 1, 1],                 // Unit 007
  [7, 1, 1, 2, 2, 1],
  [8, 1, 1, 2, 2, 1],
  [9, 1, 1, 2, 2, 1],
  [24, 1, 1, 0, 0, 0],                // Unit 025, supaya tampilan "< 3" terlihat
];

async function panggil(alamat, pilihan) {
  let balasan;
  try {
    balasan = await fetch(SERVER + alamat, pilihan);
  } catch {
    throw new Error(`Server tidak dapat dihubungi di ${SERVER}. Jalankan server terlebih dahulu.`);
  }
  if (alamat === "/api/kunci-publik" && balasan.status === 404) {
    throw new Error("Kunci publik belum ada. Buat dan kirim kunci lewat halaman Kunci.");
  }
  if (!balasan.ok) throw new Error(`${alamat} membalas dengan kode ${balasan.status}.`);
  return balasan.json();
}

// Menjalankan siapkanAcak di satu thread dan menunggu hasilnya.
function acakDari(pekerja, n, J) {
  return new Promise((selesai, gagal) => {
    pekerja.removeAllListeners();
    pekerja.once("message", selesai);
    pekerja.once("error", gagal);
    pekerja.postMessage({ n, J });
  });
}

async function utama() {
  const konfig = await panggil("/api/konfigurasi");
  const publik = await panggil("/api/kunci-publik");
  if ((await panggil("/api/laporan")).length > 0) {
    throw new Error("Server sudah berisi laporan. Jalankan python skrip/reset.py, lalu ulangi.");
  }
  const n = dariHex(publik.paillier_n);

  const antrean = SEBARAN.flatMap(([u, ...jumlah]) =>
    jumlah.flatMap((banyak, a) => Array.from({ length: banyak }, () => [a, u])));
  // Diacak, supaya urutan di server tidak mengikuti urutan kategori dan unit.
  for (let i = antrean.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [antrean[i], antrean[j]] = [antrean[j], antrean[i]];
  }

  const total = antrean.length;
  let terkirim = 0;
  const mulai = Date.now();
  // Satu inti prosesor disisakan supaya laptop tetap dapat dipakai.
  const jumlahThread = Math.min(8, Math.max(1, availableParallelism() - 1));
  const paraPekerja = Array.from({ length: jumlahThread },
    () => new Worker(new URL(import.meta.url)));
  try {
    await Promise.all(paraPekerja.map(async (pekerja) => {
      while (antrean.length > 0) {
        const [a, u] = antrean.pop();
        const uraian = `Uraian sintetis untuk ${konfig.kategori[a].nama}, ${konfig.unit[u].nama}.`;
        const acak = await acakDari(pekerja, n, konfig.J);
        await panggil("/api/laporan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ct_counter: enkripsiCounter(susunCounter(a, u, konfig), acak, n),
            ...(await enkripsiUraian({ kategori: a, unit: u, uraian }, publik.uia_pub)),
          }),
        });
        terkirim++;
        if (terkirim % 15 === 0) console.log(`${terkirim} dari ${total} laporan terkirim`);
      }
    }));
  } finally {
    await Promise.all(paraPekerja.map((pekerja) => pekerja.terminate()));
  }
  console.log(`Selesai dalam ${Math.round((Date.now() - mulai) / 1000)} detik.`);
  console.log("Berikutnya, jalankan agregasi dari halaman UIA.");
}

if (isMainThread) {
  await utama().catch((galat) => {
    console.error(`Gagal: ${galat.message}`);
    process.exitCode = 1;
  });
} else {
  parentPort.on("message", ({ n, J }) => parentPort.postMessage(siapkanAcak(n, J)));
}
