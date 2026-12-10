// Panduan singkat menimbang dan mengukur panjang/tinggi anak untuk ukur mandiri.
// Disajikan apa adanya oleh GET /api/panduan-ukur (route di main.pb.js). File ini murni data,
// supaya bisa dites dengan node --test (growth-service/tests/panduan_ukur.test.js).
//
// ATURAN ISI: setiap bagian WAJIB mencantumkan sumber resmi. Langkah di bawah adalah ringkasan
// (bukan karangan) dari dokumen yang sudah diperiksa teksnya:
//   [PMK2]  Peraturan Menteri Kesehatan RI No. 2 Tahun 2020 tentang Standar Antropometri Anak,
//           Lampiran, BAB II Penilaian Status Gizi Anak (Berita Negara RI 2020 No. 7).
//   [JUKNIS] Keputusan Direktur Jenderal Kesehatan Primer dan Komunitas No. HK.02.02/B/576/2025
//           tentang Petunjuk Teknis Pemberian Makanan Tambahan Berbahan Pangan Lokal bagi Ibu Hamil
//           dan Balita Bermasalah Gizi, Lampiran 1 (teknik menimbang dan mengukur, hal. 88-95).
//   [KIA]   Buku Kesehatan Ibu dan Anak (Buku KIA), Kementerian Kesehatan RI, cetakan 2024.
// Bagian yang belum punya sumber resmi ditulis di daftar todo, tidak dikarang.

const SUMBER = {
  PMK2: {
    nama: "Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak",
    bagian: "Lampiran, BAB II Penilaian Status Gizi Anak",
    url: "https://www.peraturan.go.id/files/bn7-2020.pdf",
  },
  JUKNIS: {
    nama: "Keputusan Dirjen Kesehatan Primer dan Komunitas No. HK.02.02/B/576/2025 (Juknis PMT Lokal)",
    bagian: "Lampiran 1: teknik menimbang dan mengukur balita (hal. 88-95)",
    url: "https://kesprimkom.kemkes.go.id/assets/uploads/contents/others/2025kepdirjenkesprimkom576.pdf",
  },
  KIA: {
    nama: "Buku Kesehatan Ibu dan Anak (Buku KIA), Kementerian Kesehatan RI, cetakan 2024",
    bagian: "Bagian anak: pemantauan pertumbuhan",
    url: "https://kesprimkom.kemkes.go.id/assets/uploads/contents/others/Buku_KIA_2024.pdf",
  },
};

const PANDUAN = {
  judul: "Panduan ukur mandiri: menimbang dan mengukur anak",
  diperbarui: "2026-12-11",
  catatan_umum: [
    {
      isi: "Langkah resmi di bawah ditulis untuk petugas dengan alat standar (timbangan digital, alat ukur panjang badan/infantometer, dan stadiometer). Hasil pengukuran di rumah dengan alat lain bisa kurang tepat.",
      sumber: [SUMBER.JUKNIS],
    },
    {
      isi: "Buku KIA menganjurkan membawa anak ke Posyandu/Fasilitas Kesehatan setiap bulan untuk memantau pertumbuhan, perkembangan (sesuai jadwal), pelayanan imunisasi, vitamin A, dan obat cacing.",
      sumber: [SUMBER.KIA],
    },
  ],
  bagian: [
    {
      id: "posisi_ukur",
      judul: "Panjang badan (berbaring) atau tinggi badan (berdiri)",
      usia_min_bulan: 0,
      usia_maks_bulan: 228,
      langkah: [
        "Usia 0-24 bulan: ukur panjang badan dengan anak berbaring telentang.",
        "Kalau anak usia 0-24 bulan diukur berdiri, hasilnya dikoreksi dengan menambahkan 0,7 cm.",
        "Usia di atas 24 bulan: ukur tinggi badan dengan anak berdiri.",
        "Kalau anak usia di atas 24 bulan diukur telentang, hasilnya dikoreksi dengan mengurangkan 0,7 cm.",
        "Catat cara atau posisi pengukuran (telentang atau berdiri) bersama hasilnya.",
      ],
      sumber: [SUMBER.PMK2, SUMBER.JUKNIS],
    },
    {
      id: "timbang_bawah_2_tahun",
      judul: "Menimbang berat badan anak di bawah 2 tahun",
      usia_min_bulan: 0,
      usia_maks_bulan: 23,
      langkah: [
        "Letakkan timbangan di tempat yang rata, datar, dan keras; pastikan bersih dan tidak ada beban lain di atasnya.",
        "Nyalakan timbangan dan pastikan layar menunjukkan angka 0,00 kg sebelum menimbang.",
        "Bayi memakai pakaian seminimal mungkin atau telanjang (tanpa popok), tanpa alas kaki, dan tidak memegang apa pun.",
        "Letakkan bayi di atas mangkok/wadah timbangan sampai angka berat badan muncul dan tidak berubah.",
        "Bila ragu, ulangi penimbangan 2-3 kali dan ambil rata-ratanya.",
        "Catat berat badan dalam dua angka desimal.",
      ],
      sumber: [SUMBER.JUKNIS],
    },
    {
      id: "timbang_2_tahun_ke_atas",
      judul: "Menimbang berat badan anak usia 2 tahun ke atas",
      usia_min_bulan: 24,
      usia_maks_bulan: 59,
      langkah: [
        "Letakkan timbangan injak di tempat yang rata, datar, dan keras; pastikan bersih dan tidak ada beban lain di atasnya.",
        "Nyalakan timbangan dan pastikan layar menunjukkan angka 0,00 kg.",
        "Anak memakai pakaian seminimal mungkin (tanpa popok), tidak memegang apa pun, dan tanpa alas kaki.",
        "Anak berdiri tepat di tengah timbangan dan tetap di atasnya sampai angka berat badan muncul dan tidak berubah.",
        "Bila ragu, ulangi penimbangan 2-3 kali dan ambil rata-ratanya.",
        "Catat berat badan dalam dua angka desimal.",
      ],
      sumber: [SUMBER.JUKNIS],
    },
    {
      id: "ukur_panjang_badan",
      judul: "Mengukur panjang badan (berbaring telentang), usia 0-24 bulan",
      usia_min_bulan: 0,
      usia_maks_bulan: 24,
      langkah: [
        "Letakkan alat ukur di tempat yang datar, rata, dan keras; pastikan angka pada meteran terbaca jelas. Alasi bagian kepala dengan kain tipis.",
        "Lepaskan alas kaki, kaus kaki, hiasan rambut, tutup kepala, dan aksesori lain yang menghambat pengukuran.",
        "Pengukuran dilakukan oleh dua orang.",
        "Baringkan anak telentang dengan puncak kepala menempel pada papan kepala (bagian yang tetap).",
        "Orang kedua memegang kepala anak (tangan di telinga anak) supaya kepala datar di papan dan garis dari cuping telinga ke ujung mata tegak lurus dengan papan.",
        "Orang pertama memegang dan menekan lutut anak supaya tungkai lurus dengan permukaan alat ukur, lalu menggeser papan kaki sampai telapak kaki tegak lurus menempel pada papan geser.",
        "Baca hasilnya dengan cepat dan seksama (anak banyak bergerak) dan catat dalam satu angka desimal.",
      ],
      sumber: [SUMBER.JUKNIS],
    },
    {
      id: "ukur_tinggi_badan",
      judul: "Mengukur tinggi badan (berdiri), usia di atas 24 bulan",
      usia_min_bulan: 25,
      usia_maks_bulan: 59,
      langkah: [
        "Letakkan alat ukur di tempat yang datar, rata, dan keras; pastikan papan geser kepala bergerak lancar.",
        "Lepaskan alas kaki, kaus kaki, hiasan rambut, tutup kepala, dan aksesori lain yang menghambat pengukuran.",
        "Anak berdiri tegak lurus di bawah alat ukur dengan pandangan lurus ke depan; kepala dalam garis dari cuping telinga ke ujung mata yang tegak lurus dengan tiang ukur.",
        "Pastikan bahu datar dan tangan di samping badan dan lurus.",
        "Pastikan lima bagian tubuh menempel di tiang ukur: bagian belakang kepala, punggung, bokong, betis, dan tumit; kedua lutut dan tumit rapat.",
        "Tarik papan geser kepala sampai menyentuh puncak kepala, lalu baca angkanya dan catat dalam satu angka desimal.",
      ],
      sumber: [SUMBER.JUKNIS],
    },
  ],
  // Bagian yang belum punya sumber resmi yang sudah diperiksa. Jangan diisi tanpa sumber.
  todo: [
    "Langkah menimbang dan mengukur tinggi untuk usia 5-18 tahun (60-228 bulan): Lampiran 1 Juknis ditulis untuk balita; belum ada sumber resmi untuk usia sekolah dan remaja yang sudah diperiksa. Aturan posisi berdiri untuk usia di atas 24 bulan (Permenkes 2/2020) tetap berlaku.",
    "Cara mengukur di rumah tanpa alat standar (misalnya tanpa infantometer atau stadiometer): belum ada sumber resmi yang sudah diperiksa.",
  ],
};

// Bagian yang berlaku untuk usia tertentu (bulan). Tanpa usia: semua bagian.
function panduanUntukUsia(usiaBulan) {
  if (usiaBulan === null || usiaBulan === undefined) return PANDUAN;
  return {
    ...PANDUAN,
    usia_bulan: usiaBulan,
    bagian: PANDUAN.bagian.filter((b) => usiaBulan >= b.usia_min_bulan && usiaBulan <= b.usia_maks_bulan),
  };
}

module.exports = { PANDUAN, SUMBER, panduanUntukUsia };
