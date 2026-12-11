// Perhitungan status gizi anak usia 0-228 bulan (0-18 tahun).
// - 0-60 bulan (balita): WHO Child Growth Standards 2006, indeks BB/U dan TB/U.
// - 61-228 bulan (anak_remaja): WHO Growth Reference 2007, indeks IMT/U dan TB/U,
//   ditambah BB/U untuk usia sampai 120 bulan (10 tahun).
// Kategori mengikuti Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak
// (Lampiran, bagian B "Kategori dan Ambang Batas Status Gizi Anak").
// Catatan: Permenkes hanya menetapkan kategori IMT/U untuk usia di atas 5 tahun.
// Untuk TB/U (61-228 bulan) dan BB/U (61-120 bulan), z-score dihitung dari tabel WHO 2007
// dan statusnya memakai ambang batas yang sama dengan kategori Permenkes untuk 0-60 bulan
// (keputusan tim JejakTumbuh agar hasil tetap lengkap; bukan ketentuan Permenkes).
// IMT dihitung untuk semua usia, tetapi status IMT/U hanya untuk 61-228 bulan.
// File ini tidak bergantung pada PocketBase, jadi bisa diuji dengan Node.js biasa.

const DIR = typeof __hooks !== "undefined" ? __hooks : __dirname;
const LMS_0_5 = require(`${DIR}/who_lms.js`);
const LMS_5_19 = require(`${DIR}/who_lms_5_19.js`);

// Batas yang dipakai untuk validasi dan pemilihan tabel
const BATAS = {
  BERAT_MIN: 1,
  BERAT_MAKS: 150,
  USIA_MAKS: 228,         // bulan (19 tahun tepat; tabel WHO 2007 berakhir di 228 bulan)
  BALITA_MAKS: 60,        // bulan; 0-60 = balita, 61-228 = anak_remaja
  BB_U_MAKS: 120,         // bulan; BB/U hanya dihitung sampai usia 10 tahun
  BERDIRI_MIN: 24,        // bulan; mulai usia ini posisi baku berdiri (tinggi badan)
};

// ---- Koreksi posisi ukur (panjang badan berbaring / tinggi badan berdiri) ----
// Sumber: Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak, Lampiran, BAB II
// "Penilaian Status Gizi Anak", paragraf kedua (Berita Negara RI Tahun 2020 No. 7, hal. 12):
//   "Indeks Panjang Badan (PB) digunakan pada anak umur 0-24 bulan yang diukur dengan posisi
//   terlentang. Bila anak umur 0-24 bulan diukur dengan posisi berdiri, maka hasil pengukurannya
//   dikoreksi dengan menambahkan 0,7 cm. Sementara untuk indeks Tinggi Badan (TB) digunakan pada
//   anak umur di atas 24 bulan yang diukur dengan posisi berdiri. Bila anak umur di atas 24 bulan
//   diukur dengan posisi terlentang, maka hasil pengukurannya dikoreksi dengan mengurangkan 0,7 cm."
// Paragraf yang sama: umur dihitung dalam bulan penuh (sama dengan ageInMonths).
// Batas yang dipakai: di bawah 24 bulan = berbaring, 24 bulan ke atas = berdiri (keputusan tim).
// Alasannya, baris 24 bulan di tabel WHO yang dipakai (who_lms.js, hfa) adalah tinggi badan
// berdiri (median laki-laki 87,1161 cm), jadi anak 24 bulan dibandingkan dengan kurva berdiri.
// Teks Permenkes menyebut "0-24 bulan" untuk PB, sehingga tepat di 24 bulan keduanya berbeda.
const KOREKSI_POSISI_CM = 0.7;
const POSISI_UKUR = ["berbaring", "berdiri"];

// Koreksi (cm) yang ditambahkan ke hasil ukur. posisi kosong = dianggap posisi baku untuk usianya.
function koreksiPosisi(ageMonths, posisi) {
  if (posisi === "berdiri" && ageMonths < BATAS.BERDIRI_MIN) return KOREKSI_POSISI_CM;
  if (posisi === "berbaring" && ageMonths >= BATAS.BERDIRI_MIN) return -KOREKSI_POSISI_CM;
  return 0;
}

function validasiPosisi(posisi) {
  if (posisi === "" || posisi === undefined || posisi === null) return null;
  if (!POSISI_UKUR.includes(posisi)) return "Posisi ukur (posisi_ukur) harus berbaring atau berdiri.";
  return null;
}

// Usia dalam bulan penuh (WHO memakai 1 bulan = 30,4375 hari)
function ageInMonths(birthDate, measuredAt) {
  const days = (measuredAt.getTime() - birthDate.getTime()) / 86400000;
  return Math.floor(days / 30.4375);
}

// Nilai pada z-score k menurut kurva LMS
function nilaiSD(l, m, s, k) {
  return l === 0 ? m * Math.exp(s * k) : m * Math.pow(1 + l * s * k, 1 / l);
}

// z-score dengan metode LMS. Untuk indikator berbasis berat (BB/U dan IMT/U),
// nilai di luar +/-3 SD disesuaikan sesuai dokumen WHO "Computation of centiles
// and z-scores": jarak per SD di luar batas itu dibuat tetap (selisih 2 SD dan 3 SD).
function zscore(x, l, m, s, adjust) {
  const z = l === 0 ? Math.log(x / m) / s : (Math.pow(x / m, l) - 1) / (l * s);
  if (!adjust || Math.abs(z) <= 3) return z;
  if (z > 3) {
    const sd3 = nilaiSD(l, m, s, 3);
    return 3 + (x - sd3) / (sd3 - nilaiSD(l, m, s, 2));
  }
  const sd3neg = nilaiSD(l, m, s, -3);
  return -3 + (x - sd3neg) / (nilaiSD(l, m, s, -2) - sd3neg);
}

// ---- Kategori Permenkes 2/2020 ----

// BB/U (Permenkes mendefinisikannya untuk 0-60 bulan)
function statusBeratBadan(z) {
  if (z < -3) return "berat badan sangat kurang";
  if (z < -2) return "berat badan kurang";
  if (z <= 1) return "berat badan normal";
  return "risiko berat badan lebih";
}

// PB/U atau TB/U (Permenkes mendefinisikannya untuk 0-60 bulan)
function statusTinggiBadan(z) {
  if (z < -3) return "sangat pendek";
  if (z < -2) return "pendek";
  if (z <= 3) return "normal";
  return "tinggi";
}

// IMT/U anak usia 5-18 tahun
function statusImt(z) {
  if (z < -3) return "gizi buruk";
  if (z < -2) return "gizi kurang";
  if (z <= 1) return "gizi baik";
  if (z <= 2) return "gizi lebih";
  return "obesitas";
}

const STATUS_NORMAL = ["", "berat badan normal", "normal", "gizi baik"];

// IMT = berat (kg) / tinggi (m)^2
function hitungImt(weightKg, heightCm) {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

// ---- Validasi (mengembalikan pesan error, atau null kalau valid) ----

function validasiUkuran(beratMasuk, tinggiMasuk) {
  // Nilai bisa datang sebagai string (misalnya "86"). Number() mengubahnya dengan aturan yang sama
  // seperti operator perbandingan dan isFinite() global sebelumnya, jadi perilakunya tidak berubah.
  const weightKg = Number(beratMasuk);
  const heightCm = Number(tinggiMasuk);
  if (!(weightKg >= BATAS.BERAT_MIN && weightKg <= BATAS.BERAT_MAKS)) {
    return `Berat badan harus antara ${BATAS.BERAT_MIN} dan ${BATAS.BERAT_MAKS} kg.`;
  }
  // Tinggi badan tidak dibatasi (keputusan tim), cukup angka lebih dari 0 agar IMT bisa dihitung
  // NaN dan Infinity ditolak oleh Number.isFinite, nilai 0 atau negatif oleh heightCm <= 0
  if (!Number.isFinite(heightCm) || heightCm <= 0) {
    return "Tinggi badan harus berupa angka lebih dari 0 cm.";
  }
  return null;
}

function validasiUsia(ageMonths) {
  if (ageMonths < 0 || ageMonths > BATAS.USIA_MAKS) {
    return `Usia anak saat pengukuran harus 0 sampai ${BATAS.USIA_MAKS} bulan (di bawah 19 tahun), ` +
      `sedangkan usia anak pada tanggal pengukuran ini ${ageMonths} bulan.`;
  }
  return null;
}

// Tanggal lahir anak tidak boleh di masa depan dan usia anak hari ini maksimal 228 bulan
function validasiTanggalLahir(birthDate, now) {
  if (Number.isNaN(birthDate.getTime())) return "Tanggal lahir tidak valid.";
  if (birthDate.getTime() > now.getTime() + 86400000) {
    return "Tanggal lahir tidak boleh di masa depan.";
  }
  const age = ageInMonths(birthDate, now);
  if (age > BATAS.USIA_MAKS) {
    return `JejakTumbuh hanya untuk anak usia 0 sampai ${BATAS.USIA_MAKS} bulan (di bawah 19 tahun). ` +
      `Usia anak ini ${age} bulan.`;
  }
  return null;
}

// ---- Penilaian ----

// sex: "L" atau "P". Mengembalikan semua field hasil; field yang tidak berlaku
// untuk kelompok usia tersebut bernilai null (angka) atau "" (status).
// Kalau usia di luar 0-228 bulan, supported = false.
// posisi (opsional): "berbaring" atau "berdiri". z-score TB/U (PB/U) dan IMT memakai tinggi
// terkoreksi; tinggi asli tidak diubah (disimpan di height_cm oleh pemanggil).
function assess(sex, birthDate, measuredAt, beratMasuk, tinggiMasuk, posisi) {
  const weightKg = Number(beratMasuk);
  const age = ageInMonths(birthDate, measuredAt);
  if (age < 0 || age > BATAS.USIA_MAKS) return { age_months: age, supported: false };
  const round = (n) => Math.round(n * 100) / 100 + 0;
  const koreksi = koreksiPosisi(age, posisi || "");
  const heightCm = round(Number(tinggiMasuk) + koreksi);

  const hasil = {
    age_months: age,
    supported: true,
    kelompok_usia: age <= BATAS.BALITA_MAKS ? "balita" : "anak_remaja",
    z_bb_u: null, status_bb_u: "",
    z_tb_u: null, status_tb_u: "",
    imt: null, z_imt_u: null, status_imt_u: "",
    perlu_periksa: false,
    koreksi_posisi_cm: koreksi,
    tinggi_terkoreksi_cm: heightCm,
  };

  let wLms, hLms, bLms = null;
  if (hasil.kelompok_usia === "balita") {
    wLms = LMS_0_5["wfa_" + sex][age];
    hLms = LMS_0_5["hfa_" + sex][age];
  } else {
    const i = age - LMS_5_19.START_MONTH;
    wLms = age <= BATAS.BB_U_MAKS ? LMS_5_19["wfa_" + sex][i] : null;
    hLms = LMS_5_19["hfa_" + sex][i];
    bLms = LMS_5_19["bfa_" + sex][i];
  }

  if (wLms) {
    const z = zscore(weightKg, wLms[0], wLms[1], wLms[2], true);
    hasil.z_bb_u = round(z);
    hasil.status_bb_u = statusBeratBadan(z);
  }
  const zH = zscore(heightCm, hLms[0], hLms[1], hLms[2], false);
  hasil.z_tb_u = round(zH);
  hasil.status_tb_u = statusTinggiBadan(zH);
  const imt = hitungImt(weightKg, heightCm);
  hasil.imt = round(imt);
  if (bLms) {
    const z = zscore(imt, bLms[0], bLms[1], bLms[2], true);
    hasil.z_imt_u = round(z);
    hasil.status_imt_u = statusImt(z);
  }

  hasil.perlu_periksa = [hasil.status_bb_u, hasil.status_tb_u, hasil.status_imt_u]
    .some((st) => !STATUS_NORMAL.includes(st));
  return hasil;
}

module.exports = {
  BATAS,
  KOREKSI_POSISI_CM,
  POSISI_UKUR,
  koreksiPosisi,
  validasiPosisi,
  ageInMonths,
  zscore,
  hitungImt,
  statusBeratBadan,
  statusTinggiBadan,
  statusImt,
  validasiUkuran,
  validasiUsia,
  validasiTanggalLahir,
  assess,
};
