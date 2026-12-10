/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: profil dan jadwal praktik dokter.
//
// Field profil dokter sudah ada di users (migrasi 1796601500_status_akun.js). Jadwal praktik home
// service memakai collection service_hours dengan field doctor (migrasi 1796601700_slot_layanan.js).
//
// 1. home_visits: field baru assigned_doctor, yaitu dokter yang dipilih orang tua sejak memesan.
//    Dipakai untuk menghitung kuota slot dokter (dan alur poin 5). Field doctor tetap berarti
//    dokter yang sudah menerima pesanan.
// 2. Data contoh untuk akun demo dokter@jejaktumbuh.id (BUKAN dokter sungguhan):
//    spesialisasi "Dokter umum (data contoh)", area Coblong, Kota Bandung, biaya home service
//    Rp150.000, menerima konsultasi dan home service, praktik Senin-Jumat 15:00-18:00 WIB,
//    slot 60 menit, kuota 1. Semua angka ini data contoh (keputusan tim untuk demo).
//
// down menghapus jadwal praktik contoh, mengosongkan profil akun demo, dan menghapus assigned_doctor.

const EMAIL_DEMO = "dokter@jejaktumbuh.id";
const PROFIL_CONTOH = {
  spesialisasi: "Dokter umum (data contoh)",
  keterangan: "Akun demo JejakTumbuh, bukan dokter sungguhan. Semua profil dan jadwal ini data contoh.",
  area_layanan: "Coblong, Kota Bandung",
  biaya_home_service: 150000,
  terima_konsultasi: true,
  terima_home_service: true,
};
const HARI_PRAKTIK = [1, 2, 3, 4, 5];

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const kunjungan = app.findCollectionByNameOrId("home_visits");
  kunjungan.fields.add(new RelationField({ name: "assigned_doctor", collectionId: users.id, maxSelect: 1, cascadeDelete: false }));
  kunjungan.addIndex("idx_home_visits_dokter_waktu", false, "assigned_doctor, scheduled_at", "");
  app.save(kunjungan);

  let dokter;
  try {
    dokter = app.findAuthRecordByEmail("users", EMAIL_DEMO);
  } catch (_) {
    return; // akun demo tidak ada (misalnya dihapus admin); tidak ada yang diisi
  }
  for (const k of Object.keys(PROFIL_CONTOH)) dokter.set(k, PROFIL_CONTOH[k]);
  app.save(dokter);

  const jam = app.findCollectionByNameOrId("service_hours");
  for (const hari of HARI_PRAKTIK) {
    const r = new Record(jam);
    r.set("doctor", dokter.id);
    r.set("facility_id", "");
    r.set("hari", hari);
    r.set("jam_mulai", "15:00");
    r.set("jam_selesai", "18:00");
    r.set("durasi_slot_menit", 60);
    r.set("kuota", 1);
    app.save(r);
  }
}, (app) => {
  try {
    const dokter = app.findAuthRecordByEmail("users", EMAIL_DEMO);
    for (const r of app.findRecordsByFilter("service_hours", "doctor = {:d}", "", 0, 0, { d: dokter.id })) app.delete(r);
    for (const k of ["spesialisasi", "keterangan", "area_layanan"]) dokter.set(k, "");
    dokter.set("biaya_home_service", 0);
    dokter.set("terima_konsultasi", false);
    dokter.set("terima_home_service", false);
    app.save(dokter);
  } catch (_) {}
  const kunjungan = app.findCollectionByNameOrId("home_visits");
  kunjungan.removeIndex("idx_home_visits_dokter_waktu");
  kunjungan.fields.removeByName("assigned_doctor");
  app.save(kunjungan);
});
