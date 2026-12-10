/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: konsultasi memilih dokter sejak awal.
//
// Orang tua memilih dokter (doctor) yang menerima konsultasi saat membuka konsultasi. Hanya dokter
// itu yang melihat dan membalas. Konsep konsultasi terbuka yang bisa diambil dokter mana pun dihapus.
// Status: terbuka -> ditangani (balasan pertama dokter itu) -> ditutup.
//
// Field baru consultations.catatan_sistem: keterangan perubahan oleh sistem.
// Data lama: konsultasi terbuka tanpa dokter ditutup sistem (closed_at diisi, alasan di
// catatan_sistem). Konsultasi yang sudah punya dokter tidak berubah.
//
// down: konsultasi yang ditutup sistem dibuka lagi, rule dikembalikan ke rule migrasi
// 1796601300_matriks_akses.js, dan catatan_sistem dihapus.

const CATATAN = "Ditutup sistem: konsultasi lama tanpa dokter. Silakan buka lagi dan pilih dokter.";
const KONSUL_LAMA = "parent = @request.auth.id || (@request.auth.role = 'dokter' && ((status = 'terbuka' && doctor = '') || doctor = @request.auth.id))";
const PESAN_LAMA = "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && ((consultation.status = 'terbuka' && consultation.doctor = '') || consultation.doctor = @request.auth.id))";
const KONSUL_BARU = "parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && doctor = @request.auth.id)";
const PESAN_BARU = "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && consultation.doctor = @request.auth.id)";

migrate((app) => {
  const k = app.findCollectionByNameOrId("consultations");
  k.fields.add(new TextField({ name: "catatan_sistem", max: 300 }));
  k.listRule = KONSUL_BARU;
  k.viewRule = KONSUL_BARU;
  k.updateRule = KONSUL_BARU;
  app.save(k);

  const p = app.findCollectionByNameOrId("consultation_messages");
  p.listRule = PESAN_BARU;
  p.viewRule = PESAN_BARU;
  app.save(p);

  const kini = new Date().toISOString().replace("T", " ");
  for (const r of app.findRecordsByFilter("consultations", "status = 'terbuka' && doctor = ''", "", 0, 0)) {
    r.set("status", "ditutup");
    r.set("closed_at", kini);
    r.set("catatan_sistem", CATATAN);
    app.saveNoValidate(r);
  }
}, (app) => {
  for (const r of app.findRecordsByFilter("consultations", "catatan_sistem = {:c}", "", 0, 0, { c: CATATAN })) {
    r.set("status", "terbuka");
    r.set("closed_at", "");
    app.saveNoValidate(r);
  }
  const k = app.findCollectionByNameOrId("consultations");
  k.fields.removeByName("catatan_sistem");
  k.listRule = KONSUL_LAMA;
  k.viewRule = KONSUL_LAMA;
  k.updateRule = KONSUL_LAMA;
  app.save(k);
  const p = app.findCollectionByNameOrId("consultation_messages");
  p.listRule = PESAN_LAMA;
  p.viewRule = PESAN_LAMA;
  app.save(p);
});
