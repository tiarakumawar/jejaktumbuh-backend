/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: pendaftaran dengan pilihan peran dan verifikasi admin.
//
// Field baru di users:
//   status_akun        aktif, menunggu_verifikasi, atau ditolak. Orang tua yang mendaftar langsung
//                      aktif; dokter dan petugas menunggu verifikasi admin (diatur hook siapkanAkunBaru
//                      di akses.js). Hanya admin (superuser lewat dashboard) yang bisa mengubahnya.
//   alasan_penolakan   wajib diisi admin saat menolak akun; ditampilkan ke pemilik akun.
//   Profil publik dokter (hanya untuk role dokter, diisi saat daftar dan bisa diubah dokter sendiri):
//   spesialisasi, keterangan, area_layanan (kecamatan atau kota), biaya_home_service (rupiah),
//   terima_konsultasi, terima_home_service.
//
// Semua akun yang sudah ada (termasuk akun demo petugas dan dokter, yang dulu dibuat admin)
// dijadikan aktif.
// down menghapus field-field ini.

const BIDANG = ["status_akun", "alasan_penolakan", "spesialisasi", "keterangan", "area_layanan",
  "biaya_home_service", "terima_konsultasi", "terima_home_service"];

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new SelectField({ name: "status_akun", required: true, maxSelect: 1, values: ["aktif", "menunggu_verifikasi", "ditolak"] }));
  users.fields.add(new TextField({ name: "alasan_penolakan", max: 300 }));
  users.fields.add(new TextField({ name: "spesialisasi", max: 100 }));
  users.fields.add(new TextField({ name: "keterangan", max: 500 }));
  users.fields.add(new TextField({ name: "area_layanan", max: 200 }));
  users.fields.add(new NumberField({ name: "biaya_home_service", min: 0, onlyInt: true }));
  users.fields.add(new BoolField({ name: "terima_konsultasi" }));
  users.fields.add(new BoolField({ name: "terima_home_service" }));
  app.save(users);

  for (const r of app.findRecordsByFilter("users", "status_akun = ''", "", 0, 0)) {
    r.set("status_akun", "aktif");
    app.saveNoValidate(r);
  }
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  for (const n of BIDANG) users.fields.removeByName(n);
  app.save(users);
});
