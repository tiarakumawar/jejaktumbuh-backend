/// <reference path="../pb_data/types.d.ts" />
// Hook growth-service: setiap kali data pengukuran dibuat atau diubah,
// cek isinya lalu hitung usia, z-score, dan status gizi secara otomatis.
// Catatan: kode di dalam handler PocketBase berjalan terpisah, jadi semua
// require() harus ditulis DI DALAM handler.

onRecordCreateRequest((e) => {
  const { hitung } = require(`${__hooks}/handler.js`);
  hitung(e);
  e.next();
}, "measurements");

onRecordUpdateRequest((e) => {
  const { hitung } = require(`${__hooks}/handler.js`);
  hitung(e);
  e.next();
}, "measurements");

// Pemilik profil anak selalu diisi otomatis dengan akun yang sedang login,
// supaya orang tua tidak bisa membuat profil atas nama akun lain.
// Tanggal lahir dicek: tidak di masa depan dan usia anak maksimal 228 bulan.
onRecordCreateRequest((e) => {
  if (e.auth && e.auth.collection().name === "users") {
    e.record.set("parent", e.auth.id);
  }
  const { cekAnak } = require(`${__hooks}/handler.js`);
  cekAnak(e, false);
  e.next();
}, "children");

onRecordUpdateRequest((e) => {
  const { cekAnak } = require(`${__hooks}/handler.js`);
  cekAnak(e, true);
  e.next();
}, "children");
