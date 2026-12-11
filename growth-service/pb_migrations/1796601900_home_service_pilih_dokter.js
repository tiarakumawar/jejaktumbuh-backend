/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: home service memilih dokter sejak awal.
//
// Alur baru:
//   1. Orang tua memilih dokter (assigned_doctor, field dari migrasi 1796601800_profil_dokter.js)
//      dan slot dari jadwal praktiknya. Biaya (fee) diambil otomatis dari profil dokter saat pesanan
//      dibuat; dokter tidak lagi mengisi biaya saat menerima.
//   2. Hanya dokter yang dipilih yang melihat pesanan dan menerima atau menolaknya.
//      doctor tetap berarti dokter yang sudah menerima (akses ke data anak dan alamat lengkap).
//   3. Pembayaran tetap simulasi, setelah diterima.
//
// Data lama:
//   - pesanan dengan doctor terisi: assigned_doctor = doctor;
//   - pesanan ditolak dengan rejected_by terisi: assigned_doctor = rejected_by;
//   - pesanan menunggu tanpa dokter: dibatalkan sistem dengan catatan di status_note.
//
// down: pesanan yang dibatalkan sistem dikembalikan ke menunggu, rule dikembalikan ke rule migrasi
// 1796601300_matriks_akses.js. assigned_doctor dihapus oleh down migrasi 1796601800.

const CATATAN_BATAL = "Dibatalkan sistem: pesanan lama tanpa dokter. Silakan pesan lagi dan pilih dokter.";
const LIHAT_LAMA = "parent = @request.auth.id || (@request.auth.role = 'dokter' && (status = 'menunggu' || doctor = @request.auth.id || rejected_by = @request.auth.id))";
const LIHAT_BARU = "parent = @request.auth.id || (@request.auth.role = 'dokter' && @request.auth.status_akun = 'aktif' && assigned_doctor = @request.auth.id)";

function terapkan(c, lihat) {
  c.listRule = lihat;
  c.viewRule = lihat;
  c.updateRule = lihat;
}

migrate((app) => {
  const c = app.findCollectionByNameOrId("home_visits");
  terapkan(c, LIHAT_BARU);
  app.save(c);

  for (const r of app.findRecordsByFilter("home_visits", "assigned_doctor = ''", "", 0, 0)) {
    const dokter = r.getString("doctor") || r.getString("rejected_by");
    if (dokter) {
      r.set("assigned_doctor", dokter);
    } else if (r.getString("status") === "menunggu") {
      r.set("status", "dibatalkan");
      r.set("status_note", CATATAN_BATAL);
    } else {
      continue;
    }
    app.saveNoValidate(r);
  }
}, (app) => {
  for (const r of app.findRecordsByFilter("home_visits", "status = 'dibatalkan' && status_note = {:n}", "", 0, 0, { n: CATATAN_BATAL })) {
    r.set("status", "menunggu");
    r.set("status_note", "");
    app.saveNoValidate(r);
  }
  const c = app.findCollectionByNameOrId("home_visits");
  terapkan(c, LIHAT_LAMA);
  app.save(c);
});
