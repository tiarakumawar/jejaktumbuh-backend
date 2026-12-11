// Tes riwayat jajan dan ringkasannya (jajan.js, batas_anjuran.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/jajan.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const j = require("../pb_hooks/jajan.js");
const B = require("../pb_hooks/batas_anjuran.js");

const catatanSah = (ubah = {}) => ({
  name: "Wafer cokelat", tanggal: "2026-12-08", serving_unit: "g", serving_size: 30,
  portions: 1, gula_g: 10, natrium_mg: 50, lemak_g: 3, ...ubah,
});

// ---------- Validasi catatan ----------

test("catatan jajan: angka tidak negatif dan porsi lebih dari 0", () => {
  assert.equal(j.cekCatatanJajan(catatanSah(), "2026-12-10"), null);
  assert.equal(j.cekCatatanJajan(catatanSah({ gula_g: 0, natrium_mg: 0, lemak_g: 0 }), "2026-12-10"), null);
  assert.match(j.cekCatatanJajan(catatanSah({ portions: 0 }), "2026-12-10"), /porsi .* lebih dari 0/);
  assert.match(j.cekCatatanJajan(catatanSah({ portions: -1 }), "2026-12-10"), /porsi/);
  assert.match(j.cekCatatanJajan(catatanSah({ serving_size: 0 }), "2026-12-10"), /Takaran saji/);
  assert.match(j.cekCatatanJajan(catatanSah({ gula_g: -1 }), "2026-12-10"), /gula_g tidak boleh negatif/);
  assert.match(j.cekCatatanJajan(catatanSah({ natrium_mg: -5 }), "2026-12-10"), /natrium_mg/);
  assert.match(j.cekCatatanJajan(catatanSah({ lemak_g: NaN }), "2026-12-10"), /lemak_g/);
  assert.match(j.cekCatatanJajan(catatanSah({ serving_unit: "sdm" }), "2026-12-10"), /Satuan takaran/);
  assert.match(j.cekCatatanJajan(catatanSah({ name: "  " }), "2026-12-10"), /Nama jajanan/);
  assert.match(j.cekCatatanJajan(catatanSah({ tanggal: "2026-12-11" }), "2026-12-10"), /masa depan/);
  assert.match(j.cekCatatanJajan(catatanSah({ tanggal: "2026-02-30" }), "2026-12-10"), /format tanggal/);
});

// ---------- Rentang tanggal ----------

test("rentang bawaan: 7 hari terakhir sampai hari ini WIB", () => {
  // 2026-12-10 20:00 UTC = 2026-12-11 03:00 WIB
  const r = j.rentangTanggal("", "", new Date("2026-12-10T20:00:00Z"));
  assert.deepEqual(r, { from: "2026-12-05", to: "2026-12-11", jumlah_hari: 7 });
});

test("rentang: hanya from berarti 7 hari mulai from; from dan to dihitung inklusif", () => {
  assert.deepEqual(j.rentangTanggal("2026-12-01", "", new Date()), { from: "2026-12-01", to: "2026-12-07", jumlah_hari: 7 });
  assert.deepEqual(j.rentangTanggal("2026-12-01", "2026-12-01", new Date()), { from: "2026-12-01", to: "2026-12-01", jumlah_hari: 1 });
  assert.deepEqual(j.rentangTanggal("2026-11-25", "2026-12-04", new Date()), { from: "2026-11-25", to: "2026-12-04", jumlah_hari: 10 });
});

test("rentang tidak valid ditolak", () => {
  assert.match(j.rentangTanggal("2026-12-08", "2026-12-01", new Date()).error, /tidak boleh setelah/);
  assert.match(j.rentangTanggal("08-12-2026", "", new Date()).error, /YYYY-MM-DD/);
  assert.match(j.rentangTanggal("2025-01-01", "2026-12-01", new Date()).error, /maksimal 366/);
});

// ---------- Usia ke batas anjuran ----------

test("usia ke kelompok AKG 2019 dan batasnya", () => {
  const b = j.batasHarian(30, "L"); // 2,5 tahun
  assert.equal(b.kelompok_usia, "1-3 tahun");
  assert.equal(b.natrium.nilai, 800);
  assert.equal(b.lemak.nilai, 45);
  assert.equal(b.gula.nilai, 33.8); // 1350 kkal x 10% / 4
  assert.equal(b.natrium.jenis, "angka_kecukupan");
  assert.equal(b.gula.jenis, "batas_atas");
  assert.equal(b.gula.sumber.kode, "WHO2015");
  assert.equal(b.natrium.sumber.kode, "AKG2019");
});

test("batas kelompok usia di tepi bulan", () => {
  assert.equal(j.batasHarian(47, "P").kelompok_usia, "1-3 tahun");
  assert.equal(j.batasHarian(48, "P").kelompok_usia, "4-6 tahun");
  assert.equal(j.batasHarian(119, "P").kelompok_usia, "7-9 tahun");
  assert.equal(j.batasHarian(228, "P").kelompok_usia, "perempuan 19-29 tahun");
});

test("mulai 10 tahun batas dibedakan menurut jenis kelamin", () => {
  assert.equal(j.batasHarian(130, "L").natrium.nilai, 1300);
  assert.equal(j.batasHarian(130, "P").natrium.nilai, 1400);
  assert.equal(j.batasHarian(200, "L").lemak.nilai, 85);
  assert.equal(j.batasHarian(200, "P").lemak.nilai, 70);
  assert.equal(j.batasHarian(200, "L").gula.nilai, 66.3); // 2650 x 10% / 4 = 66,25
});

test("di bawah 2 tahun batas gula null; usia di luar tabel semua null", () => {
  const bayi = j.batasHarian(18, "L");
  assert.equal(bayi.gula.nilai, null);
  assert.equal(bayi.natrium.nilai, 800);
  const luar = j.batasHarian(400, "L");
  assert.equal(luar.kelompok_usia, null);
  assert.equal(luar.gula.nilai, null);
  assert.equal(luar.natrium.nilai, null);
  assert.equal(luar.lemak.nilai, null);
});

test("tabel AKG lengkap dan tidak tumpang tindih untuk 0-228 bulan", () => {
  for (let u = 0; u <= 228; u++) {
    for (const sex of ["L", "P"]) {
      const cocok = B.AKG_2019.filter((r) => u >= r.usia_min && u < r.usia_maks && (r.sex === null || r.sex === sex));
      assert.equal(cocok.length, 1, `usia ${u} bulan ${sex}`);
    }
  }
});

// ---------- Ringkasan ----------

const CONTOH = [
  { name: "Wafer", portions: 2, gula_g: 10, natrium_mg: 50, lemak_g: 3 },
  { name: "Keripik", portions: 1, gula_g: 1, natrium_mg: 300, lemak_g: 8 },
  { name: "wafer ", portions: 0.5, gula_g: 10, natrium_mg: 50, lemak_g: 3 },
];
const RENTANG7 = { from: "2026-12-04", to: "2026-12-10", jumlah_hari: 7 };

test("ringkasan: total dikali porsi, rata-rata per hari, penyumbang terbesar", () => {
  const r = j.ringkasJajan(CONTOH, RENTANG7, { usia_bulan: 50, sex: "L" });
  assert.equal(r.jumlah_jajanan, 3);
  assert.equal(r.jumlah_porsi, 3.5);
  assert.equal(r.zat.gula.total, 26); // 10x2 + 1x1 + 10x0,5
  assert.equal(r.zat.gula.rata_rata_harian, 3.7);
  assert.equal(r.zat.natrium.total, 425);
  assert.equal(r.zat.natrium.rata_rata_harian, 60.7);
  assert.equal(r.zat.lemak.total, 15.5);
  // nama sama (beda huruf besar/spasi) digabung
  assert.deepEqual(r.zat.gula.penyumbang_terbesar, { name: "Wafer", jumlah: 25, persen_dari_total: 96.2 });
  assert.equal(r.zat.natrium.penyumbang_terbesar.name, "Keripik");
  assert.equal(r.zat.lemak.penyumbang_terbesar.name, "Keripik");
});

test("ringkasan: dibandingkan dengan batas sesuai usia anak", () => {
  const r = j.ringkasJajan(CONTOH, RENTANG7, { usia_bulan: 50, sex: "L" }); // 4-6 tahun
  assert.equal(r.kelompok_usia, "4-6 tahun");
  assert.equal(r.zat.gula.batas_harian.nilai, 35);
  assert.equal(r.zat.gula.persen_batas, 10.6);
  assert.equal(r.zat.natrium.batas_harian.nilai, 900);
  assert.equal(r.zat.natrium.persen_batas, 6.7);
  assert.match(r.label, /bukan seluruh asupan anak/);
  assert.equal(r.sumber_data, "CekJajan (MandaBita)");
});

test("ringkasan: rentang lebih panjang menurunkan rata-rata harian", () => {
  const r1 = j.ringkasJajan(CONTOH, { from: "2026-12-10", to: "2026-12-10", jumlah_hari: 1 }, { usia_bulan: 50, sex: "L" });
  assert.equal(r1.zat.gula.rata_rata_harian, 26);
  assert.equal(r1.zat.gula.persen_batas, 74.3);
});

test("rekomendasi berbasis aturan", () => {
  const banyak = [{ name: "Minuman manis", portions: 2, gula_g: 20, natrium_mg: 0, lemak_g: 0 }];
  const r = j.ringkasJajan(banyak, { from: "2026-12-10", to: "2026-12-10", jumlah_hari: 1 }, { usia_bulan: 50, sex: "L" });
  assert.equal(r.zat.gula.persen_batas, 114.3);
  assert.ok(r.rekomendasi.some((s) => /melebihi batas gula harian WHO/.test(s) && /Minuman manis/.test(s)));

  const kosong = j.ringkasJajan([], RENTANG7, { usia_bulan: 50, sex: "L" });
  assert.deepEqual(kosong.rekomendasi, ["Belum ada jajanan yang dicatat pada rentang tanggal ini."]);
  assert.equal(kosong.zat.gula.penyumbang_terbesar, null);

  const baduta = j.ringkasJajan(CONTOH, RENTANG7, { usia_bulan: 18, sex: "P" });
  assert.equal(baduta.zat.gula.persen_batas, null);
  assert.ok(baduta.rekomendasi.some((s) => /Batas gula untuk usia anak ini tidak tersedia/.test(s)));
});
