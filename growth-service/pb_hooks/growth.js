// Perhitungan status gizi anak 0-60 bulan berdasarkan WHO Child Growth Standards
// dan kategori Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak.
// File ini tidak bergantung pada PocketBase, jadi bisa diuji dengan Node.js biasa.

const LMS = require(`${typeof __hooks !== "undefined" ? __hooks : __dirname}/who_lms.js`);

// Usia dalam bulan penuh (WHO memakai 1 bulan = 30,4375 hari)
function ageInMonths(birthDate, measuredAt) {
  const days = (measuredAt.getTime() - birthDate.getTime()) / 86400000;
  return Math.floor(days / 30.4375);
}

// z-score dengan metode LMS. Untuk berat badan, nilai di luar +/-3 SD
// disesuaikan seperti aturan WHO agar tidak berlebihan.
function zscore(x, l, m, s, adjust) {
  const z = l === 0 ? Math.log(x / m) / s : (Math.pow(x / m, l) - 1) / (l * s);
  if (!adjust || Math.abs(z) <= 3) return z;
  const sd = (k) => m * Math.pow(1 + l * s * k, 1 / l);
  if (z > 3) return 3 + (x - sd(3)) / (sd(3) - sd(2));
  return -3 + (x - sd(-3)) / (sd(-2) - sd(-3));
}

function statusBeratBadan(z) {
  if (z < -3) return "berat badan sangat kurang";
  if (z < -2) return "berat badan kurang";
  if (z <= 1) return "berat badan normal";
  return "risiko berat badan lebih";
}

function statusTinggiBadan(z) {
  if (z < -3) return "sangat pendek";
  if (z < -2) return "pendek";
  if (z <= 3) return "normal";
  return "tinggi";
}

// sex: "L" atau "P". Mengembalikan null kalau usia di luar 0-60 bulan.
function assess(sex, birthDate, measuredAt, weightKg, heightCm) {
  const age = ageInMonths(birthDate, measuredAt);
  if (age < 0 || age > 60) return { age_months: age, supported: false };
  const round = (n) => Math.round(n * 100) / 100 + 0;
  const [wl, wm, ws] = LMS["wfa_" + sex][age];
  const [hl, hm, hs] = LMS["hfa_" + sex][age];
  const zW = zscore(weightKg, wl, wm, ws, true);
  const zH = zscore(heightCm, hl, hm, hs, false);
  return {
    age_months: age,
    supported: true,
    z_bb_u: round(zW),
    z_tb_u: round(zH),
    status_bb_u: statusBeratBadan(zW),
    status_tb_u: statusTinggiBadan(zH),
    perlu_periksa: zW < -2 || zH < -2 || zW > 1,
  };
}

module.exports = { ageInMonths, zscore, assess };
