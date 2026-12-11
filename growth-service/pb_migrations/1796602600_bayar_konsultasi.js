/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: pembayaran simulasi konsultasi (kontrak 1.5.1), mengikuti pola home_visits.
//
// Field baru di consultations (semua diisi atau dijaga hook di akses.js):
//   fee             rupiah, dari biaya_konsultasi dokter saat konsultasi dibuat; 0 = biaya belum
//                   dicantumkan (konsultasi langsung terbuka, tidak ada pembayaran)
//   payment_status  belum_bayar atau lunas; kosong untuk konsultasi tanpa biaya
//   payment_method  transfer_bank, e_wallet, atau tunai (sama dengan home_visits)
//   paid_at         diisi server saat lunas
// Status baru:
//   menunggu_bayar  konsultasi berbiaya yang belum dibayar. Dokter tidak melihatnya, tidak
//                   dihitung di /ringkasan-saya dokter, dan orang tua belum bisa mengirim pesan.
//                   Setelah lunas, server mengubahnya menjadi terbuka.
//   dibatalkan      dibatalkan orang tua selama menunggu_bayar (tetap tidak terlihat oleh dokter).
// Rule lihat/ubah konsultasi dan pesan untuk dokter ditambah syarat status bukan menunggu_bayar
// atau dibatalkan.
//
// Data lama: fee 0 dan payment_status kosong (tidak perlu bayar), jadi tidak hilang dari dokter.
//
// down: konsultasi menunggu_bayar dan dibatalkan ditutup sistem (status ditutup dengan
// catatan_sistem), status dan field pembayaran dihapus, rule dikembalikan ke rule migrasi
// 1796602000_konsultasi_pilih_dokter.js.

const KONSUL_LAMA = "parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && doctor = @request.auth.id)";
const PESAN_LAMA = "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && consultation.doctor = @request.auth.id)";
const KONSUL_BARU = "parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && doctor = @request.auth.id && status != 'menunggu_bayar' && status != 'dibatalkan')";
const PESAN_BARU = "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && consultation.doctor = @request.auth.id && consultation.status != 'menunggu_bayar' && consultation.status != 'dibatalkan')";
const STATUS_LAMA = ["terbuka", "ditangani", "ditutup"];
const BIDANG = ["fee", "payment_status", "payment_method", "paid_at"];
const CATATAN_DOWN = "Ditutup sistem: fitur pembayaran konsultasi dicabut sebelum konsultasi ini dibayar.";

migrate((app) => {
  const k = app.findCollectionByNameOrId("consultations");
  k.fields.getByName("status").values = ["menunggu_bayar"].concat(STATUS_LAMA, ["dibatalkan"]);
  k.fields.add(new NumberField({ name: "fee", min: 0, onlyInt: true }));
  k.fields.add(new SelectField({ name: "payment_status", maxSelect: 1, values: ["belum_bayar", "lunas"] }));
  k.fields.add(new SelectField({ name: "payment_method", maxSelect: 1, values: ["transfer_bank", "e_wallet", "tunai"] }));
  k.fields.add(new DateField({ name: "paid_at" }));
  k.listRule = KONSUL_BARU;
  k.viewRule = KONSUL_BARU;
  k.updateRule = KONSUL_BARU;
  app.save(k);

  // Data lama dianggap tidak perlu bayar (nilai bawaan kolom baru sudah 0 dan kosong; ditulis
  // eksplisit supaya jelas).
  app.db().newQuery("UPDATE consultations SET fee = 0, payment_status = '', payment_method = '', paid_at = ''").execute();

  const p = app.findCollectionByNameOrId("consultation_messages");
  p.listRule = PESAN_BARU;
  p.viewRule = PESAN_BARU;
  app.save(p);
}, (app) => {
  const kini = new Date().toISOString().replace("T", " ");
  for (const r of app.findRecordsByFilter("consultations", "status = 'menunggu_bayar' || status = 'dibatalkan'", "", 0, 0)) {
    r.set("status", "ditutup");
    r.set("closed_at", kini);
    r.set("catatan_sistem", CATATAN_DOWN);
    app.saveNoValidate(r);
  }
  const k = app.findCollectionByNameOrId("consultations");
  k.fields.getByName("status").values = STATUS_LAMA;
  for (const n of BIDANG) k.fields.removeByName(n);
  k.listRule = KONSUL_LAMA;
  k.viewRule = KONSUL_LAMA;
  k.updateRule = KONSUL_LAMA;
  app.save(k);

  const p = app.findCollectionByNameOrId("consultation_messages");
  p.listRule = PESAN_LAMA;
  p.viewRule = PESAN_LAMA;
  app.save(p);
});
