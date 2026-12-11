/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: penanda sudah dibaca untuk badge notifikasi (kontrak 1.5.0).
//
// Field baru (semua tanggal, diisi server, tidak bisa diubah lewat PATCH):
//   consultations.dibaca_orang_tua_at   waktu terakhir orang tua pemilik menandai dibaca
//   consultations.dibaca_dokter_at      waktu terakhir dokter yang dipilih menandai dibaca
//   facility_links.dilihat_orang_tua_at waktu terakhir orang tua melihat pengajuan (yang ditolak)
//   home_visits.status_diubah_at        waktu status terakhir diubah dokter atau sistem
//   home_visits.dilihat_orang_tua_at    waktu terakhir orang tua melihat pesanan itu
// Konsultasi "belum dibaca" bagi satu pihak kalau ada pesan dari pihak lain yang lebih baru dari
// waktu terakhir dibacanya (bagi dokter, pertanyaan awal dihitung pesan orang tua). Ditandai lewat
// POST /api/consultations/{id}/dibaca (dan /api/facility-links/{id}/dibaca, /api/home-visits/{id}/dibaca).
// Mengirim pesan juga menandai utas itu dibaca oleh pengirimnya.
//
// Data lama: semua penanda diisi waktu migrasi berjalan (dianggap sudah dibaca saat fitur dimulai),
// supaya badge tidak langsung penuh oleh data lama. status_diubah_at data lama dibiarkan kosong
// (waktu perubahannya tidak diketahui), jadi tidak dihitung.
//
// down: kelima field dihapus.

const BIDANG = {
  consultations: ["dibaca_orang_tua_at", "dibaca_dokter_at"],
  facility_links: ["dilihat_orang_tua_at"],
  home_visits: ["status_diubah_at", "dilihat_orang_tua_at"],
};
const DIISI_SAAT_MIGRASI = {
  consultations: ["dibaca_orang_tua_at", "dibaca_dokter_at"],
  facility_links: ["dilihat_orang_tua_at"],
  home_visits: ["dilihat_orang_tua_at"],
};

migrate((app) => {
  for (const nama of Object.keys(BIDANG)) {
    const c = app.findCollectionByNameOrId(nama);
    for (const b of BIDANG[nama]) c.fields.add(new DateField({ name: b }));
    app.save(c);
  }
  const kini = new Date().toISOString().replace("T", " ");
  for (const nama of Object.keys(DIISI_SAAT_MIGRASI)) {
    const set = DIISI_SAAT_MIGRASI[nama].map((b) => `${b} = {:t}`).join(", ");
    app.db().newQuery(`UPDATE ${nama} SET ${set}`).bind({ t: kini }).execute();
  }
}, (app) => {
  for (const nama of Object.keys(BIDANG)) {
    const c = app.findCollectionByNameOrId(nama);
    for (const b of BIDANG[nama]) c.fields.removeByName(b);
    app.save(c);
  }
});
