// Tes aturan peran dan status (aturan.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/aturan.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const a = require("../pb_hooks/aturan.js");

// ---------- Peran dan edit profil ----------

test("akun baru dari aplikasi selalu orang_tua", () => {
  assert.equal(a.peranAkunBaru(), "orang_tua");
  assert.ok(a.PERAN.includes("petugas") && a.PERAN.includes("dokter"));
});

test("pemilik akun boleh mengubah nama, telepon, dan alamat", () => {
  assert.equal(a.cekUbahAkun(["name", "phone", "address"]), null);
  assert.equal(a.cekUbahAkun([]), null);
});

test("pemilik akun tidak boleh mengubah role atau facility_id", () => {
  assert.match(a.cekUbahAkun(["role"]), /role hanya bisa diubah admin/);
  assert.match(a.cekUbahAkun(["name", "facility_id"]), /facility_id/);
  assert.match(a.cekUbahAkun(["role", "facility_id"]), /role dan facility_id/);
});

test("ID tetap fasilitas di migrasi memakai format ID PocketBase (15 huruf kecil/angka)", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const isi = fs.readFileSync(path.join(__dirname, "../../recommendation-service/pb_migrations/1796600700_id_tetap_fasilitas.js"), "utf8");
  const id = [...isi.matchAll(/\["(fs[a-z0-9]+)",/g)].map((m) => m[1]);
  assert.equal(id.length, 12);
  assert.equal(new Set(id).size, 12, "ID tidak boleh ada yang sama");
  for (const x of id) assert.match(x, /^[a-z0-9]{15}$/, x);
  assert.ok(id.includes("fspkmdago000001"));
});

// ---------- Layanan fasilitas dan jadwal pemeriksaan ----------

test("petugas boleh mengubah nama, jadwal, dan biaya layanan, tetapi tidak fasilitasnya", () => {
  assert.equal(a.cekBidangUbah("facility_services", "petugas", ["name", "schedule", "fee"]), null);
  assert.match(a.cekBidangUbah("facility_services", "petugas", ["facility_id"]), /facility_id/);
  assert.match(a.cekBidangUbah("facility_services", "orang_tua", ["name"]), /tidak boleh mengubah data ini/);
});

test("jadwal: alur status petugas yang diizinkan", () => {
  for (const [dari, ke] of [["menunggu", "dikonfirmasi"], ["menunggu", "ditolak"], ["dikonfirmasi", "selesai"], ["dikonfirmasi", "ditolak"]]) {
    assert.equal(a.cekTransisi("appointments", "petugas", dari, ke), null, `${dari} -> ${ke}`);
  }
});

test("jadwal: petugas tidak boleh melompat atau mundur status", () => {
  for (const [dari, ke] of [["menunggu", "selesai"], ["selesai", "menunggu"], ["ditolak", "dikonfirmasi"], ["menunggu", "dibatalkan"], ["dibatalkan", "dikonfirmasi"]]) {
    assert.ok(a.cekTransisi("appointments", "petugas", dari, ke), `${dari} -> ${ke} harus ditolak`);
  }
});

test("jadwal: orang tua hanya boleh membatalkan, sebelum selesai atau ditolak", () => {
  assert.equal(a.cekTransisi("appointments", "orang_tua", "menunggu", "dibatalkan"), null);
  assert.equal(a.cekTransisi("appointments", "orang_tua", "dikonfirmasi", "dibatalkan"), null);
  assert.match(a.cekTransisi("appointments", "orang_tua", "menunggu", "dikonfirmasi"), /orang tua/);
  assert.ok(a.cekTransisi("appointments", "orang_tua", "selesai", "dibatalkan"));
  assert.ok(a.cekTransisi("appointments", "orang_tua", "ditolak", "dibatalkan"));
});

test("jadwal: status yang tidak berubah selalu boleh", () => {
  assert.equal(a.cekTransisi("appointments", "petugas", "dikonfirmasi", "dikonfirmasi"), null);
});

test("jadwal: field yang boleh diubah per peran", () => {
  assert.equal(a.cekBidangUbah("appointments", "orang_tua", ["status"]), null);
  assert.match(a.cekBidangUbah("appointments", "orang_tua", ["scheduled_at"]), /scheduled_at/);
  assert.equal(a.cekBidangUbah("appointments", "petugas", ["status", "status_note"]), null);
  assert.match(a.cekBidangUbah("appointments", "petugas", ["facility_id"]), /facility_id/);
  assert.match(a.cekBidangUbah("appointments", "dokter", ["status"]), /dokter tidak boleh/);
});

test("waktu jadwal harus di masa depan (toleransi 5 menit)", () => {
  const kini = new Date("2026-12-10T10:00:00Z");
  assert.equal(a.cekWaktuMendatang(new Date("2026-12-11T09:00:00Z"), kini), null);
  assert.equal(a.cekWaktuMendatang(new Date("2026-12-10T09:57:00Z"), kini), null);
  assert.match(a.cekWaktuMendatang(new Date("2026-12-09T09:00:00Z"), kini), /masa lalu/);
  assert.match(a.cekWaktuMendatang(new Date("bukan tanggal"), kini), /wajib diisi/);
});

// ---------- Home service dan pembayaran simulasi ----------

const kunjungan = (o) => ({ status: "menunggu", fee: 0, payment_method: "", payment_status: "belum_bayar", ...o });

test("home service: alur status dokter dan orang tua", () => {
  assert.equal(a.cekTransisi("home_visits", "dokter", "menunggu", "diterima"), null);
  assert.equal(a.cekTransisi("home_visits", "dokter", "menunggu", "ditolak"), null);
  assert.equal(a.cekTransisi("home_visits", "dokter", "diterima", "selesai"), null);
  assert.ok(a.cekTransisi("home_visits", "dokter", "menunggu", "selesai"));
  assert.ok(a.cekTransisi("home_visits", "dokter", "selesai", "diterima"));
  // Matriks akses: orang tua hanya bisa membatalkan sebelum pesanan diterima
  assert.match(a.cekTransisi("home_visits", "orang_tua", "diterima", "dibatalkan"), /tidak bisa diubah/);
  assert.ok(a.cekTransisi("home_visits", "orang_tua", "menunggu", "diterima"));
  assert.ok(a.cekTransisi("home_visits", "petugas", "menunggu", "diterima"));
});

test("home service: dokter wajib mengisi biaya saat menerima, dan tidak bisa mengubahnya sesudahnya", () => {
  assert.equal(a.cekBiayaKunjungan(kunjungan(), kunjungan({ status: "diterima", fee: 150000 })), null);
  assert.match(a.cekBiayaKunjungan(kunjungan(), kunjungan({ status: "diterima" })), /Isi biaya/);
  assert.match(a.cekBiayaKunjungan(kunjungan({ status: "diterima", fee: 150000 }), kunjungan({ status: "diterima", fee: 1 })), /saat menerima/);
  assert.equal(a.cekBiayaKunjungan(kunjungan(), kunjungan({ status: "ditolak" })), null);
});

test("home service: orang tua membayar setelah pesanan diterima", () => {
  const lama = kunjungan({ status: "diterima", fee: 150000 });
  assert.equal(a.cekPembayaran("orang_tua", lama, { ...lama, payment_method: "e_wallet", payment_status: "lunas" }), null);
  assert.match(a.cekPembayaran("orang_tua", kunjungan(), kunjungan({ payment_method: "e_wallet", payment_status: "lunas" })), /setelah dokter menerima/);
  assert.match(a.cekPembayaran("orang_tua", lama, { ...lama, payment_status: "lunas" }), /metode pembayaran/);
  assert.match(a.cekPembayaran("orang_tua", lama, { ...lama, payment_method: "tunai" }), /hanya bisa diubah menjadi lunas/);
  assert.match(a.cekPembayaran("dokter", lama, { ...lama, payment_method: "tunai", payment_status: "lunas" }), /Hanya orang tua/);
});

test("home service: pembayaran lunas tidak bisa diubah atau dibatalkan", () => {
  const lunas = kunjungan({ status: "diterima", fee: 150000, payment_method: "transfer_bank", payment_status: "lunas" });
  assert.match(a.cekPembayaran("orang_tua", lunas, { ...lunas, payment_status: "belum_bayar" }), /sudah lunas/);
  assert.match(a.cekPembayaran("orang_tua", lunas, { ...lunas, payment_method: "tunai" }), /sudah lunas/);
  assert.match(a.cekPembayaran("orang_tua", lunas, { ...lunas, status: "dibatalkan" }), /sudah dibayar/);
  assert.equal(a.cekPembayaran("dokter", lunas, { ...lunas, status: "selesai" }), null);
});

test("home service: field yang boleh diubah per peran", () => {
  assert.equal(a.cekBidangUbah("home_visits", "orang_tua", ["payment_method", "payment_status"]), null);
  assert.match(a.cekBidangUbah("home_visits", "orang_tua", ["fee"]), /fee/);
  assert.match(a.cekBidangUbah("home_visits", "orang_tua", ["paid_at"]), /paid_at/);
  assert.equal(a.cekBidangUbah("home_visits", "dokter", ["status", "fee", "status_note"]), null);
  assert.match(a.cekBidangUbah("home_visits", "dokter", ["address"]), /address/);
});

// ---------- Konsultasi asinkron ----------

test("konsultasi: orang tua atau dokter penangan bisa menutup", () => {
  assert.equal(a.cekTransisi("consultations", "orang_tua", "terbuka", "ditutup"), null);
  assert.equal(a.cekTransisi("consultations", "orang_tua", "ditangani", "ditutup"), null);
  assert.equal(a.cekTransisi("consultations", "dokter", "ditangani", "ditutup"), null);
  assert.ok(a.cekTransisi("consultations", "dokter", "terbuka", "ditutup"), "dokter belum menangani");
  assert.ok(a.cekTransisi("consultations", "orang_tua", "ditutup", "terbuka"), "tidak bisa dibuka lagi");
  assert.ok(a.cekTransisi("consultations", "orang_tua", "terbuka", "ditangani"), "ditangani hanya lewat balasan dokter");
  assert.match(a.cekBidangUbah("consultations", "orang_tua", ["question"]), /question/);
  assert.match(a.cekBidangUbah("consultations", "dokter", ["doctor"]), /doctor/);
});

test("pesan konsultasi: balasan pertama dokter mengambil konsultasi", () => {
  const k = { status: "terbuka", parent: "ortu1", doctor: "" };
  assert.deepEqual(a.cekPesanKonsultasi("dokter", "dok1", k), { ambil: true });
  assert.deepEqual(a.cekPesanKonsultasi("orang_tua", "ortu1", k), {});
});

test("pesan konsultasi: dokter lain dan orang tua lain ditolak", () => {
  const k = { status: "ditangani", parent: "ortu1", doctor: "dok1" };
  assert.deepEqual(a.cekPesanKonsultasi("dokter", "dok1", k), {});
  assert.match(a.cekPesanKonsultasi("dokter", "dok2", k).error, /dokter lain/);
  assert.match(a.cekPesanKonsultasi("orang_tua", "ortu2", k).error, /bukan milik/);
  assert.match(a.cekPesanKonsultasi("petugas", "pet1", k).error, /tidak bisa mengirim/);
});

test("pesan konsultasi: ditolak setelah konsultasi ditutup", () => {
  const k = { status: "ditutup", parent: "ortu1", doctor: "dok1" };
  assert.match(a.cekPesanKonsultasi("orang_tua", "ortu1", k).error, /sudah ditutup/);
  assert.match(a.cekPesanKonsultasi("dokter", "dok1", k).error, /sudah ditutup/);
});

// ---------- Koreksi peran: akun dari admin ----------

test("akun dari admin: dokter mandiri dan orang tua tidak punya facility_id", () => {
  assert.deepEqual(a.aturAkunAdmin("dokter", "fspkmdago000001"), { facility_id: "" });
  assert.deepEqual(a.aturAkunAdmin("orang_tua", "fspkmdago000001"), { facility_id: "" });
  assert.deepEqual(a.aturAkunAdmin("dokter", ""), { facility_id: "" });
});

test("akun dari admin: petugas wajib terhubung ke fasilitas", () => {
  assert.deepEqual(a.aturAkunAdmin("petugas", "fspkmdago000001"), { facility_id: "fspkmdago000001" });
  assert.match(a.aturAkunAdmin("petugas", "").error, /wajib dihubungkan/);
});

test("admin bukan role di users", () => {
  assert.ok(!a.PERAN.includes("admin"));
  assert.match(a.aturAkunAdmin("admin", "").error, /Role harus salah satu/);
});

// ---------- Status dibatalkan (semua collection) ----------

test("dibatalkan adalah status akhir: tidak ada peran yang bisa mengubahnya lagi", () => {
  for (const [jenis, peranList] of [["appointments", ["orang_tua", "petugas"]], ["home_visits", ["orang_tua", "dokter"]]]) {
    for (const peran of peranList) {
      for (const ke of ["menunggu", "dikonfirmasi", "diterima", "selesai", "ditolak"]) {
        assert.ok(a.cekTransisi(jenis, peran, "dibatalkan", ke), `${jenis} ${peran} dibatalkan -> ${ke}`);
      }
    }
  }
});

test("hanya orang tua yang bisa membatalkan; petugas dan dokter menolak, bukan membatalkan", () => {
  assert.ok(a.cekTransisi("appointments", "petugas", "menunggu", "dibatalkan"));
  assert.ok(a.cekTransisi("appointments", "petugas", "dikonfirmasi", "dibatalkan"));
  assert.ok(a.cekTransisi("home_visits", "dokter", "menunggu", "dibatalkan"));
  assert.ok(a.cekTransisi("home_visits", "dokter", "diterima", "dibatalkan"));
  assert.equal(a.cekTransisi("home_visits", "orang_tua", "menunggu", "dibatalkan"), null);
});

// ---------- Pembayaran simulasi (tambahan) ----------

test("pembayaran simulasi: metode boleh dipilih bebas di antara yang tersedia, tetap butuh biaya", () => {
  const diterima = kunjungan({ status: "diterima", fee: 150000 });
  for (const m of ["transfer_bank", "e_wallet", "tunai"]) {
    assert.equal(a.cekPembayaran("orang_tua", diterima, { ...diterima, payment_method: m, payment_status: "lunas" }), null, m);
  }
  const tanpaBiaya = kunjungan({ status: "diterima", fee: 0 });
  assert.match(a.cekPembayaran("orang_tua", tanpaBiaya, { ...tanpaBiaya, payment_method: "tunai", payment_status: "lunas" }), /Biaya kunjungan belum ditentukan/);
});

test("pembayaran simulasi: bisa dibayar setelah selesai, tidak bisa saat ditolak atau dibatalkan", () => {
  const selesai = kunjungan({ status: "selesai", fee: 150000 });
  assert.equal(a.cekPembayaran("orang_tua", selesai, { ...selesai, payment_method: "tunai", payment_status: "lunas" }), null);
  for (const st of ["ditolak", "dibatalkan", "menunggu"]) {
    const k = kunjungan({ status: st, fee: 150000 });
    assert.match(a.cekPembayaran("orang_tua", k, { ...k, payment_method: "tunai", payment_status: "lunas" }), /setelah dokter menerima/, st);
  }
});

test("pembayaran simulasi: membatalkan pesanan yang belum dibayar boleh", () => {
  const k = kunjungan({ status: "diterima", fee: 150000 });
  assert.equal(a.cekPembayaran("orang_tua", k, { ...k, status: "dibatalkan" }), null);
});

// ---------- Matriks akses ----------

test("home service: orang tua membatalkan hanya selama menunggu", () => {
  assert.equal(a.cekTransisi("home_visits", "orang_tua", "menunggu", "dibatalkan"), null);
  for (const dari of ["diterima", "selesai", "ditolak"]) {
    assert.ok(a.cekTransisi("home_visits", "orang_tua", dari, "dibatalkan"), dari);
  }
});

test("jadwal: petugas wajib menulis alasan saat menolak", () => {
  assert.match(a.cekAlasanTolak("appointments", "menunggu", "ditolak", ""), /alasan penolakan/);
  assert.match(a.cekAlasanTolak("appointments", "dikonfirmasi", "ditolak", "   "), /alasan penolakan/);
  assert.equal(a.cekAlasanTolak("appointments", "menunggu", "ditolak", "Kuota imunisasi hari itu penuh"), null);
  assert.equal(a.cekAlasanTolak("appointments", "menunggu", "dikonfirmasi", ""), null);
  assert.equal(a.cekAlasanTolak("appointments", "ditolak", "ditolak", ""), null);
});

test("petugas hanya melihat data dasar anak", () => {
  const sembunyi = a.bidangTersembunyi("children", "petugas", {});
  for (const f of ["parent", "birth_date", "facility_id", "facility_name"]) assert.ok(sembunyi.includes(f), f);
  assert.ok(!sembunyi.includes("name") && !sembunyi.includes("sex"));
  assert.deepEqual(a.bidangTersembunyi("children", "orang_tua", {}), []);
  assert.deepEqual(a.bidangTersembunyi("children", "dokter", {}), []);
});

test("dokter melihat alamat lengkap home service hanya setelah ia menerima", () => {
  assert.deepEqual(a.bidangTersembunyi("home_visits", "dokter", { doctor: "", authId: "d1" }), ["address"]);
  assert.deepEqual(a.bidangTersembunyi("home_visits", "dokter", { doctor: "d2", authId: "d1" }), ["address"]);
  assert.deepEqual(a.bidangTersembunyi("home_visits", "dokter", { doctor: "d1", authId: "d1" }), []);
  assert.deepEqual(a.bidangTersembunyi("home_visits", "orang_tua", { doctor: "", authId: "p1" }), []);
});
