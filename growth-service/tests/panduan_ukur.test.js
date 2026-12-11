// Tes panduan ukur mandiri (panduan_ukur.js): setiap bagian wajib punya sumber resmi.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/panduan_ukur.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const p = require("../pb_hooks/panduan_ukur.js");

test("setiap bagian dan catatan panduan mencantumkan sumber (nama, bagian, url)", () => {
  for (const b of [...p.PANDUAN.bagian, ...p.PANDUAN.catatan_umum]) {
    assert.ok(Array.isArray(b.sumber) && b.sumber.length > 0, b.id || b.isi);
    for (const s of b.sumber) {
      assert.ok(s.nama && s.bagian && /^https:\/\//.test(s.url), JSON.stringify(s));
    }
  }
});

test("aturan posisi: di bawah 24 bulan berbaring, di atas 24 bulan berdiri, koreksi 0,7 cm (Permenkes 2/2020)", () => {
  const posisi = p.PANDUAN.bagian.find((b) => b.id === "posisi_ukur");
  const teks = posisi.langkah.join(" ");
  assert.match(teks, /0-24 bulan: ukur panjang badan dengan anak berbaring telentang/);
  assert.match(teks, /menambahkan 0,7 cm/);
  assert.match(teks, /mengurangkan 0,7 cm/);
  assert.ok(posisi.sumber.some((s) => /No\. 2 Tahun 2020/.test(s.nama)));
});

test("panduan per usia: bayi 18 bulan diukur berbaring, anak 36 bulan diukur berdiri", () => {
  const bayi = p.panduanUntukUsia(18).bagian.map((b) => b.id);
  assert.ok(bayi.includes("ukur_panjang_badan") && bayi.includes("timbang_bawah_2_tahun"));
  assert.ok(!bayi.includes("ukur_tinggi_badan"));
  const anak = p.panduanUntukUsia(36).bagian.map((b) => b.id);
  assert.ok(anak.includes("ukur_tinggi_badan") && anak.includes("timbang_2_tahun_ke_atas"));
  assert.ok(!anak.includes("ukur_panjang_badan"));
});

test("usia tanpa sumber langkah teknis (5-18 tahun) tercatat sebagai todo, bukan dikarang", () => {
  const remaja = p.panduanUntukUsia(120).bagian.map((b) => b.id);
  assert.deepEqual(remaja, ["posisi_ukur"]);
  assert.ok(p.PANDUAN.todo.some((t) => /5-18 tahun/.test(t)));
});
