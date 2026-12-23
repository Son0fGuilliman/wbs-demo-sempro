"""Uji API server. Jalankan dari folder utama: python -m pytest

Server tidak pernah membuka laporan, jadi cukup diuji dengan bilangan acak yang
lebih kecil dari n^2, tanpa enkripsi sungguhan. Setiap uji memakai basis data
sementara, sehingga data demo tidak tersentuh.
"""

import base64
import secrets
import sqlite3
from datetime import date

import pytest
from fastapi.testclient import TestClient

from server import agregasi, basis_data
from server.main import app

N = secrets.randbits(3072) | (1 << 3071) | 1
N2 = N * N


def b64(data):
    return base64.b64encode(data).decode()


KUNCI = {"paillier_n": f"{N:0768x}", "uia_pub": b64(b"\x04" + secrets.token_bytes(64))}


def buat_laporan(**ganti):
    return {
        "ct_counter": [f"{secrets.randbelow(N2 - 1) + 1:01536x}" for _ in range(6)],
        "kunci_efemeral": b64(b"\x04" + secrets.token_bytes(64)),
        "iv_uraian": b64(secrets.token_bytes(12)),
        "ct_uraian": b64(secrets.token_bytes(80)),
    } | ganti


def kalikan(daftar):
    """Menghitung ulang agregasi dengan cara biasa, tanpa memakai agregasi.py."""
    hasil = [1] * 6
    for laporan in daftar:
        hasil = [C * int(c, 16) % N2 for C, c in zip(hasil, laporan["ct_counter"])]
    return [f"{C:01536x}" for C in hasil]


@pytest.fixture
def kosong(tmp_path, monkeypatch):
    """Server tanpa kunci dan tanpa laporan."""
    monkeypatch.setattr(basis_data, "BERKAS_DB", tmp_path / "uji.db")
    return TestClient(app)


@pytest.fixture
def api(kosong):
    """Server yang sudah punya kunci publik."""
    assert kosong.put("/api/kunci-publik", json=KUNCI).status_code == 201
    return kosong


def kirim(api, banyak):
    daftar = [buat_laporan() for _ in range(banyak)]
    for laporan in daftar:
        assert api.post("/api/laporan", json=laporan).status_code == 201
    return daftar


# --- Konfigurasi dan kunci publik ---

def test_konfigurasi(kosong):
    k = kosong.get("/api/konfigurasi").json()
    assert set(k) == {"kategori", "unit", "U", "b", "k", "J", "k_min", "periode"}
    assert (k["U"], k["b"], k["k"], k["J"], k["k_min"], k["periode"]) == (200, 16, 191, 6, 3, 202701)
    assert [x["indeks"] for x in k["kategori"]] == list(range(5))
    assert [x["indeks"] for x in k["unit"]] == list(range(200))
    assert k["kategori"][1]["nama"] == "Kategori B"
    assert k["unit"][6]["nama"] == "Unit 007"


def test_kunci_publik(kosong):
    balasan = kosong.get("/api/kunci-publik")
    assert balasan.status_code == 404
    assert "json" in balasan.headers["content-type"]      # diperlukan kunci.js
    assert kosong.put("/api/kunci-publik", json=KUNCI).status_code == 201
    assert kosong.get("/api/kunci-publik").json() == KUNCI


def test_kunci_publik_tidak_dapat_ditimpa(api):
    lain = KUNCI | {"uia_pub": b64(b"\x04" + bytes(64))}
    assert api.put("/api/kunci-publik", json=lain).status_code == 409
    assert api.get("/api/kunci-publik").json() == KUNCI


@pytest.mark.parametrize("ganti", [
    {"paillier_n": "f" * 767},
    {"paillier_n": "F" * 768},
    {"paillier_n": "0" + "f" * 767},                       # kurang dari 3072 bit
    {"paillier_n": "f" * 767 + "e"},                       # genap
    {"uia_pub": b64(bytes(64))},
    {"uia_pub": "bukan base64!"},
    {"privat": "rahasia"},                                 # kunci privat tidak boleh diterima
])
def test_kunci_publik_salah_ditolak(kosong, ganti):
    assert kosong.put("/api/kunci-publik", json=KUNCI | ganti).status_code == 422
    assert kosong.get("/api/kunci-publik").status_code == 404


# --- Laporan ---

def test_laporan_tersimpan_utuh(api):
    laporan = buat_laporan()
    balasan = api.post("/api/laporan", json=laporan)
    assert balasan.status_code == 201
    id_laporan = balasan.json()["id_laporan"]
    assert api.get("/api/laporan").json() == [
        {"id_laporan": id_laporan, "tanggal_diterima": date.today().isoformat(),
         "status": "diterima"}]
    del laporan["ct_counter"]                              # counter satu laporan tidak dibagikan
    assert api.get(f"/api/laporan/{id_laporan}").json() == laporan


def test_laporan_tidak_dikenal(api):
    assert api.get("/api/laporan/tidak-ada").status_code == 404


def test_laporan_sebelum_ada_kunci_ditolak(kosong):
    assert kosong.post("/api/laporan", json=buat_laporan()).status_code == 409


CT = f"{12345:01536x}"


@pytest.mark.parametrize("ganti", [
    {"ct_counter": [CT] * 5},
    {"ct_counter": [CT] * 7},
    {"ct_counter": [CT] * 5 + [CT[1:]]},
    {"ct_counter": [CT] * 5 + [CT + "0"]},
    {"ct_counter": [CT] * 5 + [CT + "\n"]},
    {"ct_counter": [CT] * 5 + ["A" * 1536]},
    {"ct_counter": [CT] * 5 + ["g" * 1536]},
    {"ct_counter": [CT] * 5 + ["0" * 1536]},               # nilai 0
    {"ct_counter": [CT] * 5 + [f"{N2:01536x}"]},           # nilai n^2
    {"kunci_efemeral": b64(bytes(65))},
    {"iv_uraian": b64(bytes(11))},
    {"ct_uraian": b64(bytes(16))},
    {"ct_uraian": "%%%"},
    {"kategori": 1},                                       # data polos tidak boleh diterima
])
def test_laporan_salah_ditolak(api, ganti):
    assert api.post("/api/laporan", json=buat_laporan(**ganti)).status_code == 422
    assert api.get("/api/laporan").json() == []


def test_laporan_tanpa_field_ditolak(api):
    for nama in buat_laporan():
        laporan = buat_laporan()
        del laporan[nama]
        assert api.post("/api/laporan", json=laporan).status_code == 422


def test_batas_atas_ciphertext_diterima(api):
    laporan = buat_laporan(ct_counter=[f"{N2 - 1:01536x}"] * 6)
    assert api.post("/api/laporan", json=laporan).status_code == 201


# --- Agregasi ---

def test_agregasi_sebelum_ada_laporan(api):
    assert api.get("/api/agregasi").status_code == 404
    balasan = api.post("/api/agregasi").json()
    assert (balasan["laporan_baru"], balasan["jumlah_laporan"]) == (0, 0)
    assert api.get("/api/agregasi").status_code == 404


def test_agregasi_sama_dengan_hitung_ulang(api):
    daftar = kirim(api, 5)
    balasan = api.post("/api/agregasi").json()
    assert (balasan["laporan_baru"], balasan["jumlah_laporan"]) == (5, 5)
    assert balasan["waktu_ms"] >= 0
    assert api.get("/api/agregasi").json() == {
        "periode": 202701, "jumlah_laporan": 5, "ct_agregasi": kalikan(daftar)}

    # Agregasi kedua tanpa laporan baru tidak mengubah hasil.
    sebelum = api.get("/api/agregasi").json()
    balasan = api.post("/api/agregasi").json()
    assert (balasan["laporan_baru"], balasan["jumlah_laporan"]) == (0, 5)
    assert api.get("/api/agregasi").json() == sebelum

    # Laporan susulan hanya menambahkan dirinya sendiri.
    daftar += kirim(api, 2)
    balasan = api.post("/api/agregasi").json()
    assert (balasan["laporan_baru"], balasan["jumlah_laporan"]) == (2, 7)
    assert api.get("/api/agregasi").json()["ct_agregasi"] == kalikan(daftar)


def test_agregasi_gagal_di_tengah_dibatalkan_seluruhnya(api, monkeypatch):
    daftar = kirim(api, 3)
    # Pemicu ini menggagalkan penandaan laporan, setelah hasil sempat ditulis.
    with sqlite3.connect(basis_data.BERKAS_DB) as db:
        db.execute("CREATE TRIGGER rusak BEFORE UPDATE ON laporan "
                   "BEGIN SELECT RAISE(ABORT, 'sengaja gagal'); END")
    db.close()
    with pytest.raises(sqlite3.IntegrityError):
        api.post("/api/agregasi")
    assert api.get("/api/agregasi").status_code == 404

    with sqlite3.connect(basis_data.BERKAS_DB) as db:
        db.execute("DROP TRIGGER rusak")
    db.close()
    assert api.post("/api/agregasi").json()["laporan_baru"] == 3
    assert api.get("/api/agregasi").json()["ct_agregasi"] == kalikan(daftar)


def test_pecah_dan_gabung_saling_membalik():
    data = secrets.token_bytes(4608)
    assert agregasi.gabung(agregasi.pecah(data)) == data


# --- Kerahasiaan ---

def test_isi_server(api):
    laporan = kirim(api, 1)[0]
    api.post("/api/agregasi")
    isi = api.get("/api/isi-server").json()
    baris, hasil = isi["laporan"][0], isi["hasil_agregasi"][0]
    assert set(baris) == {"id_laporan", "tanggal_diterima", "ct_counter", "kunci_efemeral",
                          "iv_uraian", "ct_uraian", "status", "id_agregasi"}
    assert baris["ct_counter"] == laporan["ct_counter"][0][:64]
    assert baris["ct_uraian"] == laporan["ct_uraian"][:64]
    assert baris["id_agregasi"] == hasil["id_agregasi"]
    assert set(hasil) == {"id_agregasi", "periode", "tanggal_diperbarui", "jumlah_laporan",
                          "ct_agregasi"}
    assert len(hasil["ct_agregasi"]) == 64


def test_ip_tidak_disimpan(api):
    pelapor = TestClient(app, client=("203.0.113.77", 50000))
    assert pelapor.post("/api/laporan", json=buat_laporan()).status_code == 201
    isi = basis_data.BERKAS_DB.read_bytes()
    assert b"203.0.113.77" not in isi
    assert bytes([203, 0, 113, 77]) not in isi


# --- Reset dan halaman web ---

def test_reset(api):
    kirim(api, 2)
    api.post("/api/agregasi")
    assert basis_data.kosongkan() == 2
    assert api.get("/api/laporan").json() == []
    assert api.get("/api/agregasi").status_code == 404
    assert api.get("/api/kunci-publik").status_code == 200
    basis_data.kosongkan(semua=True)
    assert api.get("/api/kunci-publik").status_code == 404


def test_halaman_web(kosong):
    assert kosong.get("/kunci.html").status_code == 200
    balasan = kosong.get("/js/kripto.js")
    assert balasan.headers["content-type"].startswith("text/javascript")
