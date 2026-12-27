# Daftar periksa uji alur

Uji manual seluruh alur demo di Google Chrome. Jalankan di dua laptop, dan salah satunya bukan laptop pembuatnya. Isi kolom hasil dengan "lulus" atau catatan masalahnya.

| | Laptop 1 | Laptop 2 |
|---|---|---|
| Penguji | | |
| Tanggal | | |
| Versi Chrome | | |

## A. Persiapan

Jalankan `reset.py --semua` hanya jika kunci dan laporan yang ada sekarang memang boleh dihapus.

| No. | Langkah | Hasil yang diharapkan | Laptop 1 | Laptop 2 |
|---|---|---|---|---|
| A1 | Jalankan `python skrip/reset.py --semua`, lalu nyalakan server | Server berjalan di `http://localhost:8000` | | |
| A2 | Buka halaman Pelapor sebelum ada kunci | Muncul pesan bahwa kunci publik belum ada | | |
| A3 | Buat kunci, unduh kedua berkas, kirim kunci publik | "Kunci publik tersimpan di server." | | |
| A4 | Jalankan `node skrip/isi_data.mjs` | 75 laporan terkirim dalam 1 sampai 4 menit | | |

## B. Alur demo

Buka halaman Pelapor, UIA, dan Isi Server di tab yang berbeda. Kunci di halaman UIA dilupakan jika tab itu pindah halaman atau dimuat ulang.

| No. | Langkah | Hasil yang diharapkan | Laptop 1 | Laptop 2 |
|---|---|---|---|---|
| B1 | UIA: jalankan agregasi | "75 laporan baru dijumlahkan" | | |
| B2 | UIA: buka rekap dengan `rekap.kunci.json` | Total 75. A 12, B 18, C 21, D 15, E 9. Unit 007 berjumlah 9 | | |
| B3 | UIA: buka daftar unit kecil | Unit 025 dan unit tanpa laporan sama-sama ditulis "< 3" | | |
| B4 | Pelapor: kirim Kategori B, Unit 007, dengan uraian contoh | "Laporan terkirim", waktu enkripsi paling lama 3 detik | | |
| B5 | Isi Server: muat ulang data | Laporan baru ada di baris teratas dengan `id_agregasi` NULL. Tidak ada kategori, unit, atau uraian yang terbaca | | |
| B6 | UIA: jalankan agregasi, lalu perbarui rekap | Total 76, B menjadi 19, Unit 007 menjadi 10 | | |
| B7 | UIA: jalankan agregasi sekali lagi | "Tidak ada laporan baru", angka rekap tidak berubah | | |
| B8 | UIA: buka kunci laporan, lalu buka laporan teratas | Kategori B, Unit 007, dan uraian yang tadi ditulis | | |

## C. Pesan kesalahan

| No. | Langkah | Hasil yang diharapkan | Laptop 1 | Laptop 2 |
|---|---|---|---|---|
| C1 | UIA: isi passphrase yang salah | Muncul pesan yang jelas, rekap tidak terbuka | | |
| C2 | UIA: pilih `laporan.kunci.json` untuk rekap | Muncul pesan bahwa berkasnya tertukar | | |
| C3 | Matikan server, lalu kirim laporan | Muncul pesan bahwa server tidak dapat dihubungi, isi formulir tidak hilang | | |
| C4 | Nyalakan server lagi, lalu kirim formulir yang sama | Laporan terkirim | | |

## D. Kerahasiaan

| No. | Langkah | Hasil yang diharapkan | Laptop 1 | Laptop 2 |
|---|---|---|---|---|
| D1 | Buka tab Network di Chrome, lalu ulangi B4 | Kiriman `/api/laporan` hanya berisi `ct_counter`, `kunci_efemeral`, `iv_uraian`, dan `ct_uraian` | | |
| D2 | Dengan tab Network terbuka, ulangi B2 dan B8 | Tidak ada kunci privat atau passphrase yang dikirim | | |
| D3 | Cari teks uraian di `wbs.db` | Tidak ditemukan | | |
| D4 | Matikan internet, lalu ulangi bagian B | Semua tetap berjalan | | |

## E. Kemudahan pakai

| No. | Langkah | Hasil yang diharapkan | Laptop 1 | Laptop 2 |
|---|---|---|---|---|
| E1 | Jalankan bagian B dengan papan ketik saja | Semua isian dan tombol terjangkau, dan fokusnya terlihat | | |
| E2 | Tampilkan di proyektor | Tulisan terbaca dari baris belakang | | |
| E3 | Minta orang di luar tim mengirim laporan | Berhasil tanpa dibantu | | |
| E4 | Jalankan `python skrip/reset.py`, lalu ulangi A4 dan bagian B | Seluruh alur berhasil lagi | | |
