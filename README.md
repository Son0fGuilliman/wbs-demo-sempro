# Demo SemPro WBS

Demo alur inti *whistleblowing system* berbasis *homomorphic encryption*: laporan dienkripsi di *browser*, dijumlahkan server tanpa dibuka, lalu rekapnya dibaca petugas yang memegang kunci. Penjelasan lengkap, kontrak API, dan pembagian kerja ada di Panduan Tim.

Demo ini hanya untuk data sintetis.

## Keadaan saat ini

| Bagian | Berkas | Penanggung jawab | Keadaan |
|---|---|---|---|
| Enkripsi dan dekripsi | `web/js/kripto.js`, `web/js/pekerja.js` | Azmi | Selesai dan lulus uji |
| Halaman Kunci | `web/kunci.html`, `web/js/kunci.js` | Azmi | Selesai, menunggu server |
| Server, basis data, data sintetis | `server/`, `skrip/` | Marsell | Belum dibuat |
| Halaman Awal, Pelapor, UIA, Isi Server | `web/` | Zacky | Belum dibuat |

## Yang perlu dipasang

- Node.js 20 atau lebih baru
- Python 3.12
- Google Chrome

## Menguji enkripsi

```
npm run uji
```

Hasil yang benar: `pass 13` dan `fail 0`. Uji ini memerlukan sekitar 1 menit.

## Membuka halaman Kunci sebelum server ada

```
python -m http.server 8000 --directory web
```

Buka `http://localhost:8000/kunci.html`. Jangan membuka berkas HTML dengan klik dua kali, karena enkripsi *browser* hanya berjalan di localhost atau HTTPS.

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
