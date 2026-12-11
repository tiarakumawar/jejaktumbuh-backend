// Batas anjuran harian gula, natrium, dan lemak untuk ringkasan riwayat jajan.
// SEMUA angka di file ini disalin dari sumber resmi di bawah. Jangan menambah atau mengubah angka
// tanpa sumber. Kalau tidak ada sumber yang jelas untuk suatu usia atau zat, nilainya null dan
// ringkasan tidak membandingkan zat itu.
//
// Sumber:
// [AKG2019] Peraturan Menteri Kesehatan RI Nomor 28 Tahun 2019 tentang Angka Kecukupan Gizi
//           yang Dianjurkan untuk Masyarakat Indonesia (ditetapkan 20 Agustus 2019,
//           Berita Negara RI Tahun 2019 Nomor 956). Lampiran I:
//             Tabel 1  Angka Kecukupan Energi, Protein, Lemak, ... (kolom Energi dan Lemak Total)
//             Tabel 3  Angka Kecukupan Mineral (kolom Natrium)
//           Salinan: https://peraturan.go.id/files/bn956-2019.pdf
//           Catatan: AKG adalah angka KECUKUPAN rata-rata per orang per hari, bukan batas maksimum.
// [WHO2015] World Health Organization. Guideline: Sugars intake for adults and children. Geneva:
//           WHO; 2015. ISBN 978 92 4 154902 8. https://www.who.int/publications/i/item/9789241549028
//           Rekomendasi kuat: asupan gula bebas kurang dari 10% asupan energi total, untuk dewasa
//           dan anak. Diubah ke gram dengan 1 g gula = 4 kkal (faktor energi karbohidrat), memakai
//           energi AKG 2019 kelompok usia yang sama:  batas_gula_g = energi_kkal x 10% / 4.
//           Catatan: label gizi mencantumkan GULA TOTAL, sedangkan pedoman WHO tentang GULA BEBAS,
//           jadi perbandingan ini perkiraan kasar.
//           Untuk usia di bawah 2 tahun batas gula tidak dihitung (null): pedoman ini tidak dipakai
//           untuk bayi dan baduta di aplikasi ini, dan tidak ada angka batas resmi yang kami pakai.

const SUMBER = {
  AKG2019: {
    kode: "AKG2019",
    judul: "Permenkes RI No. 28 Tahun 2019 tentang Angka Kecukupan Gizi yang Dianjurkan untuk Masyarakat Indonesia",
    tahun: 2019,
    url: "https://peraturan.go.id/files/bn956-2019.pdf",
  },
  WHO2015: {
    kode: "WHO2015",
    judul: "WHO Guideline: Sugars intake for adults and children",
    tahun: 2015,
    url: "https://www.who.int/publications/i/item/9789241549028",
  },
};

// Kelompok usia AKG 2019. Usia dalam bulan: usia_min <= usia < usia_maks.
// sex null = berlaku untuk laki-laki dan perempuan. Usia anak di aplikasi maksimal 228 bulan
// (19 tahun tepat), yang masuk kelompok 19-29 tahun.
const AKG_2019 = [
  { kelompok: "0-5 bulan", usia_min: 0, usia_maks: 6, sex: null, energi_kkal: 550, lemak_g: 31, natrium_mg: 120 },
  { kelompok: "6-11 bulan", usia_min: 6, usia_maks: 12, sex: null, energi_kkal: 800, lemak_g: 35, natrium_mg: 370 },
  { kelompok: "1-3 tahun", usia_min: 12, usia_maks: 48, sex: null, energi_kkal: 1350, lemak_g: 45, natrium_mg: 800 },
  { kelompok: "4-6 tahun", usia_min: 48, usia_maks: 84, sex: null, energi_kkal: 1400, lemak_g: 50, natrium_mg: 900 },
  { kelompok: "7-9 tahun", usia_min: 84, usia_maks: 120, sex: null, energi_kkal: 1650, lemak_g: 55, natrium_mg: 1000 },
  { kelompok: "laki-laki 10-12 tahun", usia_min: 120, usia_maks: 156, sex: "L", energi_kkal: 2000, lemak_g: 65, natrium_mg: 1300 },
  { kelompok: "laki-laki 13-15 tahun", usia_min: 156, usia_maks: 192, sex: "L", energi_kkal: 2400, lemak_g: 80, natrium_mg: 1500 },
  { kelompok: "laki-laki 16-18 tahun", usia_min: 192, usia_maks: 228, sex: "L", energi_kkal: 2650, lemak_g: 85, natrium_mg: 1700 },
  { kelompok: "laki-laki 19-29 tahun", usia_min: 228, usia_maks: 360, sex: "L", energi_kkal: 2650, lemak_g: 75, natrium_mg: 1500 },
  { kelompok: "perempuan 10-12 tahun", usia_min: 120, usia_maks: 156, sex: "P", energi_kkal: 1900, lemak_g: 65, natrium_mg: 1400 },
  { kelompok: "perempuan 13-15 tahun", usia_min: 156, usia_maks: 192, sex: "P", energi_kkal: 2050, lemak_g: 70, natrium_mg: 1500 },
  { kelompok: "perempuan 16-18 tahun", usia_min: 192, usia_maks: 228, sex: "P", energi_kkal: 2100, lemak_g: 70, natrium_mg: 1600 },
  { kelompok: "perempuan 19-29 tahun", usia_min: 228, usia_maks: 360, sex: "P", energi_kkal: 2250, lemak_g: 65, natrium_mg: 1500 },
];

// WHO 2015: gula bebas < 10% energi. Dipakai mulai usia 24 bulan.
const WHO_GULA_PERSEN_ENERGI = 10;
const KKAL_PER_GRAM_GULA = 4;
const USIA_MIN_BATAS_GULA = 24;

module.exports = { SUMBER, AKG_2019, WHO_GULA_PERSEN_ENERGI, KKAL_PER_GRAM_GULA, USIA_MIN_BATAS_GULA };
