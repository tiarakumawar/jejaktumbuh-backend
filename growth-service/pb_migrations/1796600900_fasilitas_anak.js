/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: fasilitas kesehatan tempat anak terdaftar (misalnya puskesmas).
//
// Field baru di children:
//   facility_id    ID fasilitas di recommendation-service (opsional). Disimpan sebagai teks karena
//                  fasilitas ada di database service lain, jadi tidak bisa memakai relasi PocketBase.
//                  Hook isiFasilitasAnak di akses.js mengecek ID ini ke recommendation-service.
//   facility_name  salinan nama fasilitas, diisi hook (tidak bisa diisi pengguna)
//
// Aturan akses tidak berubah: profil anak tetap hanya bisa dilihat dan diubah orang tua pemiliknya.
// Hanya akun orang_tua yang boleh membuat profil anak; ini dijaga hook (wajibPeran di akses.js)
// supaya petugas atau dokter mendapat 403 dengan pesan jelas. Kalau dijaga createRule, PocketBase
// membalas 400 "Failed to create record." karena rule dicek sebelum hook.

migrate((app) => {
  const c = app.findCollectionByNameOrId("children");
  c.fields.add(new TextField({ name: "facility_id", max: 15, pattern: "^[a-z0-9]*$" }));
  c.fields.add(new TextField({ name: "facility_name", max: 150 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("children");
  c.fields.removeByName("facility_id");
  c.fields.removeByName("facility_name");
  app.save(c);
});
