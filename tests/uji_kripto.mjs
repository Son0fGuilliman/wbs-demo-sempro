// Uji kripto.js tanpa server. Jalankan dari folder utama: npm run uji
// Uji 75 laporan memakai kunci 3072 bit, jadi memerlukan sekitar 1 menit.

import test from "node:test";
import assert from "node:assert/strict";
import {
  pangkatMod, keHex, dariHex, keB64, dariB64,
  buatKunciPaillier, buatKunciUIA, tutupBerkasKunci, bukaBerkasKunci,
  siapkanAcak, susunCounter, enkripsiCounter, dekripsiRekap, bacaSlot,
  enkripsiUraian, dekripsiUraian,
} from "../web/js/kripto.js";

const konfig = { kategori: Array(5).fill({}), U: 200, b: 16, k: 191, J: 6 };
const kunci = await buatKunciPaillier();
const kunciUIA = await buatKunciUIA();

// Meniru pekerjaan server: mengalikan ciphertext pada indeks yang sama.
function jumlahkan(daftarCt, n) {
  const n2 = n * n;
  return daftarCt[0].map((_, j) =>
    keHex(daftarCt.reduce((C, ct) => (C * dariHex(ct[j])) % n2, 1n), 1536));
}
const enkripsi = (a, u) =>
  enkripsiCounter(susunCounter(a, u, konfig), siapkanAcak(kunci.n, konfig.J), kunci.n);

test("contoh angka pada panduan bagian 3.4", () => {
  const kecil = { kategori: [{}, {}], U: 1, b: 3, k: 2, J: 1 };
  const n = 143n;
  const ct = [[0, 2n], [0, 3n], [1, 5n]].map(([a, r]) =>
    enkripsiCounter(susunCounter(a, 0, kecil), [pangkatMod(r, n, n * n)], n));
  assert.deepEqual(ct.map((c) => dariHex(c[0])), [5376n, 5703n, 7561n]);
  const C = jumlahkan(ct, n);
  assert.equal(dariHex(C[0]), 18717n);
  const M = dekripsiRekap(C, { p: 11n, q: 13n });
  assert.deepEqual(M, [10n]);
  assert.deepEqual(bacaSlot(M, kecil), [[2], [1]]);
});

test("kunci Paillier tepat 3072 bit", () => {
  assert.equal(kunci.n.toString(2).length, 3072);
  assert.equal(kunci.p * kunci.q, kunci.n);
});

test("letak slot sesuai panduan bagian 3.2", () => {
  const m = susunCounter(1, 6, konfig);
  assert.deepEqual(m.map((x) => x > 0n), [false, true, false, false, false, false]);
  assert.equal(m[1], 1n << BigInt(16 * 15));
});

test("setiap pilihan menempati tepat satu sel yang berbeda", () => {
  for (let a = 0; a < 5; a++) {
    for (let u = 0; u < 200; u++) {
      const X = bacaSlot(susunCounter(a, u, konfig), konfig);
      assert.equal(X[a][u], 1);
      assert.equal(X.flat().reduce((x, y) => x + y), 1);
    }
  }
});

test("rekap 75 laporan acak sama dengan hitungan biasa", () => {
  const harapan = Array.from({ length: 5 }, () => Array(200).fill(0));
  // Empat pilihan pertama sengaja berada di tepi bilangan dan tepi tabel.
  const pilihan = [[0, 0], [0, 190], [0, 191], [4, 199]];
  while (pilihan.length < 75) {
    pilihan.push([Math.floor(Math.random() * 5), Math.floor(Math.random() * 200)]);
  }
  const semua = pilihan.map(([a, u]) => { harapan[a][u]++; return enkripsi(a, u); });
  assert.ok(semua.flat().every((c) => /^[0-9a-f]{1536}$/.test(c)));
  const X = bacaSlot(dekripsiRekap(jumlahkan(semua, kunci.n), kunci), konfig);
  assert.deepEqual(X, harapan);
});

test("dekripsi CRT sama dengan rumus dasar Paillier", () => {
  const { n, p, q } = kunci;
  const n2 = n * n;
  // Rumus dasar dengan lambda = (p-1)(q-1), sehingga mu = lambda^-1 mod n.
  // Dicek tanpa menghitung mu: L(C^lambda mod n^2) = M * lambda mod n.
  const lambda = (p - 1n) * (q - 1n);
  // 0 dan n-1 adalah tepi rentang. p dan q membuat salah satu bagian CRT nol.
  const pesan = [0n, 1n, p, q, n - 1n, n / 3n];
  const ct = enkripsiCounter(pesan, siapkanAcak(n, pesan.length), n);
  const M = dekripsiRekap(ct, kunci);
  assert.deepEqual(M, pesan);
  const x = pangkatMod(dariHex(ct[5]), lambda, n2);
  assert.equal((x - 1n) / n, (M[5] * lambda) % n);
});

test("dua laporan yang sama menghasilkan ciphertext berbeda", () => {
  assert.notDeepEqual(enkripsi(1, 6), enkripsi(1, 6));
});

test("nilai acak tidak dapat dipakai dua kali", () => {
  const acak = siapkanAcak(kunci.n, konfig.J);
  const m = susunCounter(0, 0, konfig);
  enkripsiCounter(m, acak, kunci.n);
  assert.equal(acak.length, 0);
  assert.throws(() => enkripsiCounter(m, acak, kunci.n), /sudah dipakai/);
});

test("indeks di luar rentang ditolak", () => {
  for (const [a, u] of [[5, 0], [-1, 0], [0, 200], [0, -1], [1.5, 0], ["1", 0]]) {
    assert.throws(() => susunCounter(a, u, konfig), /di luar rentang/);
  }
});

test("kunci rekap milik orang lain ditolak", async () => {
  const lain = await buatKunciPaillier();
  assert.throws(() => bacaSlot(dekripsiRekap(enkripsi(1, 6), lain), konfig), /tidak cocok/);
});

test("uraian dapat dibuka oleh pemegang kunci", async () => {
  const isi = { kategori: 1, unit: 6, uraian: "Contoh uraian: é, 😀, \"kutip\"\nbaris dua" };
  assert.deepEqual(await dekripsiUraian(await enkripsiUraian(isi, kunciUIA.publikB64), kunciUIA), isi);
});

test("uraian yang diubah satu byte atau dibuka kunci lain ditolak", async () => {
  const lap = await enkripsiUraian({ uraian: "uji" }, kunciUIA.publikB64);
  const rusak = dariB64(lap.ct_uraian);
  rusak[0] ^= 1;
  await assert.rejects(dekripsiUraian({ ...lap, ct_uraian: keB64(rusak) }, kunciUIA), /gagal dibuka/);
  await assert.rejects(dekripsiUraian(lap, await buatKunciUIA()), /gagal dibuka/);
});

test("berkas kunci dapat ditutup dan dibuka kembali", async () => {
  const rekap = JSON.parse(JSON.stringify(await tutupBerkasKunci(kunci, "kata sandi uji", "paillier")));
  const laporan = JSON.parse(JSON.stringify(await tutupBerkasKunci(kunciUIA, "kata sandi uji", "uia")));
  assert.deepEqual(await bukaBerkasKunci(rekap, "kata sandi uji"), kunci);
  assert.deepEqual(await bukaBerkasKunci(laporan, "kata sandi uji"), { privat: kunciUIA.privat });
  assert.ok(!JSON.stringify(rekap).includes(kunci.p.toString(16)));
});

test("passphrase salah, berkas asing, dan kunci tertukar ditolak", async () => {
  const berkas = await tutupBerkasKunci(kunciUIA, "benar", "uia");
  await assert.rejects(bukaBerkasKunci(berkas, "salah"), /Passphrase salah/);
  await assert.rejects(bukaBerkasKunci({ halo: 1 }, "benar"), /bukan berkas kunci/);
  await assert.rejects(tutupBerkasKunci(kunciUIA, "", "uia"), /tidak boleh kosong/);
  assert.throws(() => dekripsiRekap([], kunciUIA), /bukan kunci rekap/);
  await assert.rejects(dekripsiUraian({}, kunci), /bukan kunci laporan/);
});
