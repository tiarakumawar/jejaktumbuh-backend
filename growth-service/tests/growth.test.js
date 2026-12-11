// Tes perhitungan status gizi (growth.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/growth.test.js
//
// Nilai pembanding diambil dari dokumen resmi WHO (bukan dari ingatan):
// 1. "Computation of centiles and z-scores for height-for-age, weight-for-age and BMI-for-age"
//    (computation.pdf, WHO Growth Reference 2007), contoh Child 1, 2, dan 3.
//    https://cdn.who.int/media/docs/default-source/child-growth/growth-reference-5-19-years/computation.pdf
// 2. Kolom SD (SD4neg ... SD4) di expanded tables WHO 2007 (file xlsx yang sama dengan sumber
//    who_lms_5_19.js). Ukuran yang tepat berada di garis SD k harus menghasilkan z = k.
//    Untuk IMT/U dan BB/U, garis SD4 dan SD4neg di tabel WHO dihitung dengan penyesuaian di luar
//    +/-3 SD, jadi sekaligus menguji penyesuaian itu.
// 3. Hasil server JejakTumbuh yang sedang berjalan (akun demo, 7 Desember 2026) untuk kelompok
//    balita, supaya perhitungan 0-60 bulan tidak berubah.
// WHO AnthroPlus tidak dipakai karena aplikasinya tidak tersedia di lingkungan pengujian ini.

const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../pb_hooks/growth.js");

const LAHIR = new Date("2010-01-01T00:00:00Z");
// Tanggal ukur saat anak tepat berusia `bulan` bulan penuh
function padaUsia(bulan) {
  return new Date(LAHIR.getTime() + (bulan * 30.4375 + 1) * 86400000);
}
// Berat (kg) yang menghasilkan IMT tertentu pada tinggi tertentu
const beratUntukImt = (imt, cm) => imt * (cm / 100) * (cm / 100);
const dekat = (aktual, harapan, tol = 0.01) =>
  assert.ok(Math.abs(aktual - harapan) <= tol, `nilai ${aktual}, seharusnya ${harapan} (+/- ${tol})`);

test("contoh computation.pdf WHO: Child 1, laki-laki 11 tahun, IMT 30 -> z 3,35", () => {
  const h = g.assess("L", LAHIR, padaUsia(132), beratUntukImt(30, 150), 150);
  assert.equal(h.imt, 30);
  dekat(h.z_imt_u, 3.35);
  assert.equal(h.status_imt_u, "obesitas");
});

test("contoh computation.pdf WHO: Child 2, laki-laki 16 tahun, IMT 14 -> z -3,80", () => {
  const h = g.assess("L", LAHIR, padaUsia(192), beratUntukImt(14, 170), 170);
  dekat(h.z_imt_u, -3.8);
  assert.equal(h.status_imt_u, "gizi buruk");
});

test("contoh computation.pdf WHO: Child 3, laki-laki 9 tahun, IMT 19 -> z 1,47", () => {
  const h = g.assess("L", LAHIR, padaUsia(108), beratUntukImt(19, 133), 133);
  dekat(h.z_imt_u, 1.47);
  assert.equal(h.status_imt_u, "gizi lebih");
});

test("garis SD di tabel WHO 2007 menghasilkan z yang sama", () => {
  // IMT/U laki-laki 96 bulan: SD4neg 11,486; SD2neg 13,302; SD4 25,895
  dekat(g.assess("L", LAHIR, padaUsia(96), beratUntukImt(13.302, 127), 127).z_imt_u, -2);
  dekat(g.assess("L", LAHIR, padaUsia(96), beratUntukImt(25.895, 127), 127).z_imt_u, 4);
  dekat(g.assess("L", LAHIR, padaUsia(96), beratUntukImt(11.486, 127), 127).z_imt_u, -4);
  // IMT/U perempuan 180 bulan: SD2 28,224
  dekat(g.assess("P", LAHIR, padaUsia(180), beratUntukImt(28.224, 160), 160).z_imt_u, 2);
  // TB/U laki-laki 96 bulan: SD2neg 115,969; perempuan 180 bulan: SD3neg 141,032
  dekat(g.assess("L", LAHIR, padaUsia(96), 20, 115.969).z_tb_u, -2);
  dekat(g.assess("P", LAHIR, padaUsia(180), 35, 141.032).z_tb_u, -3);
  // BB/U laki-laki 96 bulan: SD3 41,521; SD4 48,315; perempuan 61 bulan: SD2neg 13,961
  dekat(g.assess("L", LAHIR, padaUsia(96), 41.521, 140).z_bb_u, 3);
  dekat(g.assess("L", LAHIR, padaUsia(96), 48.315, 140).z_bb_u, 4);
  dekat(g.assess("P", LAHIR, padaUsia(61), 13.961, 108).z_bb_u, -2);
});

test("kategori IMT/U 5-18 tahun (Permenkes 2/2020), laki-laki 96 bulan, tinggi 127 cm", () => {
  // Batas WHO pada usia ini: SD3neg 12,394; SD2neg 13,302; SD1 17,437; SD2 19,675
  const kasus = [
    [12.0, "gizi buruk"],
    [12.8, "gizi kurang"],
    [15.7, "gizi baik"],
    [18.5, "gizi lebih"],
    [21.0, "obesitas"],
  ];
  for (const [imt, status] of kasus) {
    const h = g.assess("L", LAHIR, padaUsia(96), beratUntukImt(imt, 127), 127);
    assert.equal(h.status_imt_u, status, `IMT ${imt}`);
    assert.equal(h.perlu_periksa, status !== "gizi baik", `perlu_periksa untuk IMT ${imt}`);
  }
});

test("batas kategori IMT/U tepat di garis SD", () => {
  assert.equal(g.statusImt(-3), "gizi kurang");
  assert.equal(g.statusImt(-2), "gizi baik");
  assert.equal(g.statusImt(1), "gizi baik");
  assert.equal(g.statusImt(1.01), "gizi lebih");
  assert.equal(g.statusImt(2), "gizi lebih");
  assert.equal(g.statusImt(2.01), "obesitas");
});

test("kategori TB/U anak usia sekolah, laki-laki 96 bulan", () => {
  // SD3neg 110,321; SD2neg 115,969; SD3 144,209
  const st = (cm) => g.assess("L", LAHIR, padaUsia(96), 25, cm).status_tb_u;
  assert.equal(st(108), "sangat pendek");
  assert.equal(st(113), "pendek");
  assert.equal(st(127), "normal");
  assert.equal(st(146), "tinggi");
});

test("kategori BB/U (Permenkes 2/2020)", () => {
  assert.equal(g.statusBeratBadan(-3.5), "berat badan sangat kurang");
  assert.equal(g.statusBeratBadan(-2.5), "berat badan kurang");
  assert.equal(g.statusBeratBadan(0), "berat badan normal");
  assert.equal(g.statusBeratBadan(1.5), "risiko berat badan lebih");
});

test("balita: hasil sama dengan server yang sedang berjalan (akun demo)", () => {
  const lahir = new Date("2024-11-01T00:00:00Z");
  const a = g.assess("L", lahir, new Date("2026-11-01T00:00:00Z"), 9.2, 80.5);
  assert.equal(a.age_months, 23);
  assert.equal(a.z_bb_u, -2.3);
  assert.equal(a.z_tb_u, -2.15);
  assert.equal(a.status_bb_u, "berat badan kurang");
  assert.equal(a.status_tb_u, "pendek");
  assert.equal(a.perlu_periksa, true);
  const b = g.assess("L", lahir, new Date("2026-11-21T00:00:00Z"), 10.1, 84);
  assert.equal(b.age_months, 24);
  assert.equal(b.z_bb_u, -1.62);
  assert.equal(b.z_tb_u, -1.02);
  assert.equal(b.perlu_periksa, false);
});

test("balita dengan status tinggi (> +3 SD) ditandai perlu_periksa", () => {
  const h = g.assess("L", new Date("2024-11-01T00:00:00Z"), new Date("2026-11-01T00:00:00Z"), 12, 98);
  assert.equal(h.status_tb_u, "tinggi");
  assert.equal(h.perlu_periksa, true);
});

test("batas usia 60/61 bulan: balita lalu anak_remaja", () => {
  const a = g.assess("P", LAHIR, padaUsia(60), 18, 109);
  assert.equal(a.age_months, 60);
  assert.equal(a.kelompok_usia, "balita");
  assert.notEqual(a.status_bb_u, "");
  assert.equal(a.imt, 15.15); // 18 / 1,09^2, angka saja tanpa kategori
  assert.equal(a.z_imt_u, null);
  assert.equal(a.status_imt_u, "");

  const b = g.assess("P", LAHIR, padaUsia(61), 18, 109);
  assert.equal(b.age_months, 61);
  assert.equal(b.kelompok_usia, "anak_remaja");
  assert.equal(b.status_imt_u, "gizi baik");
  assert.notEqual(b.status_bb_u, "");
  assert.ok(typeof b.z_imt_u === "number");
});

test("BB/U hanya sampai 120 bulan", () => {
  assert.notEqual(g.assess("L", LAHIR, padaUsia(120), 31, 138).status_bb_u, "");
  const h = g.assess("L", LAHIR, padaUsia(121), 31, 138);
  assert.equal(h.status_bb_u, "");
  assert.equal(h.z_bb_u, null);
  assert.notEqual(h.status_imt_u, "");
});

test("batas usia 228/229 bulan", () => {
  const a = g.assess("L", LAHIR, padaUsia(228), 65, 176);
  assert.equal(a.supported, true);
  assert.equal(a.age_months, 228);
  assert.equal(a.status_imt_u, "gizi baik");
  assert.equal(g.validasiUsia(228), null);

  const b = g.assess("L", LAHIR, padaUsia(229), 65, 176);
  assert.equal(b.supported, false);
  assert.match(g.validasiUsia(229), /0 sampai 228 bulan/);
  assert.match(g.validasiUsia(-1), /0 sampai 228 bulan/);
});

test("validasi berat menyebut batasnya, tinggi tidak dibatasi", () => {
  assert.equal(g.validasiUkuran(1, 40), null);
  assert.equal(g.validasiUkuran(150, 200), null);
  assert.equal(g.validasiUkuran(20, 30), null);
  assert.equal(g.validasiUkuran(70, 215), null);
  assert.match(g.validasiUkuran(0.9, 100), /antara 1 dan 150 kg/);
  assert.match(g.validasiUkuran(150.1, 100), /antara 1 dan 150 kg/);
  assert.match(g.validasiUkuran(20, 0), /lebih dari 0 cm/);
  assert.match(g.validasiUkuran(20, -5), /lebih dari 0 cm/);
  assert.match(g.validasiUkuran(20, NaN), /lebih dari 0 cm/);
  assert.match(g.validasiUkuran(NaN, 100), /antara 1 dan 150 kg/);
});

test("berat dan tinggi berbentuk string tetap divalidasi dan dihitung sama seperti angka", () => {
  const lahir = new Date("2024-11-01T00:00:00Z");
  const ukur = new Date("2026-11-01T00:00:00Z");
  assert.equal(g.validasiUkuran("11.2", "86"), null);
  assert.deepEqual(g.assess("L", lahir, ukur, "11.2", "86"), g.assess("L", lahir, ukur, 11.2, 86));
  assert.equal(g.assess("L", lahir, ukur, "11.2", "86").imt, 15.14); // 11,2 / 0,86^2
  // String yang bukan angka, kosong, atau tak hingga tetap ditolak seperti sebelumnya
  assert.match(g.validasiUkuran("abc", "86"), /antara 1 dan 150 kg/);
  assert.match(g.validasiUkuran("11.2", "abc"), /lebih dari 0 cm/);
  assert.match(g.validasiUkuran("11.2", ""), /lebih dari 0 cm/);
  assert.match(g.validasiUkuran("11.2", Infinity), /lebih dari 0 cm/);
});

test("validasi tanggal lahir", () => {
  const now = new Date("2026-12-07T00:00:00Z");
  assert.equal(g.validasiTanggalLahir(new Date("2020-01-01T00:00:00Z"), now), null);
  assert.match(g.validasiTanggalLahir(new Date("2027-01-01T00:00:00Z"), now), /masa depan/);
  assert.match(g.validasiTanggalLahir(new Date("2006-01-01T00:00:00Z"), now), /0 sampai 228 bulan/);
  assert.match(g.validasiTanggalLahir(new Date("bukan tanggal"), now), /tidak valid/);
});

test("zscore tidak menghasilkan NaN saat L = 0", () => {
  const z = g.zscore(30, 0, 20, 0.1, true);
  assert.ok(Number.isFinite(z));
  assert.ok(z > 3);
});

// ---- Koreksi posisi ukur 0,7 cm (Permenkes RI No. 2 Tahun 2020, Lampiran BAB II, hal. 12) ----
test("koreksi posisi: di bawah 24 bulan berdiri +0,7 cm, 24 bulan ke atas berbaring -0,7 cm", () => {
  assert.equal(g.koreksiPosisi(23, "berdiri"), 0.7);
  assert.equal(g.koreksiPosisi(0, "berdiri"), 0.7);
  assert.equal(g.koreksiPosisi(23, "berbaring"), 0);
  assert.equal(g.koreksiPosisi(24, "berbaring"), -0.7);
  assert.equal(g.koreksiPosisi(120, "berbaring"), -0.7);
  assert.equal(g.koreksiPosisi(24, "berdiri"), 0);
  assert.equal(g.koreksiPosisi(30, ""), 0);
  assert.equal(g.koreksiPosisi(10, ""), 0);
});

test("batas 24 bulan: 23 bulan berdiri dikoreksi naik, 24 bulan berdiri tidak dikoreksi", () => {
  const h23 = g.assess("L", LAHIR, padaUsia(23), 12, 85, "berdiri");
  assert.equal(h23.age_months, 23);
  assert.equal(h23.koreksi_posisi_cm, 0.7);
  assert.equal(h23.tinggi_terkoreksi_cm, 85.7);
  const h24 = g.assess("L", LAHIR, padaUsia(24), 12, 85, "berdiri");
  assert.equal(h24.age_months, 24);
  assert.equal(h24.koreksi_posisi_cm, 0);
  assert.equal(h24.tinggi_terkoreksi_cm, 85);
});

test("z-score TB/U dan IMT memakai tinggi terkoreksi (kedua arah)", () => {
  // 23 bulan diukur berdiri 85 cm -> dinilai seperti panjang badan 85,7 cm
  const naik = g.assess("P", LAHIR, padaUsia(23), 11, 85, "berdiri");
  const acuanNaik = g.assess("P", LAHIR, padaUsia(23), 11, 85.7);
  assert.equal(naik.z_tb_u, acuanNaik.z_tb_u);
  assert.equal(naik.imt, acuanNaik.imt);
  assert.notEqual(naik.z_tb_u, g.assess("P", LAHIR, padaUsia(23), 11, 85).z_tb_u);
  // 36 bulan diukur berbaring 95 cm -> dinilai seperti tinggi badan 94,3 cm
  const turun = g.assess("L", LAHIR, padaUsia(36), 14, 95, "berbaring");
  const acuanTurun = g.assess("L", LAHIR, padaUsia(36), 14, 94.3);
  assert.equal(turun.koreksi_posisi_cm, -0.7);
  assert.equal(turun.tinggi_terkoreksi_cm, 94.3);
  assert.equal(turun.z_tb_u, acuanTurun.z_tb_u);
  assert.equal(turun.imt, acuanTurun.imt);
  // anak usia sekolah: IMT/U ikut memakai tinggi terkoreksi
  const remaja = g.assess("L", LAHIR, padaUsia(132), 35, 145, "berbaring");
  assert.equal(remaja.z_imt_u, g.assess("L", LAHIR, padaUsia(132), 35, 144.3).z_imt_u);
});

test("tanpa posisi atau posisi baku: tidak ada koreksi, hasil sama seperti sebelumnya", () => {
  const lama = g.assess("L", LAHIR, padaUsia(18), 10, 80);
  assert.equal(lama.koreksi_posisi_cm, 0);
  assert.equal(lama.tinggi_terkoreksi_cm, 80);
  assert.equal(g.assess("L", LAHIR, padaUsia(18), 10, 80, "berbaring").z_tb_u, lama.z_tb_u);
});

test("validasi posisi_ukur", () => {
  assert.equal(g.validasiPosisi(""), null);
  assert.equal(g.validasiPosisi("berdiri"), null);
  assert.equal(g.validasiPosisi("berbaring"), null);
  assert.match(g.validasiPosisi("duduk"), /berbaring atau berdiri/);
});
