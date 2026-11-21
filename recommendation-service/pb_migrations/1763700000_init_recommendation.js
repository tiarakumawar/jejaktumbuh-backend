/// <reference path="../pb_data/types.d.ts" />
// Migrasi recommendation-service: membuat koleksi facilities dan articles,
// lalu mengisi data contoh. Semua orang boleh membaca; tambah/ubah hanya admin.

migrate((app) => {
  const facilities = new Collection({
    type: "base",
    name: "facilities",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "name", type: "text", required: true, max: 150 },
      {
        name: "type", type: "select", required: true, maxSelect: 1,
        values: ["posyandu", "puskesmas", "klinik_tumbuh_kembang", "dokter_gigi_anak", "rumah_sakit"],
      },
      { name: "address", type: "text", max: 300 },
      { name: "city", type: "text", max: 100 },
      { name: "latitude", type: "number" },
      { name: "longitude", type: "number" },
      { name: "services", type: "text", max: 500 },
      { name: "schedule", type: "text", max: 200 },
      { name: "phone", type: "text", max: 30 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(facilities);

  const articles = new Collection({
    type: "base",
    name: "articles",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "title", type: "text", required: true, max: 200 },
      { name: "category", type: "select", required: true, maxSelect: 1, values: ["gizi", "tumbuh_kembang", "gigi"] },
      { name: "summary", type: "text", max: 300 },
      { name: "content", type: "text", max: 5000 },
      { name: "source", type: "text", max: 200 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(articles);

  // ---- Data contoh (nama dan alamat fiktif, hanya untuk pengujian) ----
  const facilityData = [
    { name: "Posyandu Melati RW 03 (contoh)", type: "posyandu", address: "Balai RW 03, Kel. Lebakgede", city: "Bandung", latitude: -6.8915, longitude: 107.6107, services: "Penimbangan dan pengukuran tinggi, imunisasi, vitamin A, PMT", schedule: "Setiap Selasa minggu kedua, 08.00-11.00", phone: "" },
    { name: "Posyandu Anggrek RW 07 (contoh)", type: "posyandu", address: "Balai RW 07, Kel. Sekeloa", city: "Bandung", latitude: -6.8862, longitude: 107.6185, services: "Penimbangan, pengukuran tinggi, penyuluhan gizi", schedule: "Setiap Kamis minggu ketiga, 08.00-11.00", phone: "" },
    { name: "Puskesmas Contoh Coblong", type: "puskesmas", address: "Jl. Contoh No. 10, Coblong", city: "Bandung", latitude: -6.8890, longitude: 107.6140, services: "Pemeriksaan tumbuh kembang (SDIDTK), imunisasi, konsultasi gizi, poli gigi", schedule: "Senin-Jumat 07.30-14.00, Sabtu 07.30-12.00", phone: "022-0000001" },
    { name: "Klinik Tumbuh Kembang Ceria (contoh)", type: "klinik_tumbuh_kembang", address: "Jl. Contoh Raya No. 21", city: "Bandung", latitude: -6.9020, longitude: 107.6180, services: "Dokter spesialis anak, terapi wicara, pemeriksaan perkembangan", schedule: "Senin-Sabtu 09.00-17.00", phone: "022-0000002" },
    { name: "Praktik Dokter Gigi Anak Senyum (contoh)", type: "dokter_gigi_anak", address: "Jl. Contoh Indah No. 5", city: "Bandung", latitude: -6.8975, longitude: 107.6250, services: "Pemeriksaan gigi anak, aplikasi fluor, penambalan gigi susu", schedule: "Senin-Jumat 16.00-20.00", phone: "022-0000003" },
    { name: "RSUD Contoh Kota", type: "rumah_sakit", address: "Jl. Contoh Sehat No. 1", city: "Bandung", latitude: -6.9147, longitude: 107.6098, services: "Poli anak, poli gizi, poli gigi, rawat inap anak", schedule: "Poliklinik Senin-Jumat 08.00-14.00, IGD 24 jam", phone: "022-0000004" },
  ];
  for (const d of facilityData) {
    const r = new Record(facilities);
    for (const k in d) r.set(k, d[k]);
    app.save(r);
  }

  const articleData = [
    {
      title: "Kenapa Anak Perlu Ditimbang dan Diukur Setiap Bulan",
      category: "tumbuh_kembang",
      summary: "Penimbangan rutin membantu orang tua melihat apakah pertumbuhan anak sesuai standar.",
      content: "Berat dan tinggi badan anak sebaiknya diukur setiap bulan, misalnya di posyandu. Hasilnya dibandingkan dengan standar pertumbuhan WHO. Satu kali pengukuran belum cukup untuk menilai; yang lebih penting adalah arah grafiknya dari bulan ke bulan. Kalau berat badan tidak naik dua bulan berturut-turut, atau grafik menurun, segera konsultasikan ke puskesmas.",
      source: "WHO Child Growth Standards; Permenkes RI No. 2 Tahun 2020",
    },
    {
      title: "Mengenal Stunting dan Cara Mencegahnya",
      category: "gizi",
      summary: "Stunting adalah kondisi anak lebih pendek dari standar usianya akibat kurang gizi dalam waktu lama.",
      content: "Anak disebut pendek (stunted) bila tinggi badan menurut umurnya berada di bawah -2 standar deviasi dari median standar WHO. Pencegahan paling efektif dilakukan pada 1.000 hari pertama kehidupan: gizi ibu saat hamil, ASI eksklusif, MPASI yang cukup protein hewani, imunisasi, serta air bersih dan sanitasi yang baik.",
      source: "WHO; Kementerian Kesehatan RI",
    },
    {
      title: "ASI Eksklusif dan Waktu Mulai MPASI",
      category: "gizi",
      summary: "Bayi cukup diberi ASI saja sampai usia 6 bulan, lalu mulai MPASI sambil tetap menyusu.",
      content: "WHO dan Kemenkes menganjurkan ASI eksklusif selama 6 bulan pertama. Mulai usia 6 bulan, bayi membutuhkan makanan pendamping (MPASI) karena ASI saja tidak lagi mencukupi kebutuhan energi dan zat besi. MPASI sebaiknya beragam, termasuk sumber protein hewani seperti telur, ikan, atau ayam. Menyusui dapat dilanjutkan hingga usia 2 tahun atau lebih.",
      source: "WHO; Kementerian Kesehatan RI",
    },
    {
      title: "Protein Hewani untuk Anak: Kenapa Penting",
      category: "gizi",
      summary: "Telur, ikan, daging, dan susu membantu pertumbuhan tinggi badan anak.",
      content: "Protein hewani mengandung asam amino lengkap serta zat besi dan zinc yang mudah diserap tubuh. Zat-zat ini penting untuk pertumbuhan tulang dan otak. Sajikan setidaknya satu sumber protein hewani setiap kali makan, dalam porsi dan tekstur yang sesuai usia anak.",
      source: "Kementerian Kesehatan RI; UNICEF Indonesia",
    },
    {
      title: "Merawat Gigi Susu Sejak Gigi Pertama Tumbuh",
      category: "gigi",
      summary: "Gigi susu perlu disikat sejak pertama muncul, dengan pasta gigi berfluoride dalam jumlah kecil.",
      content: "Mulai sikat gigi anak dua kali sehari sejak gigi pertama tumbuh. Untuk anak di bawah 3 tahun, gunakan pasta gigi berfluoride seukuran butir beras; untuk usia 3 sampai 6 tahun, seukuran biji kacang polong. Hindari membiarkan anak tidur sambil minum susu dari botol karena dapat menyebabkan gigi berlubang.",
      source: "American Academy of Pediatric Dentistry; IDAI",
    },
    {
      title: "Kapan Anak Pertama Kali ke Dokter Gigi",
      category: "gigi",
      summary: "Kunjungan pertama dianjurkan saat gigi pertama tumbuh atau paling lambat usia 1 tahun.",
      content: "Pemeriksaan gigi sejak dini membantu mendeteksi gigi berlubang lebih awal dan membiasakan anak dengan dokter gigi. Setelah itu, periksakan gigi anak setiap 6 bulan. Segera periksa bila tampak bercak putih atau cokelat pada gigi, gusi bengkak, atau anak mengeluh sakit saat makan.",
      source: "American Academy of Pediatric Dentistry; PDGI",
    },
  ];
  for (const d of articleData) {
    const r = new Record(articles);
    for (const k in d) r.set(k, d[k]);
    app.save(r);
  }
}, (app) => {
  for (const name of ["articles", "facilities"]) {
    try {
      app.delete(app.findCollectionByNameOrId(name));
    } catch (_) {}
  }
});
