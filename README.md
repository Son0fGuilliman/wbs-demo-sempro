# Demo SemPro WBS

Demo alur inti *whistleblowing system* berbasis *homomorphic encryption*: laporan dienkripsi di *browser*, dijumlahkan server tanpa dibuka, lalu rekapnya dibaca petugas yang memegang kunci. Penjelasan lengkap, kontrak API, dan pembagian kerja ada di Panduan Tim.

Demo ini hanya untuk data sintetis.

## Keadaan saat ini

| Bagian | Berkas | Penanggung jawab | Keadaan |
|---|---|---|---|
| Enkripsi dan dekripsi | `web/js/kripto.js`, `web/js/pekerja.js` | Azmi | Selesai dan lulus uji |
| Halaman Kunci | `web/kunci.html`, `web/js/kunci.js` | Azmi | Selesai dan tersambung ke server |
| Server, basis data, data sintetis | `server/`, `skrip/` | Marsell | Selesai dan lulus uji |
| Halaman Awal, Pelapor, UIA, Isi Server | `web/` | Zacky | Selesai dibuat, menunggu diperiksa Zacky dan uji manual di `tests/uji_alur.md` |

## Yang perlu dipasang

- Node.js 20 atau lebih baru
- Python 3.12
- Google Chrome

## Menguji enkripsi

```
npm run uji
```

Hasil yang benar: `pass 13` dan `fail 0`. Uji ini memerlukan sekitar 1 menit.

## Menjalankan demo

Pemasangan, cukup satu kali (PowerShell di Windows):

```
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

1. Jalankan server dan biarkan jendelanya terbuka:

   ```
   .venv\Scripts\python -m uvicorn server.main:app --port 8000 --no-access-log
   ```

2. Buka `http://localhost:8000/kunci.html`, buat kunci, unduh kedua berkasnya, lalu kirim kunci publik ke server.
3. Di jendela lain, kirim 75 laporan sintetis. Ini memerlukan 1 sampai 4 menit, jadi lakukan sebelum presentasi:

   ```
   node skrip/isi_data.mjs
   ```

4. Buka `http://localhost:8000`. Buka halaman Pelapor, UIA, dan Isi Server di tab yang berbeda, karena kunci di halaman UIA dilupakan saat tab itu pindah halaman atau dimuat ulang.

Jangan membuka berkas HTML dengan klik dua kali, karena enkripsi *browser* hanya berjalan di localhost atau HTTPS.

Untuk mengulang demo:

```
.venv\Scripts\python skrip/reset.py
.venv\Scripts\python skrip/reset.py --semua
```

Perintah pertama menghapus laporan dan rekap. Perintah kedua ikut menghapus kunci publik, sehingga kunci perlu dikirim lagi.

## Menguji server

```
.venv\Scripts\python -m pytest
```

Uji ini memakai basis data sementara, jadi data demo tidak berubah.

## Menguji seluruh alur

Ikuti daftar periksa di `tests/uji_alur.md`.

## Contoh pemakaian untuk halaman lain

Halaman Pelapor:

```js
import { susunCounter, enkripsiCounter, enkripsiUraian, dariHex } from "./kripto.js";
import { diPekerja } from "./pekerja.js";

const konfig = await (await fetch("/api/konfigurasi")).json();
const publik = await (await fetch("/api/kunci-publik")).json();
const n = dariHex(publik.paillier_n);

// Saat halaman dibuka, dan sekali lagi setelah setiap pengiriman.
const acak = await diPekerja("siapkanAcak", n, konfig.J);

// Saat tombol Kirim ditekan. a = indeks kategori, u = indeks unit.
const kiriman = {
  ct_counter: enkripsiCounter(susunCounter(a, u, konfig), acak, n),
  ...(await enkripsiUraian({ kategori: a, unit: u, uraian }, publik.uia_pub)),
};
```

Halaman UIA:

```js
import { bukaBerkasKunci, bacaSlot, dekripsiUraian } from "./kripto.js";
import { diPekerja } from "./pekerja.js";

const kunciRekap = await bukaBerkasKunci(isiBerkasRekap, passphraseRekap);
const hasil = await (await fetch("/api/agregasi")).json();
const M = await diPekerja("dekripsiRekap", hasil.ct_agregasi, kunciRekap);
const X = bacaSlot(M, konfig);        // X[a][u] = jumlah laporan

const kunciLaporan = await bukaBerkasKunci(isiBerkasLaporan, passphraseLaporan);
const isi = await dekripsiUraian(laporan, kunciLaporan);
```

`acak` hanya berlaku untuk satu laporan dan dikosongkan setelah dipakai.

## Kerahasiaan

Berkas `*.kunci.json` dan `*.db` tidak boleh diunggah. Keduanya sudah tercantum di `.gitignore`, tetapi tetap periksa `git status` sebelum setiap *commit*.
