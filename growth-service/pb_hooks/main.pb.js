/// <reference path="../pb_data/types.d.ts" />
// Hook growth-service: setiap kali data pengukuran dibuat atau diubah,
// cek isinya lalu hitung usia, z-score, dan status gizi secara otomatis.
// Catatan: kode di dalam handler PocketBase berjalan terpisah, jadi semua
// require() harus ditulis DI DALAM handler.

// Hanya orang tua pemilik anak yang boleh menambah, mengubah, atau menghapus pengukuran.
// Dokter yang terkait anak hanya bisa membaca (rule collection), jadi perubahan darinya dibalas 403.
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).cekAnakCatatan(e, false, "menambah pengukuran");
  const { hitung } = require(`${__hooks}/handler.js`);
  hitung(e);
  e.next();
}, "measurements");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekAnakCatatan(e, true, "mengubah pengukuran");
  const { hitung } = require(`${__hooks}/handler.js`);
  hitung(e);
  e.next();
}, "measurements");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "menghapus pengukuran");
  e.next();
}, "measurements");

// Pemilik profil anak selalu diisi otomatis dengan akun yang sedang login,
// supaya orang tua tidak bisa membuat profil atas nama akun lain.
// Tanggal lahir dicek: tidak di masa depan dan usia anak maksimal 228 bulan.
// Fasilitas tempat anak terdaftar (facility_id) dicek ke recommendation-service.
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPeran(e, ["orang_tua"], "membuat profil anak");
  if (e.auth?.collection().name === "users") {
    e.record.set("parent", e.auth.id);
  }
  const { cekAnak } = require(`${__hooks}/handler.js`);
  cekAnak(e, false);
  require(`${__hooks}/akses.js`).isiFasilitasAnak(e, false);
  e.next();
}, "children");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "mengubah profil anak");
  const { cekAnak } = require(`${__hooks}/handler.js`);
  cekAnak(e, true);
  require(`${__hooks}/akses.js`).isiFasilitasAnak(e, true);
  e.next();
}, "children");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "menghapus profil anak");
  e.next();
}, "children");

// Petugas hanya melihat data dasar anak (nama, jenis kelamin, usia, pengukuran terakhir).
onRecordEnrich((e) => {
  require(`${__hooks}/akses.js`).sembunyikanBidang(e, "children");
  e.next();
}, "children");

// ---- Peran pengguna (orang_tua, petugas, dokter) ----
// Pendaftaran lewat aplikasi selalu menjadi orang_tua. Role dan facility_id hanya bisa
// diubah admin; pemilik akun boleh mengubah nama, telepon, alamat, dan kata sandi.
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanAkunBaru(e);
  e.next();
}, "users");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahAkun(e);
  e.next();
}, "users");

// ---- Layanan fasilitas: dikelola petugas fasilitas itu, dibaca semua orang ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanLayanan(e);
  e.next();
}, "facility_services");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahLayanan(e);
  e.next();
}, "facility_services");

// ---- Jadwal pemeriksaan: dibuat orang tua, dikonfirmasi petugas fasilitas ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanJadwal(e);
  e.next();
}, "appointments");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahJadwal(e);
  e.next();
}, "appointments");

// ---- Home service: dipesan orang tua, diterima/ditolak/diselesaikan dokter, bayar simulasi ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanKunjungan(e);
  e.next();
}, "home_visits");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahKunjungan(e);
  e.next();
}, "home_visits");

// Alamat lengkap disembunyikan dari dokter sampai ia menerima pesanan (alamat kasar tetap terlihat).
onRecordEnrich((e) => {
  require(`${__hooks}/akses.js`).sembunyikanBidang(e, "home_visits");
  e.next();
}, "home_visits");

// ---- Konsultasi asinkron: dibuka orang tua, dibalas dokter dalam satu utas ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanKonsultasi(e);
  e.next();
}, "consultations");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahKonsultasi(e);
  e.next();
}, "consultations");

onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanPesan(e);
  e.next();
}, "consultation_messages");

// ---- Riwayat jajan dari CekJajan (MandaBita) ----
// Dicatat dan diubah hanya oleh orang tua pemilik anak; dokter terkait hanya membaca (rule).
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanJajan(e, false);
  e.next();
}, "snack_logs");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanJajan(e, true);
  e.next();
}, "snack_logs");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "menghapus riwayat jajan");
  e.next();
}, "snack_logs");

// Ringkasan gula, natrium, dan lemak dari jajanan satu anak dalam rentang tanggal.
// Lewat gateway: GET /api/snack-summary?child=ID&from=YYYY-MM-DD&to=YYYY-MM-DD
routerAdd("GET", "/api/snack-summary", (e) => {
  return require(`${__hooks}/akses.js`).ringkasanJajan(e);
});
