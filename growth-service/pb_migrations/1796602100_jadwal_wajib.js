/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: jadwal pemeriksaan wajib bulanan dan sumber pengukuran.
//
// appointments, field baru:
//   jenis                 wajib (dari sistem/cron atau petugas) atau tambahan (dari orang tua)
//   dibuat_oleh           sistem, petugas, atau orang_tua
//   bulan_wajib           bulan WIB "YYYY-MM" yang dicakup jadwal wajib (kosong untuk tambahan)
//   konfirmasi_orang_tua  belum atau hadir (hanya jadwal wajib)
//   status baru           selesai_mandiri (orang tua mengirim hasil ukur mandiri)
//   Indeks unik: satu jadwal wajib per anak, per fasilitas, per bulan.
//   Rule lihat/ubah: petugas harus aktif (status_akun).
// measurements, field baru:
//   sumber       faskes (petugas lewat jadwal), mandiri (ukur mandiri untuk jadwal wajib),
//                catatan_orang_tua (pengukuran bebas orang tua). Diisi hook.
//   appointment  jadwal yang terhubung (opsional, satu jadwal satu pengukuran)
//   Rule lihat: petugas aktif juga membaca pengukuran yang terhubung ke jadwal di fasilitasnya
//   (termasuk hasil ukur mandiri). Menambah: hook (orang tua atau petugas lewat jadwal).
//
// Data lama: semua jadwal menjadi tambahan (dibuat orang tua), semua pengukuran catatan_orang_tua.
// down: jadwal selesai_mandiri menjadi selesai, field dan indeks baru dihapus, rule dikembalikan.

const LIHAT_JADWAL_LAMA = "child.parent = @request.auth.id || (@request.auth.role = 'petugas' && facility_id = @request.auth.facility_id)";
const LIHAT_JADWAL_BARU = "child.parent = @request.auth.id || (@request.auth.role = 'petugas' && @request.auth.status_akun = 'aktif' && facility_id = @request.auth.facility_id)";
const LIHAT_UKUR_LAMA = "child.parent = @request.auth.id || (@request.auth.role = 'dokter' && (child.home_visits_via_child.doctor ?= @request.auth.id || child.consultations_via_child.doctor ?= @request.auth.id))";
const LIHAT_UKUR_BARU = "child.parent = @request.auth.id || " +
  "(@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && (child.home_visits_via_child.doctor ?= @request.auth.id || child.consultations_via_child.doctor ?= @request.auth.id)) || " +
  "(@request.auth.role = 'petugas' && @request.auth.status_akun = 'aktif' && appointment.facility_id = @request.auth.facility_id)";
const STATUS_LAMA = ["menunggu", "dikonfirmasi", "ditolak", "selesai", "dibatalkan"];

function ruleJadwal(c, lihat) {
  c.listRule = lihat;
  c.viewRule = lihat;
  c.updateRule = lihat;
}
function ruleUkur(c, lihat) {
  c.listRule = lihat;
  c.viewRule = lihat;
  c.updateRule = lihat;
  c.deleteRule = lihat;
}

migrate((app) => {
  const jadwal = app.findCollectionByNameOrId("appointments");
  jadwal.fields.getByName("status").values = STATUS_LAMA.concat(["selesai_mandiri"]);
  jadwal.fields.add(new SelectField({ name: "jenis", maxSelect: 1, values: ["wajib", "tambahan"] }));
  jadwal.fields.add(new SelectField({ name: "dibuat_oleh", maxSelect: 1, values: ["sistem", "petugas", "orang_tua"] }));
  jadwal.fields.add(new TextField({ name: "bulan_wajib", max: 7, pattern: "^([0-9]{4}-[0-9]{2})?$" }));
  jadwal.fields.add(new SelectField({ name: "konfirmasi_orang_tua", maxSelect: 1, values: ["belum", "hadir"] }));
  jadwal.addIndex("idx_appointments_wajib_bulan", true, "child, facility_id, bulan_wajib", "jenis = 'wajib'");
  ruleJadwal(jadwal, LIHAT_JADWAL_BARU);
  app.save(jadwal);
  for (const r of app.findRecordsByFilter("appointments", "jenis = ''", "", 0, 0)) {
    r.set("jenis", "tambahan");
    r.set("dibuat_oleh", "orang_tua");
    app.saveNoValidate(r);
  }

  const ukur = app.findCollectionByNameOrId("measurements");
  ukur.fields.add(new SelectField({ name: "sumber", maxSelect: 1, values: ["faskes", "mandiri", "catatan_orang_tua"] }));
  ukur.fields.add(new RelationField({ name: "appointment", collectionId: jadwal.id, maxSelect: 1, cascadeDelete: false }));
  ukur.addIndex("idx_measurements_appointment", true, "appointment", "appointment != ''");
  ruleUkur(ukur, LIHAT_UKUR_BARU);
  app.save(ukur);
  for (const r of app.findRecordsByFilter("measurements", "sumber = ''", "", 0, 0)) {
    r.set("sumber", "catatan_orang_tua");
    app.saveNoValidate(r);
  }
}, (app) => {
  const ukur = app.findCollectionByNameOrId("measurements");
  ukur.removeIndex("idx_measurements_appointment");
  ukur.fields.removeByName("sumber");
  ukur.fields.removeByName("appointment");
  ruleUkur(ukur, LIHAT_UKUR_LAMA);
  app.save(ukur);

  for (const r of app.findRecordsByFilter("appointments", "status = 'selesai_mandiri'", "", 0, 0)) {
    r.set("status", "selesai");
    app.saveNoValidate(r);
  }
  const jadwal = app.findCollectionByNameOrId("appointments");
  jadwal.removeIndex("idx_appointments_wajib_bulan");
  for (const n of ["jenis", "dibuat_oleh", "bulan_wajib", "konfirmasi_orang_tua"]) jadwal.fields.removeByName(n);
  jadwal.fields.getByName("status").values = STATUS_LAMA;
  ruleJadwal(jadwal, LIHAT_JADWAL_LAMA);
  app.save(jadwal);
});
