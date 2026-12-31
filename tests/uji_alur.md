# Daftar Periksa Uji Manual Alur Demo SemPro WBS

Penanggung jawab: **Zacky Yusup Hakim**  
Tujuan: Memastikan seluruh alur demo SemPro berjalan tanpa kesalahan, mudah dipakai, terbaca dari jarak proyektor, dan dapat dioperasikan ulang di dua laptop berbeda sebelum demo dibekukan (3 Januari 2027).

> **Penting:** Gunakan hanya **data sintetis** selama pengujian. Jangan pernah menggunakan laporan asli, data pribadi, atau mengunggah berkas `*.kunci.json` dan `*.db` ke GitHub.

---

## 1. Catatan Perangkat Uji (Wajib 2 Laptop)

| Perangkat | Spesifikasi Singkat (OS, CPU, RAM) | Versi Chrome | Tanggal Uji | Penguji | Hasil Akhir |
|---|---|---|---|---|---|
| Laptop 1 (Utama) | | | | | [ ] Lulus / [ ] Gagal |
| Laptop 2 (Bukan milik pembuat) | | | | | [ ] Lulus / [ ] Gagal |

---

## 2. Persiapan Sebelum Uji

1. Pastikan Python 3.12, Node.js 20+, dan Google Chrome terbaru terpasang.
2. Jalankan uji otomatis modul kripto dan server terlebih dahulu:
   - `npm run uji` → hasil `pass 14`, `fail 0`.
   - `.venv\Scripts\python -m pytest` → seluruh tes server lulus.
3. Jalankan server FastAPI tanpa log alamat IP:
   ```powershell
   .venv\Scripts\python -m uvicorn server.main:app --port 8000 --no-access-log
   ```
4. Buka `http://localhost:8000` di Google Chrome (jangan klik dua kali berkas `.html`).
5. Buka **Halaman Kunci** (`http://localhost:8000/kunci.html`), buat kunci dengan passphrase minimal 12 karakter, unduh `rekap.kunci.json` dan `laporan.kunci.json`, lalu kirim kunci publik ke server.
6. Jalankan skrip pengisi 75 laporan sintetis di terminal lain (memerlukan 1–4 menit):
   ```powershell
   node skrip/isi_data.mjs
   ```

---

## 3. Uji Wajib Sebelum Pembekuan (Sesuai Panduan Bagian 7.2)

| No. | Skenario Uji | Langkah | Hasil yang Diharapkan | Laptop 1 | Laptop 2 |
|---|---|---|---|---|---|
| 1 | **Rekap 75 laporan (S7 & S8)** | Buka `uia.html` → jalankan agregasi → buka `rekap.kunci.json` dengan passphrase benar. | Kategori A = **12**, B = **18**, C = **21**, D = **15**, E = **9**; Unit 007 = **9**; Total = **75**. Angka `< 3` (termasuk 0, 1, 2) tampil sebagai **`< 3`**. Unit `>= 3` muncul di bagian atas tabel 200 unit. | [ ] | [ ] |
| 2 | **Tambah 1 laporan Kategori B, Unit 007 (S10)** | Buka `pelapor.html` → pilih **Kategori B**, **Unit 007**, isi uraian sintetis (mis. `"Uji demo unik 202701"`) → kirim → catat waktu enkripsi → jalankan agregasi di `uia.html`. | Waktu enkripsi `<= 3 detik` di laptop (target S10). Setelah agregasi: Kategori B = **19**, Unit 007 = **10**, Total = **76**. Tombol kirim kembali siap setelah penyiapan acak ulang selesai. | [ ] | [ ] |
| 3 | **Agregasi dijalankan dua kali** | Di `uia.html`, tekan lagi tombol **Jalankan agregasi di server** tanpa mengirim laporan baru. | Server melaporkan `0 laporan baru`. Seluruh angka rekap tetap sama (B = 19, Unit 007 = 10, Total = 76). | [ ] | [ ] |
| 4 | **Cek teks uraian di berkas SQLite (S1)** | Buka `isi-server.html` dan cari teks uraian `"Uji demo unik 202701"` di berkas `*.db` SQLite (mis. dengan `Select-String` atau penampil SQLite). | Teks uraian tidak ditemukan di `isi-server.html` maupun berkas SQLite. Di `isi-server.html` tampil keterangan *"Inilah yang dilihat administrator server"* dan seluruh isi berupa ciphertext. Tidak ada alamat IP pelapor di DB maupun log terminal. | [ ] | [ ] |
| 5 | **Passphrase salah & berkas tertukar (S2)** | Di `uia.html`, coba buka `rekap.kunci.json` dengan passphrase salah. Ulangi pada `laporan.kunci.json`. Coba juga unggah `laporan.kunci.json` di kolom kunci rekap (dan sebaliknya). | Muncul pesan galat yang jelas, rekap dan isi laporan tidak terbuka, kolom passphrase otomatis dikosongkan. | [ ] | [ ] |
| 6 | **Periksa tab Network di Chrome DevTools (S1, S2, S3)** | Buka `F12` → tab **Network** → kirim 1 laporan di `pelapor.html`, lalu buka kunci & rekap di `uia.html`. Periksa payload setiap permintaan ke `/api/...`. | `POST /api/laporan` hanya mengirim `ct_counter` (6 hex), `kunci_efemeral`, `iv_uraian`, `ct_uraian`. Tidak ada kategori polos, unit polos, uraian polos, nama, kunci privat, atau passphrase yang pernah terkirim ke server. | [ ] | [ ] |
| 7 | **Internet dimatikan** | Matikan Wi-Fi dan cabut kabel LAN → muat ulang `index.html`, `pelapor.html`, `uia.html`, dan `isi-server.html` → kirim 1 laporan, agregasi, buka rekap dan uraian. | Seluruh tampilan, font, enkripsi, agregasi, dan dekripsi tetap berjalan normal tanpa error aset eksternal. | [ ] | [ ] |
| 8 | **Jalankan ulang setelah reset** | Jalankan `.venv\Scripts\python skrip/reset.py` (dan uji sekali lagi dengan `--semua`), lalu ulangi alur dari awal. | Setelah `reset.py`: laporan & rekap kosong, kunci publik tetap ada. Setelah `reset.py --semua`: kunci publik ikut terhapus, alur buat kunci → isi data → kirim → agregasi → buka rekap berhasil lagi. | [ ] | [ ] |

---

## 4. Uji Pembukaan Isi Laporan di Halaman UIA

- [ ] Sebelum `laporan.kunci.json` dibuka, klik **Buka laporan** menampilkan peringatan jelas tanpa error konsol.
- [ ] Setelah `laporan.kunci.json` dibuka dengan passphrase benar, klik **Buka laporan** pada laporan Kategori B / Unit 007 menampilkan nama kategori, nama unit, dan uraian asli secara tepat.
- [ ] Klik **Tutup isi laporan** dan **Tutup kunci laporan** membersihkan tampilan uraian dan menghapus kunci dari memori halaman.

---

## 5. Uji Pesan Kondisi Galat (Bagian 6.3)

| Kondisi | Halaman yang Diuji | Hasil yang Diharapkan | Status |
|---|---|---|---|
| **Server mati** (hentikan `uvicorn` sementara) | `pelapor.html`, `uia.html`, `isi-server.html` | Muncul pesan galat bahasa Indonesia yang jelas bahwa server tidak dapat dihubungi di `http://localhost:8000` (bukan halaman kosong atau error mentah). | [ ] |
| **Kunci publik belum dibuat** (setelah `reset.py --semua`) | `pelapor.html`, `uia.html` | Muncul pesan peringatan yang jelas beserta tautan langsung ke **Halaman Kunci** (`kunci.html`). | [ ] |
| **Agregasi belum dijalankan** (setelah `reset.py`) | `uia.html` | Saat kunci rekap dibuka, muncul pesan bahwa agregasi belum pernah dijalankan dan mengarahkan menekan tombol agregasi. | [ ] |
| **Buka berkas HTML langsung** (`file://`) | `pelapor.html`, `uia.html` | Muncul pesan jelas untuk membuka melalui `http://localhost:8000`. | [ ] |

---

## 6. Uji Aksesibilitas, Proyektor, dan Kemudahan Pakai (Bagian 6.3)

- [ ] **Papan ketik saja:** Seluruh alur (navigasi dari `index.html` → `pelapor.html` isi & kirim → `isi-server.html` muat ulang → `uia.html` buka kedua kunci, agregasi, buka laporan) dapat dilakukan **tanpa mouse** (`Tab`, `Shift+Tab`, panah atas/bawah, `Enter`, `Spasi`).
- [ ] **Indikator fokus terlihat:** Setiap tombol, tautan, input, dan dropdown menampilkan garis fokus kuning yang jelas saat dipilih lewat `Tab`.
- [ ] **Label lengkap:** Seluruh input, select, checkbox, dan textarea memiliki `<label>` yang jelas dan terhubung (`for` ↔ `id`).
- [ ] **Keterbacaan jarak proyektor:** Diuji pada resolusi proyektor (`1280×720` / `1366×768`) dan dilihat dari jarak ±3–4 meter; judul, angka rekap, penanda `< 3`, dan spanduk *"Inilah yang dilihat administrator server"* terbaca jelas.
- [ ] **Tidak meminta identitas (S3):** Di `pelapor.html` dipastikan tidak ada kolom nama, NIM, email, atau nomor telepon.
- [ ] **Uji orang di luar tim:** Minta minimal 1 orang di luar tim mengirim 1 laporan sintetis di `pelapor.html` tanpa dibantu.
  - Nama/Inisial penguji luar: _______________
  - Berhasil tanpa dibantu? `[ ] Ya` / `[ ] Tidak`
  - Catatan perbaikan (jika ada): _______________________________________________

---

## 7. Daftar Periksa Rekaman Video Cadangan (Setelah Demo Dibekukan 3 Januari 2027)

Rekam satu kali alur demo utuh berdurasi sekitar **4 menit** (sesuai skenario Bagian 8 Panduan Tim) sebagai cadangan bila terjadi kendala teknis saat SemPro:

- [ ] Data awal 75 laporan sintetis sudah terisi dan diagregasi sebelum rekaman dimulai.
- [ ] Menit `0.00` — Buka `uia.html`, pilih berkas kunci, tampilkan rekap awal (Kategori B = 18, total 75).
- [ ] Menit `1.00` — Buka `pelapor.html`, kirim 1 laporan (Kategori B, Unit 007), tunjukkan waktu enkripsi.
- [ ] Menit `2.00` — Buka `isi-server.html`, tunjukkan data terenkripsi yang dilihat administrator server.
- [ ] Menit `2.45` — Jalankan agregasi di server tanpa kunci privat.
- [ ] Menit `3.15` — Buka rekap terbaru di `uia.html` (Kategori B = 19, Unit 007 = 10, total 76), lalu buka 1 isi laporan.
- [ ] Audio jelas, layar terbaca tajam (minimal 1080p/720p), dan berkas video disimpan luring di laptop presentasi serta salinan cadangan (flashdisk).
