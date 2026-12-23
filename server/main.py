"""main.py: alamat API dan penyajian halaman web.

Menjalankan server dari folder utama repositori:
    uvicorn server.main:app --port 8000 --no-access-log

Server hanya menerima, menyimpan, dan mengalikan data terenkripsi. Tidak ada
kode untuk membuka laporan di sini, karena kunci privatnya memang tidak ada.
"""

import base64
import binascii
import json
import logging
import mimetypes
import sqlite3
import uuid
from datetime import date
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from server import agregasi, basis_data

FOLDER = Path(__file__).parent
KONFIG = json.loads((FOLDER / "konfigurasi.json").read_text(encoding="utf-8"))

# Pengaman: catatan akses uvicorn memuat alamat IP. Catatan itu dimatikan juga
# di sini, untuk berjaga-jaga jika --no-access-log lupa ditulis.
logging.getLogger("uvicorn.access").disabled = True

# Di sebagian laptop Windows, .js dikenali sebagai teks biasa sehingga ditolak
# browser. Baris ini memastikan jenisnya selalu benar.
mimetypes.add_type("text/javascript", ".js")

app = FastAPI(title="Demo SemPro WBS")


@app.exception_handler(RequestValidationError)
def format_salah(_, galat):
    """Balasan 422 tanpa mengulang isi kiriman."""
    rincian = [{"letak": list(g["loc"]), "pesan": g["msg"]} for g in galat.errors()]
    return JSONResponse({"detail": rincian}, status_code=422)


# ---------------------------------------------------------------------------
# Bentuk kiriman yang diterima (bagian 5.3 dan 5.4 pada panduan)
# ---------------------------------------------------------------------------

def dari_b64(teks):
    try:
        return base64.b64decode(teks, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("bukan base64 yang benar") from None


def ke_b64(data):
    return base64.b64encode(data).decode()


def periksa_n(teks):
    n = int(teks, 16)
    if n.bit_length() != 3072 or n % 2 == 0:
        raise ValueError("kunci Paillier harus bilangan ganjil 3072 bit")
    return teks


def periksa_titik(teks):
    data = dari_b64(teks)
    if len(data) != 65 or data[0] != 4:
        raise ValueError("kunci ECDH harus 65 byte")
    return teks


def periksa_iv(teks):
    if len(dari_b64(teks)) != 12:
        raise ValueError("IV harus 12 byte")
    return teks


def periksa_ct(teks):
    # AES-GCM selalu menambahkan 16 byte tanda keaslian di akhir data.
    if len(dari_b64(teks)) <= 16:
        raise ValueError("ciphertext uraian terlalu pendek")
    return teks


TitikECDH = Annotated[str, AfterValidator(periksa_titik)]
CtPaillier = Annotated[str, Field(pattern=r"^[0-9a-f]{1536}$")]


class Kiriman(BaseModel):
    # Field di luar kontrak ditolak. Jika halaman keliru mengirim kategori atau
    # uraian yang belum dienkripsi, kiriman itu tidak akan diterima.
    model_config = ConfigDict(extra="forbid")


class KunciPublik(Kiriman):
    paillier_n: Annotated[str, Field(pattern=r"^[0-9a-f]{768}$"), AfterValidator(periksa_n)]
    uia_pub: TitikECDH


class Laporan(Kiriman):
    ct_counter: Annotated[list[CtPaillier], Field(min_length=KONFIG["J"], max_length=KONFIG["J"])]
    kunci_efemeral: TitikECDH
    iv_uraian: Annotated[str, AfterValidator(periksa_iv)]
    ct_uraian: Annotated[str, AfterValidator(periksa_ct)]


# ---------------------------------------------------------------------------
# Konfigurasi dan kunci publik
# ---------------------------------------------------------------------------

@app.get("/api/konfigurasi")
def baca_konfigurasi():
    return KONFIG


def ambil_kunci(db):
    return {b["jenis"]: b["nilai_kunci"] for b in db.execute("SELECT * FROM kunci_publik")}


@app.get("/api/kunci-publik")
def baca_kunci_publik():
    with basis_data.transaksi() as db:
        kunci = ambil_kunci(db)
    if not kunci:
        raise HTTPException(404, "Kunci publik belum ada.")
    return {"paillier_n": kunci["paillier"], "uia_pub": kunci["uia"]}


@app.put("/api/kunci-publik", status_code=201)
def simpan_kunci_publik(kiriman: KunciPublik):
    try:
        with basis_data.transaksi() as db:
            db.executemany(
                "INSERT INTO kunci_publik (jenis, nilai_kunci) VALUES (?, ?)",
                [("paillier", kiriman.paillier_n), ("uia", kiriman.uia_pub)])
    except sqlite3.IntegrityError:
        # Kunci tidak boleh ditimpa, karena laporan lama tidak akan bisa dibuka.
        raise HTTPException(409, "Kunci publik sudah ada.") from None
    return {"pesan": "Kunci publik tersimpan."}


# ---------------------------------------------------------------------------
# Laporan
# ---------------------------------------------------------------------------

@app.post("/api/laporan", status_code=201)
def terima_laporan(kiriman: Laporan):
    with basis_data.transaksi() as db:
        kunci = ambil_kunci(db)
        if not kunci:
            raise HTTPException(409, "Kunci publik belum ada, laporan belum dapat diterima.")
        n2 = int(kunci["paillier"], 16) ** 2
        if not all(0 < int(c, 16) < n2 for c in kiriman.ct_counter):
            raise HTTPException(422, "Nilai ciphertext harus di antara 0 dan n^2.")

        id_laporan = str(uuid.uuid4())
        db.execute(
            """
            INSERT INTO laporan (id_laporan, tanggal_diterima, ct_counter,
                                 kunci_efemeral, iv_uraian, ct_uraian, status)
            VALUES (?, ?, ?, ?, ?, ?, 'diterima')
            """,
            # Tanggal saja, tanpa jam, supaya waktu kirim tidak dapat dicocokkan
            # dengan kegiatan seseorang.
            (id_laporan, date.today().isoformat(), bytes.fromhex("".join(kiriman.ct_counter)),
             dari_b64(kiriman.kunci_efemeral), dari_b64(kiriman.iv_uraian),
             dari_b64(kiriman.ct_uraian)))
    return {"id_laporan": id_laporan}


@app.get("/api/laporan")
def daftar_laporan():
    with basis_data.transaksi() as db:
        return [dict(b) for b in db.execute(
            "SELECT id_laporan, tanggal_diterima, status FROM laporan ORDER BY rowid")]


@app.get("/api/laporan/{id_laporan}")
def baca_laporan(id_laporan: str):
    with basis_data.transaksi() as db:
        baris = db.execute(
            "SELECT kunci_efemeral, iv_uraian, ct_uraian FROM laporan WHERE id_laporan = ?",
            (id_laporan,)).fetchone()
    if baris is None:
        raise HTTPException(404, "Laporan tidak ditemukan.")
    return {kolom: ke_b64(baris[kolom]) for kolom in baris.keys()}


# ---------------------------------------------------------------------------
# Agregasi
# ---------------------------------------------------------------------------

@app.post("/api/agregasi")
def jalankan_agregasi():
    with basis_data.transaksi() as db:
        return agregasi.jalankan(db, KONFIG["periode"], KONFIG["J"])


@app.get("/api/agregasi")
def baca_agregasi():
    with basis_data.transaksi() as db:
        baris = db.execute(
            "SELECT * FROM hasil_agregasi WHERE periode = ?", (KONFIG["periode"],)).fetchone()
    if baris is None:
        raise HTTPException(404, "Agregasi belum pernah dijalankan.")
    heks = baris["ct_agregasi"].hex()
    return {
        "periode": baris["periode"],
        "jumlah_laporan": baris["jumlah_laporan"],
        "ct_agregasi": [heks[i:i + 1536] for i in range(0, len(heks), 1536)],
    }


# ---------------------------------------------------------------------------
# Isi server: menunjukkan kepada penguji apa yang dilihat administrator
# ---------------------------------------------------------------------------

@app.get("/api/isi-server")
def isi_server():
    with basis_data.transaksi() as db:
        laporan = [dict(b) for b in db.execute("SELECT * FROM laporan ORDER BY rowid")]
        hasil = [dict(b) for b in db.execute("SELECT * FROM hasil_agregasi")]
    for baris in laporan:
        baris["ct_counter"] = baris["ct_counter"].hex()[:64]
        baris["kunci_efemeral"] = ke_b64(baris["kunci_efemeral"])
        baris["iv_uraian"] = ke_b64(baris["iv_uraian"])
        baris["ct_uraian"] = ke_b64(baris["ct_uraian"])[:64]
    for baris in hasil:
        baris["ct_agregasi"] = baris["ct_agregasi"].hex()[:64]
    return {"laporan": laporan, "hasil_agregasi": hasil}


# Halaman web dipasang paling akhir, supaya tidak menutupi alamat /api.
app.mount("/", StaticFiles(directory=FOLDER.parent / "web", html=True))
