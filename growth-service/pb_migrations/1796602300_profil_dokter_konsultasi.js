/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: profil dokter untuk fitur pilih dokter konsultasi.
//
// users (profil dokter), field baru:
//   tempat_praktik    nama faskes, klinik, atau praktik mandiri (teks)
//   biaya_konsultasi  rupiah; 0 berarti "biaya belum dicantumkan" (bukan gratis)
//
// jadwal_konsultasi TIDAK dibuat sebagai field atau collection baru. Jam dokter biasanya membalas
// konsultasi disimpan di collection service_hours yang sudah dipakai untuk jadwal praktik home
// service (hari 1-7, jam_mulai, jam_selesai dalam WIB), dibedakan dengan field baru:
//   service_hours.keperluan  home_service (jadwal praktik, punya slot dan kuota) atau
//                            konsultasi (jam membalas konsultasi, tanpa slot dan kuota)
// Baris dokter yang sudah ada menjadi home_service. Baris layanan fasilitas tetap kosong.
// durasi_slot_menit dan kuota tidak lagi wajib di tingkat collection (baris konsultasi berisi 0);
// hook tetap mewajibkannya untuk layanan fasilitas dan jadwal praktik home service.
//
// Data contoh (diberi label data contoh, bukan dokter sungguhan):
//   dokter@jejaktumbuh.id         tempat praktik contoh, biaya konsultasi Rp50.000,
//                                 jadwal konsultasi Senin-Jumat 19:00-21:00 WIB
//   dokter.kedua@jejaktumbuh.id   akun baru (kata sandi dokter12345, status aktif), hanya konsultasi,
//                                 biaya belum dicantumkan, jadwal konsultasi Senin-Sabtu 07:00-12:00 WIB
//
// down: akun dokter kedua dan semua baris konsultasi dihapus, keperluan dihapus, durasi_slot_menit
// dan kuota kembali wajib, tempat_praktik dan biaya_konsultasi dihapus.

const EMAIL_DEMO = "dokter@jejaktumbuh.id";
const EMAIL_KEDUA = "dokter.kedua@jejaktumbuh.id";
const PROFIL_DEMO = {
  tempat_praktik: "Praktik dokter demo, Coblong, Kota Bandung (data contoh)",
  biaya_konsultasi: 50000,
};
const JADWAL_DEMO = { hari: [1, 2, 3, 4, 5], jam_mulai: "19:00", jam_selesai: "21:00" };
const PROFIL_KEDUA = {
  name: "dr. Contoh Kedua",
  role: "dokter",
  facility_id: "",
  status_akun: "aktif",
  spesialisasi: "Dokter umum (data contoh)",
  keterangan: "Akun contoh JejakTumbuh, bukan dokter sungguhan. Semua profil dan jadwal ini data contoh.",
  tempat_praktik: "Klinik contoh JejakTumbuh, Kota Bandung (data contoh)",
  area_layanan: "",
  biaya_home_service: 0,
  biaya_konsultasi: 0,
  terima_konsultasi: true,
  terima_home_service: false,
};
const JADWAL_KEDUA = { hari: [1, 2, 3, 4, 5, 6], jam_mulai: "07:00", jam_selesai: "12:00" };

function tambahJadwalKonsultasi(app, jam, idDokter, jadwal) {
  for (const hari of jadwal.hari) {
    const r = new Record(jam);
    r.set("doctor", idDokter);
    r.set("facility_id", "");
    r.set("keperluan", "konsultasi");
    r.set("hari", hari);
    r.set("jam_mulai", jadwal.jam_mulai);
    r.set("jam_selesai", jadwal.jam_selesai);
    r.set("durasi_slot_menit", 0);
    r.set("kuota", 0);
    app.save(r);
  }
}

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new TextField({ name: "tempat_praktik", max: 200 }));
  users.fields.add(new NumberField({ name: "biaya_konsultasi", min: 0, onlyInt: true }));
  app.save(users);

  const jam = app.findCollectionByNameOrId("service_hours");
  jam.fields.add(new SelectField({ name: "keperluan", maxSelect: 1, values: ["home_service", "konsultasi"] }));
  jam.fields.getByName("durasi_slot_menit").required = false;
  jam.fields.getByName("kuota").required = false;
  app.save(jam);
  app.db().newQuery("UPDATE service_hours SET keperluan = 'home_service' WHERE doctor != ''").execute();

  try {
    const demo = app.findAuthRecordByEmail("users", EMAIL_DEMO);
    for (const k of Object.keys(PROFIL_DEMO)) demo.set(k, PROFIL_DEMO[k]);
    app.save(demo);
    tambahJadwalKonsultasi(app, jam, demo.id, JADWAL_DEMO);
  } catch (_) {
    // akun demo tidak ada (misalnya dihapus admin); tidak ada yang diisi
  }

  let kedua;
  try {
    kedua = app.findAuthRecordByEmail("users", EMAIL_KEDUA);
  } catch (_) {
    kedua = new Record(users);
    kedua.setEmail(EMAIL_KEDUA);
    kedua.setPassword("dokter12345");
  }
  for (const k of Object.keys(PROFIL_KEDUA)) kedua.set(k, PROFIL_KEDUA[k]);
  app.save(kedua);
  tambahJadwalKonsultasi(app, jam, kedua.id, JADWAL_KEDUA);
}, (app) => {
  try {
    app.delete(app.findAuthRecordByEmail("users", EMAIL_KEDUA));
  } catch (_) {}
  for (const r of app.findRecordsByFilter("service_hours", "keperluan = 'konsultasi'", "", 0, 0)) app.delete(r);

  const jam = app.findCollectionByNameOrId("service_hours");
  jam.fields.removeByName("keperluan");
  jam.fields.getByName("durasi_slot_menit").required = true;
  jam.fields.getByName("kuota").required = true;
  app.save(jam);

  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("tempat_praktik");
  users.fields.removeByName("biaya_konsultasi");
  app.save(users);
});
