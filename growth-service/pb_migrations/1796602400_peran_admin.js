/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: peran admin dengan cakupan terbatas (kontrak 1.5.0).
//
// users.role mendapat nilai baru "admin". Pendaftaran lewat aplikasi dengan role admin ditolak
// (aturPendaftaran di aturan.js); akun admin hanya dibuat superuser lewat dashboard PocketBase.
// Hak admin (route di ringkasan_db.js, lewat gateway /api/admin/...):
//   - melihat daftar akun dokter dan petugas, disaring per status_akun;
//   - mengubah status_akun dokter dan petugas ke aktif atau ditolak (alasan wajib kalau ditolak);
//   - membaca angka ringkasan (tanpa data pribadi).
// Rule collection tidak diubah: tidak ada rule yang memberi akses ke role admin, jadi admin tidak
// bisa membaca record mentah anak, pengukuran, konsultasi, atau pesanan. (Mulai kontrak 1.6.0 admin
// memantau aktivitas tanpa data kesehatan lewat route /api/admin/pantau/*; migrasi ini tidak berubah.)
//
// Akun contoh (data contoh, bukan orang sungguhan):
//   admin.demo@jejaktumbuh.id / admin12345  role admin, status aktif
// Kalau akun sudah ada, kata sandinya tidak diubah.
//
// down: semua akun role admin dihapus (termasuk akun contoh), lalu nilai admin dihapus dari
// users.role. Akun admin tidak bisa dipertahankan tanpa nilai role itu, dan sengaja tidak diubah
// menjadi peran lain supaya tidak ada yang mendapat hak orang tua, dokter, atau petugas.

const EMAIL_DEMO = "admin.demo@jejaktumbuh.id";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const role = users.fields.getByName("role");
  if (!role.values.includes("admin")) role.values = role.values.concat(["admin"]);
  app.save(users);

  let u;
  try {
    u = app.findAuthRecordByEmail("users", EMAIL_DEMO);
  } catch (_) {
    u = new Record(users);
    u.setEmail(EMAIL_DEMO);
    u.setPassword("admin12345");
  }
  u.set("name", "Admin Demo JejakTumbuh (data contoh)");
  u.set("role", "admin");
  u.set("status_akun", "aktif");
  u.set("alasan_penolakan", "");
  u.set("facility_id", "");
  app.save(u);
}, (app) => {
  for (const r of app.findRecordsByFilter("users", "role = 'admin'", "", 0, 0)) app.delete(r);
  const users = app.findCollectionByNameOrId("users");
  const role = users.fields.getByName("role");
  role.values = role.values.filter((v) => v !== "admin");
  app.save(users);
});
