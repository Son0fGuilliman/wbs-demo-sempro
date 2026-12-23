"""agregasi.py: menjumlahkan laporan tanpa membukanya.

Sifat Paillier: jika dua ciphertext dikalikan modulo n^2, hasilnya adalah
enkripsi dari JUMLAH isinya. Jadi server cukup mengalikan. Yang dipakai hanya
n, yaitu kunci publik. Kunci privat tidak diperlukan dan tidak pernah ada di sini.
"""

from datetime import date
from time import perf_counter

import gmpy2

PANJANG_CT = 768  # byte, ukuran satu ciphertext Paillier


def pecah(data):
    """Memecah 4.608 byte dari basis data menjadi 6 bilangan."""
    return [
        gmpy2.mpz(int.from_bytes(data[i:i + PANJANG_CT], "big"))
        for i in range(0, len(data), PANJANG_CT)
    ]


def gabung(bilangan):
    """Kebalikan dari pecah: 6 bilangan menjadi 4.608 byte."""
    return b"".join(int(c).to_bytes(PANJANG_CT, "big") for c in bilangan)


def jalankan(db, periode, J):
    """Mengalikan laporan yang belum dijumlahkan ke hasil sebelumnya.

    Fungsi ini dipanggil di dalam satu transaksi, sehingga hasil perkalian dan
    tanda id_agregasi tersimpan bersama atau tidak sama sekali.
    """
    mulai = perf_counter()
    lama = db.execute(
        "SELECT * FROM hasil_agregasi WHERE periode = ?", (periode,)).fetchone()
    baru = db.execute(
        "SELECT id_laporan, ct_counter FROM laporan WHERE id_agregasi IS NULL").fetchall()
    jumlah = (lama["jumlah_laporan"] if lama else 0) + len(baru)

    if baru:
        n = gmpy2.mpz(db.execute(
            "SELECT nilai_kunci FROM kunci_publik WHERE jenis = 'paillier'").fetchone()[0], 16)
        n2 = n * n
        # Angka 1 tidak mengubah hasil perkalian, jadi dipakai sebagai awal.
        hasil = pecah(lama["ct_agregasi"]) if lama else [gmpy2.mpz(1)] * J
        for laporan in baru:
            hasil = [C * c % n2 for C, c in zip(hasil, pecah(laporan["ct_counter"]), strict=True)]

        id_agregasi = db.execute(
            """
            INSERT INTO hasil_agregasi (periode, tanggal_diperbarui, jumlah_laporan, ct_agregasi)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (periode) DO UPDATE SET
                tanggal_diperbarui = excluded.tanggal_diperbarui,
                jumlah_laporan = excluded.jumlah_laporan,
                ct_agregasi = excluded.ct_agregasi
            RETURNING id_agregasi
            """,
            (periode, date.today().isoformat(), jumlah, gabung(hasil))).fetchone()[0]
        # Laporan yang sudah ditandai tidak akan terpilih lagi, jadi tidak
        # mungkin dihitung dua kali.
        db.executemany(
            "UPDATE laporan SET id_agregasi = ? WHERE id_laporan = ?",
            [(id_agregasi, laporan["id_laporan"]) for laporan in baru])

    return {
        "laporan_baru": len(baru),
        "jumlah_laporan": jumlah,
        "waktu_ms": round((perf_counter() - mulai) * 1000, 1),
    }
