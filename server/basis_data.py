"""basis_data.py: koneksi dan pembuatan tabel SQLite.

Semua data laporan yang disimpan di sini sudah terenkripsi. Tidak ada kolom
nama, alamat IP, sesi, atau jam, supaya pelapor tidak dapat dilacak.
"""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

# Lokasi berkas dapat diganti lewat variabel WBS_DB, misalnya saat menguji.
BERKAS_DB = Path(os.environ.get("WBS_DB") or Path(__file__).parent.parent / "wbs.db")

TABEL = (
    """
    CREATE TABLE IF NOT EXISTS kunci_publik (
        id_kunci    INTEGER PRIMARY KEY,
        jenis       TEXT NOT NULL UNIQUE CHECK (jenis IN ('paillier', 'uia')),
        nilai_kunci TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS hasil_agregasi (
        id_agregasi        INTEGER PRIMARY KEY,
        periode            INTEGER NOT NULL UNIQUE,
        tanggal_diperbarui TEXT NOT NULL,
        jumlah_laporan     INTEGER NOT NULL,
        ct_agregasi        BLOB NOT NULL CHECK (length(ct_agregasi) = 4608)
    )
    """,
    # id_agregasi kosong (NULL) berarti laporan belum dijumlahkan.
    """
    CREATE TABLE IF NOT EXISTS laporan (
        id_laporan       TEXT PRIMARY KEY,
        tanggal_diterima TEXT NOT NULL,
        ct_counter       BLOB NOT NULL CHECK (length(ct_counter) = 4608),
        kunci_efemeral   BLOB NOT NULL,
        iv_uraian        BLOB NOT NULL,
        ct_uraian        BLOB NOT NULL,
        status           TEXT NOT NULL,
        id_agregasi      INTEGER REFERENCES hasil_agregasi (id_agregasi)
    )
    """,
)


@contextmanager
def transaksi():
    """Membuka basis data untuk satu transaksi.

    Jika semua perintah berhasil, perubahan disimpan bersama-sama (COMMIT).
    Jika ada satu yang gagal, semuanya dibatalkan (ROLLBACK).
    """
    db = sqlite3.connect(BERKAS_DB, isolation_level=None)
    try:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        # IMMEDIATE membuat penulis lain menunggu sampai transaksi ini selesai.
        db.execute("BEGIN IMMEDIATE")
        try:
            for perintah in TABEL:
                db.execute(perintah)
            yield db
        except BaseException:
            db.execute("ROLLBACK")
            raise
        db.execute("COMMIT")
    finally:
        db.close()


def kosongkan(semua=False):
    """Menghapus laporan dan rekap. Jika semua=True, kunci publik ikut dihapus."""
    with transaksi() as db:
        jumlah = db.execute("DELETE FROM laporan").rowcount
        db.execute("DELETE FROM hasil_agregasi")
        if semua:
            db.execute("DELETE FROM kunci_publik")
    # VACUUM menulis ulang berkas, supaya sisa data lama benar-benar hilang.
    db = sqlite3.connect(BERKAS_DB)
    try:
        db.execute("VACUUM")
    finally:
        db.close()
    return jumlah
