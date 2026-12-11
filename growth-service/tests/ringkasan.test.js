// Tes peran admin, penanda sudah dibaca, dan rentang waktu ringkasan (ringkasan.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/ringkasan.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const r = require("../pb_hooks/ringkasan.js");
const a = require("../pb_hooks/aturan.js");

const ADMIN = "adm000000000001";
const ubah = (target, body) => r.cekUbahStatusOlehAdmin({ adminId: ADMIN, target, body });
const DOKTER = { id: "dok000000000001", role: "dokter" };
const PETUGAS = { id: "ptg000000000001", role: "petugas" };

// ---------- Hak admin ----------

test("admin menyetujui dokter dan petugas: status aktif, alasan dikosongkan", () => {
  assert.deepEqual(ubah(DOKTER, { status_akun: "aktif" }), { status_akun: "aktif", alasan_penolakan: "" });
  assert.deepEqual(ubah(PETUGAS, { status_akun: "aktif", alasan_penolakan: "sisa alasan lama" }),
    { status_akun: "aktif", alasan_penolakan: "" });
});

test("admin menolak dokter atau petugas: alasan wajib, dirapikan, maksimal 300 karakter", () => {
  assert.deepEqual(ubah(PETUGAS, { status_akun: "ditolak", alasan_penolakan: "  STR tidak terbaca  " }),
    { status_akun: "ditolak", alasan_penolakan: "STR tidak terbaca" });
  for (const alasan of [undefined, "", "   ", 12]) {
    const h = ubah(DOKTER, { status_akun: "ditolak", alasan_penolakan: alasan });
    assert.equal(h.kode, 400);
    assert.match(h.error, /Isi alasan_penolakan/);
  }
  assert.equal(ubah(DOKTER, { status_akun: "ditolak", alasan_penolakan: "x".repeat(301) }).kode, 400);
});

test("admin hanya memilih status aktif atau ditolak", () => {
  for (const status of [undefined, "", "menunggu_verifikasi", "AKTIF", "dihapus"]) {
    const h = ubah(DOKTER, { status_akun: status });
    assert.equal(h.kode, 400, String(status));
    assert.match(h.error, /aktif atau ditolak/);
  }
});

// ---------- Larangan untuk admin (masing-masing dites) ----------

test("larangan: admin tidak bisa mengubah role orang lain", () => {
  const h = ubah(DOKTER, { status_akun: "aktif", role: "admin" });
  assert.equal(h.kode, 403);
  assert.match(h.error, /tidak bisa mengubah role/);
});

test("larangan: admin tidak bisa mengubah email orang lain", () => {
  const h = ubah(PETUGAS, { email: "baru@contoh.id" });
  assert.equal(h.kode, 403);
  assert.match(h.error, /tidak bisa mengubah email/);
});

test("larangan: admin tidak bisa mengubah kata sandi orang lain", () => {
  const h = ubah(DOKTER, { status_akun: "aktif", password: "rahasia123", passwordConfirm: "rahasia123" });
  assert.equal(h.kode, 403);
  assert.match(h.error, /password, passwordConfirm/);
  assert.equal(ubah(DOKTER, { oldPassword: "x" }).kode, 403);
});

test("larangan: admin tidak bisa mengubah field lain (nama, fasilitas, profil dokter)", () => {
  for (const f of ["name", "facility_id", "spesialisasi", "phone", "address", "verified", "emailVisibility"]) {
    assert.equal(ubah(PETUGAS, { status_akun: "aktif", [f]: "x" }).kode, 403, f);
  }
});

test("larangan: admin tidak bisa mengubah status admin lain", () => {
  const h = ubah({ id: "adm000000000002", role: "admin" }, { status_akun: "ditolak", alasan_penolakan: "x" });
  assert.equal(h.kode, 403);
  assert.match(h.error, /admin lain/);
});

test("larangan: admin tidak bisa mengubah status akunnya sendiri", () => {
  const h = ubah({ id: ADMIN, role: "admin" }, { status_akun: "ditolak", alasan_penolakan: "x" });
  assert.equal(h.kode, 403);
  assert.match(h.error, /akunnya sendiri/);
});

test("larangan: admin tidak bisa mengubah akun orang tua", () => {
  const h = ubah({ id: "ot0000000000001", role: "orang_tua" }, { status_akun: "ditolak", alasan_penolakan: "x" });
  assert.equal(h.kode, 403);
  assert.match(h.error, /orang tua tidak dikelola admin/);
});

test("larangan: body bukan objek dianggap kosong (tetap wajib status)", () => {
  assert.equal(ubah(DOKTER, null).kode, 400);
  assert.equal(ubah(DOKTER, ["status_akun"]).kode, 400);
});

test("daftar akun untuk admin: hanya dokter dan petugas, disaring status_akun", () => {
  assert.deepEqual(r.saringDaftarAkun({}), { status_akun: "", role: ["dokter", "petugas"] });
  assert.deepEqual(r.saringDaftarAkun({ status_akun: "menunggu_verifikasi", role: "dokter" }),
    { status_akun: "menunggu_verifikasi", role: ["dokter"] });
  assert.match(r.saringDaftarAkun({ role: "orang_tua" }).error, /dokter atau petugas/);
  assert.match(r.saringDaftarAkun({ role: "admin" }).error, /dokter atau petugas/);
  assert.match(r.saringDaftarAkun({ status_akun: "aktif' OR 1=1" }).error, /status_akun harus/);
});

test("peran lain tidak punya hak admin: admin tidak ada di tabel ubah data mana pun", () => {
  for (const jenis of Object.keys(a.BIDANG_BOLEH_UBAH)) {
    assert.equal(a.BIDANG_BOLEH_UBAH[jenis].admin, undefined, jenis);
    assert.match(a.cekBidangUbah(jenis, "admin", ["status"]), /Akun admin tidak boleh mengubah data ini/);
  }
  for (const jenis of Object.keys(a.TRANSISI)) assert.equal(a.TRANSISI[jenis].admin, undefined, jenis);
  assert.match(a.cekPesanKonsultasi("admin", ADMIN, { status: "terbuka", parent: "x", doctor: "y" }).error, /tidak bisa mengirim/);
  assert.match(a.tentukanSumberUkur({ peran: "admin" }, null).error, /tidak bisa menambah pengukuran/);
  // Admin juga tidak bisa mengubah field terkunci akunnya sendiri lewat edit profil
  assert.match(a.cekUbahAkun(["role"], "admin"), /hanya bisa diubah admin/);
  assert.match(a.cekUbahAkun(["spesialisasi"], "admin"), /hanya untuk akun dokter/);
});

// ---------- Penanda sudah dibaca ----------

test("penanda dibaca konsultasi: orang tua pemilik dan dokter yang dipilih saja", () => {
  const k = { parent: "ot1", doctor: "dk1" };
  assert.equal(r.bidangPenandaDibaca("consultations", "orang_tua", "ot1", k), "dibaca_orang_tua_at");
  assert.equal(r.bidangPenandaDibaca("consultations", "dokter", "dk1", k), "dibaca_dokter_at");
  assert.equal(r.bidangPenandaDibaca("consultations", "orang_tua", "ot2", k), null);
  assert.equal(r.bidangPenandaDibaca("consultations", "dokter", "dk2", k), null);
  assert.equal(r.bidangPenandaDibaca("consultations", "petugas", "pt1", k), null);
  assert.equal(r.bidangPenandaDibaca("consultations", "admin", "ad1", k), null);
  assert.equal(r.bidangPenandaDibaca("consultations", "dokter", "", { parent: "ot1", doctor: "" }), null);
});

test("penanda dibaca: dokter tidak bisa menandai konsultasi yang belum dibayar atau dibatalkan", () => {
  for (const status of ["menunggu_bayar", "dibatalkan"]) {
    assert.equal(r.bidangPenandaDibaca("consultations", "dokter", "dk1", { parent: "ot1", doctor: "dk1", status }), null, status);
    assert.equal(r.bidangPenandaDibaca("consultations", "orang_tua", "ot1", { parent: "ot1", doctor: "dk1", status }), "dibaca_orang_tua_at", status);
  }
  for (const status of ["terbuka", "ditangani", "ditutup"]) {
    assert.equal(r.bidangPenandaDibaca("consultations", "dokter", "dk1", { parent: "ot1", doctor: "dk1", status }), "dibaca_dokter_at", status);
  }
  assert.deepEqual(r.KONSULTASI_TERSEMBUNYI_DARI_DOKTER, a.STATUS_KONSULTASI_TERSEMBUNYI);
});

test("penanda dilihat pengajuan faskes dan home service: hanya orang tua pemilik", () => {
  for (const jenis of ["facility_links", "home_visits"]) {
    assert.equal(r.bidangPenandaDibaca(jenis, "orang_tua", "ot1", { parent: "ot1", doctor: "dk1" }), "dilihat_orang_tua_at");
    assert.equal(r.bidangPenandaDibaca(jenis, "dokter", "dk1", { parent: "ot1", doctor: "dk1" }), null);
    assert.equal(r.bidangPenandaDibaca(jenis, "admin", "ad1", { parent: "ot1", doctor: "" }), null);
  }
});

test("konsultasi belum dibaca: pesan pihak lain lebih baru dari waktu dibaca", () => {
  const k = { created: "2026-12-10 01:00:00.000Z", dibaca_orang_tua_at: "2026-12-10 03:00:00.000Z", dibaca_dokter_at: "2026-12-10 02:00:00.000Z" };
  const pesan = [
    { sender_role: "dokter", created: "2026-12-10 02:30:00.000Z" },
    { sender_role: "orang_tua", created: "2026-12-10 04:00:00.000Z" },
  ];
  assert.equal(r.konsultasiBelumDibaca("orang_tua", k, pesan), false); // balasan dokter sudah dibaca
  assert.equal(r.konsultasiBelumDibaca("dokter", k, pesan), true);     // pesan orang tua 04:00 > 02:00
  // Pesan sendiri tidak membuat utas belum dibaca
  assert.equal(r.konsultasiBelumDibaca("orang_tua", k, [{ sender_role: "orang_tua", created: "2026-12-11 00:00:00.000Z" }]), false);
  // Belum pernah ditandai (kosong): balasan dokter mana pun dihitung
  assert.equal(r.konsultasiBelumDibaca("orang_tua", { ...k, dibaca_orang_tua_at: "" }, pesan), true);
  // Tepat sama dengan waktu dibaca: sudah dibaca
  assert.equal(r.konsultasiBelumDibaca("orang_tua", { ...k, dibaca_orang_tua_at: "2026-12-10 02:30:00.000Z" }, pesan.slice(0, 1)), false);
});

test("konsultasi baru: pertanyaan awal dihitung pesan orang tua bagi dokter", () => {
  const baru = { created: "2026-12-10 01:00:00.000Z", dibaca_orang_tua_at: "2026-12-10 01:00:00.000Z", dibaca_dokter_at: "" };
  assert.equal(r.konsultasiBelumDibaca("dokter", baru, []), true);
  assert.equal(r.konsultasiBelumDibaca("orang_tua", baru, []), false);
  assert.equal(r.konsultasiBelumDibaca("dokter", { ...baru, dibaca_dokter_at: "2026-12-10 01:05:00.000Z" }, []), false);
});

test("home service: perubahan status oleh dokter atau sistem ditandai, oleh orang tua tidak", () => {
  assert.equal(r.perluTandaiStatusDiubah("dokter", "menunggu", "diterima"), true);
  assert.equal(r.perluTandaiStatusDiubah("dokter", "menunggu", "ditolak"), true);
  assert.equal(r.perluTandaiStatusDiubah("superuser", "diterima", "selesai"), true);
  assert.equal(r.perluTandaiStatusDiubah("orang_tua", "menunggu", "dibatalkan"), false);
  assert.equal(r.perluTandaiStatusDiubah("dokter", "diterima", "diterima"), false);
  assert.equal(r.statusBelumDilihat("2026-12-10 05:00:00.000Z", ""), true);
  assert.equal(r.statusBelumDilihat("2026-12-10 05:00:00.000Z", "2026-12-10 06:00:00.000Z"), false);
  assert.equal(r.statusBelumDilihat("", ""), false); // data lama tanpa waktu perubahan
});

// ---------- Rentang waktu ----------

test("hari ini menurut WIB, termasuk lewat tengah malam", () => {
  assert.deepEqual(r.rentangHariIniWib(new Date("2026-12-11T10:00:00Z")),
    { tanggal: "2026-12-11", awal: "2026-12-10 17:00:00.000Z", akhir: "2026-12-11 17:00:00.000Z" });
  // 11 Des 18:00 UTC = 12 Des 01:00 WIB
  assert.equal(r.rentangHariIniWib(new Date("2026-12-11T18:00:00Z")).tanggal, "2026-12-12");
});

test("bulan ini menurut WIB, termasuk pergantian tahun", () => {
  assert.deepEqual(r.rentangBulanIniWib(new Date("2026-12-11T10:00:00Z")),
    { bulan: "2026-12", awal: "2026-11-30 17:00:00.000Z", akhir: "2026-12-31 17:00:00.000Z" });
  // 31 Des 17:30 UTC = 1 Jan 2027 00:30 WIB
  assert.equal(r.rentangBulanIniWib(new Date("2026-12-31T17:30:00Z")).bulan, "2027-01");
  assert.equal(r.rentangBulanIniWib(new Date("2027-02-10T00:00:00Z")).akhir, "2027-02-28 17:00:00.000Z");
});

test("7 hari ke depan dimulai dari sekarang", () => {
  assert.deepEqual(r.rentangKeDepan(new Date("2026-12-11T10:00:00Z"), 7),
    { awal: "2026-12-11 10:00:00.000Z", akhir: "2026-12-18 10:00:00.000Z" });
});
