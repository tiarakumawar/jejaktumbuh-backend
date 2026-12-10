/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: peran pengguna dan data profil.
//
// Field baru di users:
//   role         orang_tua (bawaan), petugas, atau dokter. Pendaftaran lewat aplikasi selalu
//                orang_tua (dipaksa hook di akses.js). Akun petugas/dokter dibuat admin.
//   facility_id  ID fasilitas di recommendation-service (teks, karena beda database).
//                Hanya untuk petugas; nilainya ID tetap dari migrasi 1796600700_id_tetap_fasilitas.js.
//   phone        nomor telepon (opsional)
//   address      alamat rumah (opsional), dipakai sebagai alamat bawaan home service
//
// updateRule users tetap bawaan PocketBase (id = @request.auth.id). Larangan mengubah role dan
// facility_id dijaga hook cekUbahAkun di akses.js, yang membalas 403 dengan pesan jelas.
// (Kalau larangan ditaruh di updateRule, PocketBase membalas 404 tanpa penjelasan, karena rule
// dicek sebelum hook berjalan.)
//
// Akun lama diisi role orang_tua. Dua akun demo dibuat (data contoh, bukan orang sungguhan):
//   petugas.dago@jejaktumbuh.id / petugas12345  petugas UPTD Puskesmas Dago
//   dokter@jejaktumbuh.id       / dokter12345   dokter
// Kalau akun demo sudah ada, kata sandinya tidak diubah; hanya nama, role, dan fasilitasnya.

const AKUN_DEMO = [
  { email: "petugas.dago@jejaktumbuh.id", password: "petugas12345", name: "Petugas Demo Puskesmas Dago", role: "petugas", facility_id: "fspkmdago000001" },
  { email: "dokter@jejaktumbuh.id", password: "dokter12345", name: "dr. Demo JejakTumbuh", role: "dokter", facility_id: "" },
];

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new SelectField({ name: "role", required: true, maxSelect: 1, values: ["orang_tua", "petugas", "dokter"] }));
  users.fields.add(new TextField({ name: "facility_id", max: 15, pattern: "^[a-z0-9]*$" }));
  users.fields.add(new TextField({ name: "phone", max: 20, pattern: "^[0-9+() -]*$" }));
  users.fields.add(new TextField({ name: "address", max: 300 }));
  app.save(users);

  // Semua akun yang sudah ada adalah akun orang tua.
  for (const r of app.findRecordsByFilter("users", "role = ''", "", 0, 0)) {
    r.set("role", "orang_tua");
    app.save(r);
  }

  for (const d of AKUN_DEMO) {
    let u;
    try {
      u = app.findAuthRecordByEmail("users", d.email);
    } catch (_) {
      u = new Record(users);
      u.setEmail(d.email);
      u.setPassword(d.password);
    }
    u.set("name", d.name);
    u.set("role", d.role);
    u.set("facility_id", d.facility_id);
    app.save(u);
  }
}, (app) => {
  for (const d of AKUN_DEMO) {
    try {
      app.delete(app.findAuthRecordByEmail("users", d.email));
    } catch (_) {}
  }
  const users = app.findCollectionByNameOrId("users");
  for (const n of ["role", "facility_id", "phone", "address"]) users.fields.removeByName(n);
  app.save(users);
});
