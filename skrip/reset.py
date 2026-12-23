"""reset.py: mengosongkan basis data supaya demo dapat diulang.

    python skrip/reset.py           menghapus laporan dan rekap
    python skrip/reset.py --semua   ikut menghapus kunci publik
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
from server import basis_data

pengurai = argparse.ArgumentParser(description="Mengosongkan basis data demo.")
pengurai.add_argument("--semua", action="store_true", help="ikut menghapus kunci publik")
pilihan = pengurai.parse_args()

jumlah = basis_data.kosongkan(pilihan.semua)
print(f"{jumlah} laporan dan rekapnya dihapus.")
if pilihan.semua:
    print("Kunci publik juga dihapus. Buat atau kirim kunci lagi lewat halaman Kunci.")
