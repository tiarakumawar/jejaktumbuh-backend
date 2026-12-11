/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: slot jam layanan faskes.
//
// 1. facility_services: field baru layanan_rutin (bool). Layanan rutin dipakai untuk pemeriksaan
//    wajib bulanan (cron di main.pb.js). Biaya (fee) 0 berarti biaya belum dicantumkan, BUKAN gratis.
// 2. Collection baru service_hours: jadwal terstruktur, satu baris per hari dalam seminggu.
//      service            layanan fasilitas (diatur petugas fasilitas itu), atau
//      doctor             dokter (jadwal praktik home service, diatur dokter sendiri; dipakai poin 4)
//      facility_id        salinan dari layanan (diisi hook), untuk rule petugas
//      hari               1 = Senin ... 7 = Minggu
//      jam_mulai, jam_selesai  "HH:MM" dalam WIB
//      durasi_slot_menit  panjang satu slot
//      kuota              jumlah pemesanan per slot
//    Semua orang boleh membaca (untuk menampilkan jadwal). Menambah, mengubah, dan menghapus dijaga
//    rule dan hook (akses.js): petugas aktif untuk layanan fasilitasnya, dokter aktif untuk dirinya.
// 3. appointments: field baru facility_address (salinan alamat fasilitas, diisi hook).
//    Jadwal baru wajib memilih layanan dan waktu yang tepat di slot tersedia (dijaga hook).
// 4. Data contoh UPTD Puskesmas Dago (fspkmdago000001): layanan "Penimbangan dan pengukuran anak"
//    (layanan rutin, biaya belum dicantumkan) dengan jam sesuai jadwal buka di data fasilitas
//    (Senin-Kamis 07.30-11.00, Jumat-Sabtu 07.30-10.00). Durasi slot 30 menit dan kuota 5 per slot
//    adalah DATA CONTOH (keputusan tim untuk demo), bukan data dari puskesmas.
//
// down menghapus data contoh, collection service_hours, dan field baru.

const DAGO = "fspkmdago000001";
const ID_LAYANAN_DAGO = "lydagorutin0001";
const JAM_DAGO = [
  // [hari, mulai, selesai]
  [1, "07:30", "11:00"], [2, "07:30", "11:00"], [3, "07:30", "11:00"], [4, "07:30", "11:00"],
  [5, "07:30", "10:00"], [6, "07:30", "10:00"],
];
const DURASI_CONTOH = 30;
const KUOTA_CONTOH = 5;

const KELOLA_JAM = "(@request.auth.role = 'petugas' && @request.auth.status_akun = 'aktif' && facility_id != '' && facility_id = @request.auth.facility_id) || " +
  "(@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && doctor = @request.auth.id)";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const layanan = app.findCollectionByNameOrId("facility_services");
  layanan.fields.add(new BoolField({ name: "layanan_rutin" }));
  app.save(layanan);

  const jam = new Collection({
    type: "base",
    name: "service_hours",
    listRule: "",
    viewRule: "",
    createRule: "@request.auth.id != ''",
    updateRule: KELOLA_JAM,
    deleteRule: KELOLA_JAM,
    fields: [
      { name: "service", type: "relation", collectionId: layanan.id, maxSelect: 1, cascadeDelete: true },
      { name: "doctor", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "facility_id", type: "text", max: 15, pattern: "^[a-z0-9]*$" },
      { name: "hari", type: "number", required: true, min: 1, max: 7, onlyInt: true },
      { name: "jam_mulai", type: "text", required: true, pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" },
      { name: "jam_selesai", type: "text", required: true, pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" },
      { name: "durasi_slot_menit", type: "number", required: true, min: 5, max: 480, onlyInt: true },
      { name: "kuota", type: "number", required: true, min: 1, max: 500, onlyInt: true },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_service_hours_service ON service_hours (service)",
      "CREATE INDEX idx_service_hours_doctor ON service_hours (doctor)",
    ],
  });
  app.save(jam);

  const jadwal = app.findCollectionByNameOrId("appointments");
  jadwal.fields.add(new TextField({ name: "facility_address", max: 300 }));
  jadwal.addIndex("idx_appointments_service_waktu", false, "service, scheduled_at", "");
  app.save(jadwal);

  // Data contoh Puskesmas Dago
  let petugas = "";
  try {
    petugas = app.findAuthRecordByEmail("users", "petugas.dago@jejaktumbuh.id").id;
  } catch (_) {}
  const l = new Record(layanan);
  l.set("id", ID_LAYANAN_DAGO);
  l.set("facility_id", DAGO);
  l.set("name", "Penimbangan dan pengukuran anak");
  l.set("schedule", "Senin-Kamis 07.30-11.00, Jumat-Sabtu 07.30-10.00 (slot 30 menit, kuota 5: data contoh)");
  l.set("fee", 0); // biaya belum dicantumkan
  l.set("layanan_rutin", true);
  if (petugas) l.set("created_by", petugas);
  app.save(l);

  for (const [hari, mulai, selesai] of JAM_DAGO) {
    const r = new Record(jam);
    r.set("service", ID_LAYANAN_DAGO);
    r.set("facility_id", DAGO);
    r.set("hari", hari);
    r.set("jam_mulai", mulai);
    r.set("jam_selesai", selesai);
    r.set("durasi_slot_menit", DURASI_CONTOH);
    r.set("kuota", KUOTA_CONTOH);
    app.save(r);
  }
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("service_hours"));
  } catch (_) {}
  try {
    const l = app.findRecordById("facility_services", ID_LAYANAN_DAGO);
    // Jadwal yang memakai layanan contoh tetap ada; relasinya dikosongkan dulu.
    for (const a of app.findRecordsByFilter("appointments", "service = {:s}", "", 0, 0, { s: l.id })) {
      a.set("service", "");
      app.saveNoValidate(a);
    }
    app.delete(l);
  } catch (_) {}
  const jadwal = app.findCollectionByNameOrId("appointments");
  jadwal.removeIndex("idx_appointments_service_waktu");
  jadwal.fields.removeByName("facility_address");
  app.save(jadwal);
  const layanan = app.findCollectionByNameOrId("facility_services");
  layanan.fields.removeByName("layanan_rutin");
  app.save(layanan);
});
