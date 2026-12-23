// pekerja.js: menjalankan fungsi kripto.js yang lama di Web Worker, supaya
// halaman tidak macet. Berkas ini dipakai di dua tempat: halaman mengimpor
// diPekerja, sedangkan browser menjalankan berkas yang sama sebagai worker.
//
// Contoh pemakaian di halaman:
//   import { diPekerja } from "./pekerja.js";
//   const acak = await diPekerja("siapkanAcak", n, konfig.J);
//   const M = await diPekerja("dekripsiRekap", hasil.ct_agregasi, kunci);

import { siapkanAcak, dekripsiRekap } from "./kripto.js";

const FUNGSI = { siapkanAcak, dekripsiRekap };

export function diPekerja(nama, ...masukan) {
  return new Promise((selesai, gagal) => {
    const pekerja = new Worker(new URL("./pekerja.js", import.meta.url), { type: "module" });
    const tutup = (lanjut, nilai) => { pekerja.terminate(); lanjut(nilai); };
    pekerja.onmessage = ({ data }) =>
      data.galat ? tutup(gagal, new Error(data.galat)) : tutup(selesai, data.hasil);
    pekerja.onerror = () => tutup(gagal, new Error("Web Worker gagal dijalankan."));
    pekerja.postMessage({ nama, masukan });
  });
}

// Bagian ini hanya berjalan di dalam worker, karena worker tidak punya document.
if (typeof document === "undefined" && typeof self !== "undefined") {
  self.onmessage = ({ data }) => {
    try {
      self.postMessage({ hasil: FUNGSI[data.nama](...data.masukan) });
    } catch (e) {
      self.postMessage({ galat: e.message });
    }
  };
}
