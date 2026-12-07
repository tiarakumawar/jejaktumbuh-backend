/// <reference path="../pb_data/types.d.ts" />
// Migrasi recommendation-service: merapikan artikel agar setiap isinya bisa dicek ke sumber resmi.
// 1. Kolom source setiap artikel diganti menjadi judul dokumen + link. Panjang maksimal
//    source dinaikkan menjadi 500 karakter agar muat beberapa sumber.
// 2. Kalimat yang tidak ditemukan di sumber mana pun dihapus atau ditulis ulang
//    berdasarkan isi sumbernya.
// 3. Dua artikel baru untuk anak usia sekolah: gizi seimbang, serta jajanan dan gula.
// Semua link sudah dicek dapat dibuka pada 7 Desember 2026.

const PMK_2_2020 = "Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak, https://www.peraturan.go.id/files/bn7-2020.pdf";
const PMK_41_2014 = "Permenkes RI No. 41 Tahun 2014 tentang Pedoman Gizi Seimbang, https://peraturan.go.id/files/bn1110-2014.pdf";
const WHO_CGS = "WHO Child Growth Standards, https://www.who.int/tools/child-growth-standards";
const WHO_STUNTING = "WHO, Stunting in a nutshell (2015), https://www.who.int/news/item/19-11-2015-stunting-in-a-nutshell";
const WHO_IYCF = "WHO, Infant and young child feeding (fact sheet), https://www.who.int/news-room/fact-sheets/detail/infant-and-young-child-feeding";
const WHO_DIET = "WHO, Healthy diet (fact sheet), https://www.who.int/news-room/fact-sheets/detail/healthy-diet";
const WHO_SUGAR = "WHO, Guideline: sugars intake for adults and children (2015), https://www.who.int/publications/i/item/9789241549028";
const AAPD_FLUORIDE = "American Academy of Pediatric Dentistry, Best Practices: Fluoride Therapy (revisi 2023), https://www.aapd.org/globalassets/media/policies_guidelines/bp_fluoridetherapy26.pdf";
const AAPD_HOME = "American Academy of Pediatric Dentistry, Policy on the Dental Home, https://www.aapd.org/research/oral-health-policies--recommendations/dental-home/";

// Artikel lama, dicari berdasarkan judul lamanya
const PERBARUI = [
  {
    title: "Kenapa Anak Perlu Ditimbang dan Diukur Setiap Bulan",
    data: {
      title: "Kenapa Anak Perlu Ditimbang dan Diukur Secara Rutin",
      summary: "Penimbangan dan pengukuran rutin membantu orang tua melihat apakah pertumbuhan anak sesuai standar.",
      content: "Berat dan tinggi badan anak perlu diukur secara berkala, misalnya di posyandu atau puskesmas, lalu dibandingkan dengan Standar Antropometri Anak yang mengacu pada standar pertumbuhan WHO. Selain menilai status gizi saat ini, Permenkes No. 2 Tahun 2020 juga meminta penilaian tren pertumbuhan, yaitu membandingkan pertambahan berat dan tinggi badan anak dengan standar kenaikannya. Karena itu satu kali pengukuran belum cukup; yang penting adalah arah grafiknya dari waktu ke waktu. Penilaian tren ini berguna untuk mendeteksi dini risiko gagal tumbuh dan perawakan pendek. Bila risiko tersebut ditemukan, tata laksana wajib segera dilakukan, jadi konsultasikan ke puskesmas.",
      source: PMK_2_2020 + "; " + WHO_CGS,
    },
  },
  {
    title: "Mengenal Stunting dan Cara Mencegahnya",
    data: {
      content: "Anak disebut pendek (stunted) bila tinggi badan menurut umurnya berada lebih dari dua standar deviasi di bawah median standar pertumbuhan WHO. Stunting disebabkan oleh gizi yang kurang, infeksi berulang, dan stimulasi psikososial yang tidak memadai. Masa paling penting adalah 1.000 hari pertama kehidupan, sejak kehamilan sampai anak berusia 2 tahun. Pencegahannya meliputi ASI eksklusif selama 6 bulan, makanan pendamping ASI yang aman dan bergizi mulai usia 6 bulan, perlindungan anak dari infeksi, serta akses air bersih, sanitasi yang layak, dan pangan yang beragam.",
      source: WHO_STUNTING + "; " + WHO_IYCF,
    },
  },
  {
    title: "ASI Eksklusif dan Waktu Mulai MPASI",
    data: {
      content: "WHO dan UNICEF menganjurkan menyusui dimulai dalam 1 jam setelah lahir, lalu ASI eksklusif (hanya ASI) selama 6 bulan pertama. Sekitar usia 6 bulan, kebutuhan energi dan zat gizi bayi mulai melebihi yang bisa dipenuhi ASI, sehingga bayi memerlukan makanan pendamping (MPASI) yang aman dan cukup gizi. Menyusui tetap dilanjutkan hingga usia 2 tahun atau lebih, karena ASI masih menjadi sumber energi dan zat gizi penting bagi anak usia 6 sampai 23 bulan.",
      source: WHO_IYCF + "; " + PMK_41_2014,
    },
  },
  {
    title: "Protein Hewani untuk Anak: Kenapa Penting",
    data: {
      summary: "Telur, ikan, daging, dan susu membantu pertumbuhan dan perkembangan anak.",
      content: "Protein dibutuhkan untuk pertumbuhan, mempertahankan jaringan tubuh, dan mengganti sel yang rusak. Protein hewani dari ikan, telur, daging, unggas, dan susu memiliki susunan asam amino yang lebih lengkap dibanding protein nabati. Daging dan unggas juga merupakan sumber zat besi yang baik untuk anak dalam masa pertumbuhan. Pedoman Gizi Seimbang menyebut konsumsi ikan, telur, dan susu sangat membantu pertumbuhan dan perkembangan anak, termasuk daya ingat dan kemampuan kognitif di sekolah. WHO juga menyebut pangan hewani tetap penting untuk memenuhi kebutuhan gizi anak. Sajikan protein hewani bersama protein nabati seperti tempe dan tahu agar menu tetap beragam.",
      source: PMK_41_2014 + "; " + WHO_DIET,
    },
  },
  {
    title: "Merawat Gigi Susu Sejak Gigi Pertama Tumbuh",
    data: {
      content: "Mulai sikat gigi anak dengan pasta gigi berfluoride sejak gigi pertama tumbuh, minimal dua kali sehari. Untuk anak di bawah 3 tahun, gunakan tidak lebih dari olesan tipis atau seukuran butir beras; untuk usia 3 sampai 6 tahun, tidak lebih dari seukuran biji kacang polong. Jumlah kecil ini membantu mengurangi risiko fluorosis (bercak pada email gigi). Agar manfaat fluoride maksimal, orang tua sebaiknya mendampingi anak saat menyikat gigi. Pedoman Gizi Seimbang menganjurkan anak menyikat gigi setelah sarapan dan sebelum tidur.",
      source: AAPD_FLUORIDE + "; " + PMK_41_2014,
    },
  },
  {
    title: "Kapan Anak Pertama Kali ke Dokter Gigi",
    data: {
      summary: "Kunjungan pertama ke dokter gigi dianjurkan paling lambat saat anak berusia 12 bulan.",
      content: "Asosiasi dokter gigi anak Amerika (AAPD) menganjurkan setiap anak memiliki dokter gigi tetap (dental home) paling lambat pada usia 12 bulan. Dokter gigi tetap memberi panduan perawatan gigi di rumah, perawatan pencegahan, penanganan keluhan, dan perawatan gigi menyeluruh, serta merujuk ke dokter gigi spesialis bila diperlukan. Kebiasaan memeriksakan gigi sejak dini membantu anak dan keluarga menjaga kesehatan mulut seumur hidup.",
      source: AAPD_HOME,
    },
  },
];

const ARTIKEL_BARU = [
  {
    title: "Gizi Seimbang untuk Anak Usia Sekolah",
    category: "gizi",
    summary: "Anak usia sekolah perlu makan 3 kali sehari, sarapan, membawa bekal, serta cukup protein, sayur, dan buah.",
    content: "Anak usia 6-9 tahun sudah masuk masa sekolah dan banyak bermain di luar, sehingga pengaruh teman dan tawaran jajanan makin besar. Sebagian anak mulai memasuki masa pertumbuhan cepat menjelang pubertas, sehingga kebutuhan gizinya meningkat. Pedoman Gizi Seimbang menganjurkan: (1) makan utama 3 kali sehari bersama keluarga, disertai selingan yang sehat; (2) sarapan setiap hari, sebaiknya sebelum pukul 07.00, sekitar 20-25% kebutuhan sehari, berisi karbohidrat, protein, sayur, dan buah. Sekitar 40% anak sekolah tidak sarapan, padahal sarapan membantu konsentrasi dan stamina belajar; (3) biasakan makan ikan dan sumber protein lain seperti telur, susu, tempe, dan tahu; (4) perbanyak sayur dan cukupi buah, batasi buah yang sangat manis dan rendah serat; (5) bawa bekal dan air putih dari rumah agar tidak bergantung pada jajanan yang kualitasnya belum tentu terjamin; (6) sikat gigi minimal dua kali sehari, setelah sarapan dan sebelum tidur. WHO menganjurkan sayur dan buah minimal 350 gram per hari untuk anak 6-9 tahun dan 400 gram untuk usia di atas 10 tahun.",
    source: PMK_41_2014 + "; " + WHO_DIET,
  },
  {
    title: "Jajanan dan Gula: Kenali dan Batasi",
    category: "gizi",
    summary: "Jajanan dan minuman manis sering tinggi gula. WHO menganjurkan gula bebas kurang dari 10% energi harian.",
    content: "Pedoman Gizi Seimbang meminta anak usia sekolah membatasi makanan cepat saji, jajanan, dan selingan yang manis, asin, dan berlemak, karena sebagian besar tinggi gula, garam, dan lemak. Kebiasaan ini berkaitan dengan diabetes, tekanan darah tinggi, dan penyakit jantung. WHO merekomendasikan anak dan dewasa membatasi gula bebas kurang dari 10% total energi harian, dan lebih baik lagi di bawah 5%. Gula bebas adalah gula yang ditambahkan ke makanan dan minuman, termasuk gula pada madu, sirup, dan jus buah. Gula alami di buah segar, sayur, dan susu tidak termasuk. Menurut WHO, batas ini menurunkan risiko kelebihan berat badan, obesitas, dan gigi berlubang. Banyak gula yang tersembunyi: satu sendok makan saus tomat mengandung sekitar 4 gram gula, dan satu kaleng minuman bersoda manis bisa mencapai 40 gram (sekitar 10 sendok teh). Cara membatasinya: kurangi gula di teh, susu, dan jus; beri rasa minuman dengan potongan buah seperti jeruk nipis; ganti makanan penutup manis dengan buah yang tidak terlalu manis; baca label kemasan; dan bawakan bekal serta air putih dari rumah.",
    source: PMK_41_2014 + "; " + WHO_SUGAR,
  },
];

migrate((app) => {
  const articles = app.findCollectionByNameOrId("articles");
  const source = articles.fields.getByName("source");
  articles.fields.add(new TextField({ id: source.id, name: "source", max: 500 }));
  app.save(articles);

  for (const p of PERBARUI) {
    const recs = app.findRecordsByFilter("articles", "title = {:t}", "", 0, 0, { t: p.title });
    for (const r of recs) {
      for (const k in p.data) r.set(k, p.data[k]);
      app.save(r);
    }
  }

  for (const a of ARTIKEL_BARU) {
    const ada = app.findRecordsByFilter("articles", "title = {:t}", "", 1, 0, { t: a.title });
    if (ada.length > 0) continue;
    const r = new Record(articles);
    for (const k in a) r.set(k, a[k]);
    app.save(r);
  }
}, (app) => {
  // Sengaja tidak dikembalikan: isi lama memuat kalimat tanpa sumber, dan source
  // yang baru lebih panjang dari batas lama (200 karakter).
});
