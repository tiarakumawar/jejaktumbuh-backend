/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: home service (home_visits), dokter datang ke rumah.
//
// Alur:
//   1. Orang tua memesan untuk anaknya: alamat, waktu, keluhan. Status menunggu, belum_bayar.
//   2. Semua dokter melihat pesanan yang belum ditangani (doctor kosong). Dokter pertama yang
//      menerima mengisi biaya, lalu pesanan menjadi miliknya (status diterima). Dokter juga bisa
//      menolak (status ditolak).
//   3. Orang tua membayar (SIMULASI): memilih metode, status pembayaran menjadi lunas, waktu bayar
//      diisi server. Tidak ada payment gateway; tidak ada nomor kartu atau rekening yang disimpan.
//   4. Dokter menandai selesai. Orang tua bisa membatalkan selama status menunggu atau diterima
//      dan belum dibayar.
// Aturan perpindahan status dan pembayaran ada di aturan.js; hook-nya di akses.js.
// Pesanan tidak bisa dihapus siapa pun supaya riwayatnya tetap ada.

const LIHAT = "parent = @request.auth.id || (@request.auth.role = 'dokter' && (doctor = '' || doctor = @request.auth.id))";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const children = app.findCollectionByNameOrId("children");

  const c = new Collection({
    type: "base",
    name: "home_visits",
    listRule: LIHAT,
    viewRule: LIHAT,
    createRule: "@request.auth.id != ''",
    updateRule: LIHAT,
    deleteRule: null,
    fields: [
      { name: "child", type: "relation", required: true, collectionId: children.id, maxSelect: 1, cascadeDelete: true },
      { name: "parent", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "doctor", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "address", type: "text", required: true, min: 5, max: 300 },
      { name: "scheduled_at", type: "date", required: true },
      { name: "complaint", type: "text", required: true, min: 3, max: 1000 },
      {
        name: "status", type: "select", required: true, maxSelect: 1,
        values: ["menunggu", "diterima", "ditolak", "selesai", "dibatalkan"],
      },
      { name: "status_note", type: "text", max: 300 },
      // Pembayaran simulasi. Biaya dalam rupiah, diisi dokter saat menerima pesanan.
      { name: "fee", type: "number", min: 0, onlyInt: true },
      { name: "payment_method", type: "select", maxSelect: 1, values: ["transfer_bank", "e_wallet", "tunai"] },
      { name: "payment_status", type: "select", required: true, maxSelect: 1, values: ["belum_bayar", "lunas"] },
      { name: "paid_at", type: "date" },
      // Diisi hook
      { name: "child_name", type: "text", max: 100 },
      { name: "doctor_name", type: "text", max: 100 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(c);
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("home_visits"));
  } catch (_) {}
});
