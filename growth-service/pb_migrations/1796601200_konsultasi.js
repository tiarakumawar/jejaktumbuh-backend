/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: konsultasi asinkron dengan dokter (consultations dan consultation_messages).
//
// Alur:
//   1. Orang tua membuka konsultasi untuk anaknya (topik dan pertanyaan). Status terbuka.
//   2. Semua dokter melihat konsultasi terbuka yang belum ditangani (doctor kosong).
//      Balasan pertama seorang dokter membuat konsultasi itu miliknya (status ditangani), lalu
//      dokter lain tidak bisa melihat atau membalasnya lagi.
//   3. Orang tua dan dokter penangan saling mengirim pesan dalam satu utas (consultation_messages).
//   4. Konsultasi ditutup oleh orang tua atau dokter penangan (status ditutup). Setelah ditutup,
//      pesan baru ditolak.
// Pesan tidak bisa diubah atau dihapus; konsultasi tidak bisa dihapus. Hook di akses.js.

const LIHAT_KONSULTASI = "parent = @request.auth.id || (@request.auth.role = 'dokter' && (doctor = '' || doctor = @request.auth.id))";
const LIHAT_PESAN = "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && (consultation.doctor = '' || consultation.doctor = @request.auth.id))";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const children = app.findCollectionByNameOrId("children");

  const konsultasi = new Collection({
    type: "base",
    name: "consultations",
    listRule: LIHAT_KONSULTASI,
    viewRule: LIHAT_KONSULTASI,
    createRule: "@request.auth.id != ''",
    updateRule: LIHAT_KONSULTASI,
    deleteRule: null,
    fields: [
      { name: "child", type: "relation", required: true, collectionId: children.id, maxSelect: 1, cascadeDelete: true },
      { name: "parent", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "doctor", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "topic", type: "text", required: true, min: 3, max: 100 },
      { name: "question", type: "text", required: true, min: 3, max: 2000 },
      { name: "status", type: "select", required: true, maxSelect: 1, values: ["terbuka", "ditangani", "ditutup"] },
      { name: "closed_at", type: "date" },
      // Diisi hook
      { name: "child_name", type: "text", max: 100 },
      { name: "doctor_name", type: "text", max: 100 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(konsultasi);

  const pesan = new Collection({
    type: "base",
    name: "consultation_messages",
    listRule: LIHAT_PESAN,
    viewRule: LIHAT_PESAN,
    createRule: "@request.auth.id != ''",
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "consultation", type: "relation", required: true, collectionId: konsultasi.id, maxSelect: 1, cascadeDelete: true },
      { name: "body", type: "text", required: true, min: 1, max: 2000 },
      // Diisi hook
      { name: "sender", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "sender_role", type: "select", required: true, maxSelect: 1, values: ["orang_tua", "dokter"] },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_consultation_messages_consultation ON consultation_messages (consultation)"],
  });
  app.save(pesan);
}, (app) => {
  for (const name of ["consultation_messages", "consultations"]) {
    try {
      app.delete(app.findCollectionByNameOrId(name));
    } catch (_) {}
  }
});
