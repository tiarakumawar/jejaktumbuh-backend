/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: layanan fasilitas (facility_services) dan jadwal pemeriksaan (appointments).
//
// Kedua collection ditaruh di growth-service, bukan recommendation-service, karena akun petugas
// ada di sini: rule bisa langsung membandingkan facility_id data dengan @request.auth.facility_id.
// Fasilitasnya sendiri tetap di recommendation-service; ID-nya disimpan sebagai teks dan dicek
// lewat HTTP oleh hook (akses.js). Akibatnya, kalau fasilitas dihapus di recommendation-service,
// layanan dan jadwalnya tidak ikut terhapus (tidak ada cascade antar database).
//
// Pembagian penjagaan:
//   - rule: siapa yang bisa MELIHAT data (data milik orang lain dibalas 404);
//   - hook: peran, kepemilikan, field yang boleh diubah, dan perpindahan status (dibalas 403/400
//     dengan pesan Indonesia). Lihat akses.js dan aturan.js.
//
// facility_services: semua orang boleh membaca (tanpa login). Hanya petugas fasilitas itu yang
// bisa menambah, mengubah, dan menghapus. Tidak ada data layanan contoh: diisi petugas.
//
// appointments: orang tua membuat jadwal untuk anaknya; petugas fasilitas itu melihat dan
// mengubah status (menunggu -> dikonfirmasi/ditolak, dikonfirmasi -> selesai/ditolak).
// Orang tua hanya bisa membatalkan (status dibatalkan). Jadwal tidak bisa dihapus siapa pun
// supaya riwayatnya tetap ada.

const LIHAT_JADWAL = "child.parent = @request.auth.id || (@request.auth.role = 'petugas' && facility_id = @request.auth.facility_id)";
const KELOLA_LAYANAN = "@request.auth.role = 'petugas' && facility_id = @request.auth.facility_id";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const children = app.findCollectionByNameOrId("children");

  const layanan = new Collection({
    type: "base",
    name: "facility_services",
    listRule: "",
    viewRule: "",
    createRule: "@request.auth.id != ''",
    updateRule: KELOLA_LAYANAN,
    deleteRule: KELOLA_LAYANAN,
    fields: [
      { name: "facility_id", type: "text", required: true, min: 15, max: 15, pattern: "^[a-z0-9]+$" },
      { name: "name", type: "text", required: true, min: 1, max: 100 },
      { name: "schedule", type: "text", max: 200 },
      // Biaya dalam rupiah. 0 berarti gratis atau belum dicantumkan.
      { name: "fee", type: "number", min: 0, onlyInt: true },
      // Diisi hook: petugas yang menambahkan layanan
      { name: "created_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_facility_services_facility ON facility_services (facility_id)"],
  });
  app.save(layanan);

  const jadwal = new Collection({
    type: "base",
    name: "appointments",
    listRule: LIHAT_JADWAL,
    viewRule: LIHAT_JADWAL,
    createRule: "@request.auth.id != ''",
    updateRule: LIHAT_JADWAL,
    deleteRule: null,
    fields: [
      { name: "child", type: "relation", required: true, collectionId: children.id, maxSelect: 1, cascadeDelete: true },
      { name: "parent", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "facility_id", type: "text", required: true, min: 15, max: 15, pattern: "^[a-z0-9]+$" },
      { name: "service", type: "relation", collectionId: layanan.id, maxSelect: 1, cascadeDelete: false },
      { name: "scheduled_at", type: "date", required: true },
      { name: "notes", type: "text", max: 500 },
      {
        name: "status", type: "select", required: true, maxSelect: 1,
        values: ["menunggu", "dikonfirmasi", "ditolak", "selesai", "dibatalkan"],
      },
      { name: "status_note", type: "text", max: 300 },
      // Diisi hook
      { name: "child_name", type: "text", max: 100 },
      { name: "facility_name", type: "text", max: 150 },
      { name: "service_name", type: "text", max: 100 },
      { name: "handled_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_appointments_facility ON appointments (facility_id)"],
  });
  app.save(jadwal);
}, (app) => {
  for (const name of ["appointments", "facility_services"]) {
    try {
      app.delete(app.findCollectionByNameOrId(name));
    } catch (_) {}
  }
});
