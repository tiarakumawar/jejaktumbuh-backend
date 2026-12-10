/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: riwayat jajan anak (snack_logs) dari hasil CekJajan (Kelompok MandaBita).
//
// Satu catatan = satu jajanan yang dimakan anak pada satu tanggal:
//   child, eaten_at             anak dan tanggal makan
//   name                        nama jajanan
//   serving_size, serving_unit  takaran saji dan satuannya (g atau ml), sama dengan di label gizi
//   portions                    jumlah porsi (takaran saji) yang dimakan, boleh pecahan, harus > 0
//   gula_g, natrium_mg, lemak_g angka gizi PER TAKARAN SAJI, sama dengan yang dikirim ke CekJajan
//   cekjajan_result             respons CekJajan apa adanya (JSON)
//   nutri_level, ringkasan      field ringkas dari respons CekJajan
//   source                      selalu "CekJajan (MandaBita)" (diisi hook)
//   parent                      orang tua pemilik (diisi hook)
// Validasi angka (tidak negatif, porsi > 0) ada di jajan.js dan dijalankan hook.
//
// Akses (matriks akses): orang tua pemilik anak bisa CRUD; dokter yang terkait anak (pesanan home
// service yang ia terima atau konsultasi yang ia tangani) hanya bisa membaca; petugas dan akun lain
// tidak bisa melihat (404). Peran dan kepemilikan untuk tambah/ubah/hapus dijaga hook (403).

const LIHAT = "child.parent = @request.auth.id || (@request.auth.role = 'dokter' && (child.home_visits_via_child.doctor ?= @request.auth.id || child.consultations_via_child.doctor ?= @request.auth.id))";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const children = app.findCollectionByNameOrId("children");

  const c = new Collection({
    type: "base",
    name: "snack_logs",
    listRule: LIHAT,
    viewRule: LIHAT,
    createRule: "@request.auth.id != ''",
    updateRule: LIHAT,
    deleteRule: LIHAT,
    fields: [
      { name: "child", type: "relation", required: true, collectionId: children.id, maxSelect: 1, cascadeDelete: true },
      { name: "parent", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "eaten_at", type: "date", required: true },
      { name: "name", type: "text", required: true, min: 1, max: 100 },
      { name: "serving_size", type: "number", min: 0 },
      { name: "serving_unit", type: "select", required: true, maxSelect: 1, values: ["g", "ml"] },
      { name: "portions", type: "number", min: 0 },
      { name: "gula_g", type: "number", min: 0 },
      { name: "natrium_mg", type: "number", min: 0 },
      { name: "lemak_g", type: "number", min: 0 },
      { name: "cekjajan_result", type: "json", maxSize: 20000 },
      { name: "nutri_level", type: "text", max: 20 },
      { name: "ringkasan", type: "text", max: 1000 },
      { name: "source", type: "text", max: 50 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_snack_logs_child_eaten ON snack_logs (child, eaten_at)"],
  });
  app.save(c);
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("snack_logs"));
  } catch (_) {}
});
