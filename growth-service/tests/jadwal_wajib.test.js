// Tes jadwal pemeriksaan wajib bulanan (jadwal_wajib.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/jadwal_wajib.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const j = require("../pb_hooks/jadwal_wajib.js");
const s = require("../pb_hooks/slot.js");

const KINI = new Date("2026-12-11T02:00:00Z"); // Jumat 11 Des 2026 09:00 WIB

test("frekuensi jadwal wajib adalah keputusan tim: tiap bulan (satu konstanta)", () => {
  assert.equal(j.FREKUENSI_BULAN, 1);
});

test("bulan dihitung dalam WIB", () => {
  assert.equal(j.bulanWib(new Date("2026-12-31T17:30:00Z")), "2027-01"); // 1 Jan 00:30 WIB
  assert.equal(j.geserBulan("2026-12", 1), "2027-01");
  assert.deepEqual(j.rentangBulan("2027-02"), { from: "2027-02-01", to: "2027-02-28" });
});

test("bulan target: bulan ini dan bulan berikutnya", () => {
  assert.deepEqual(j.bulanTarget(KINI), ["2026-12", "2027-01"]);
});

test("anak tanpa jadwal wajib mendapat jadwal untuk bulan ini dan bulan depan", () => {
  assert.deepEqual(j.bulanPerluJadwal(KINI, []), ["2026-12", "2027-01"]);
  assert.deepEqual(j.bulanPerluJadwal(KINI, ["2026-12"]), ["2027-01"]);
  assert.deepEqual(j.bulanPerluJadwal(KINI, ["2026-12", "2027-01"]), []);
  // Jadwal bulan lalu tidak mencakup bulan ini
  assert.deepEqual(j.bulanPerluJadwal(KINI, ["2026-11"]), ["2026-12", "2027-01"]);
});

test("run berikutnya di awal bulan hanya menambah bulan baru", () => {
  const awalJanuari = new Date("2027-01-01T00:00:00Z");
  assert.deepEqual(j.bulanPerluJadwal(awalJanuari, ["2026-12", "2027-01"]), ["2027-02"]);
});

test("pencarian slot dimulai besok (WIB); bulan yang sudah habis dilewati", () => {
  assert.deepEqual(j.rentangCari("2026-12", KINI), { from: "2026-12-12", to: "2026-12-31" });
  assert.deepEqual(j.rentangCari("2027-01", KINI), { from: "2027-01-01", to: "2027-01-31" });
  assert.equal(j.rentangCari("2026-12", new Date("2026-12-31T05:00:00Z")), null);
});

test("slot pertama dipilih dari layanan rutin mana pun, paling awal", () => {
  const jam = [{ hari: 1, jam_mulai: "07:30", jam_selesai: "08:30", durasi_slot_menit: 30, kuota: 1 }];
  const jam2 = [{ hari: 6, jam_mulai: "07:30", jam_selesai: "08:30", durasi_slot_menit: 30, kuota: 1 }];
  const rentang = j.rentangCari("2026-12", KINI); // mulai Sabtu 12 Des
  const kandidat = [
    { service: "senin", slots: s.slotTersedia(jam, rentang, {}, KINI) },
    { service: "sabtu", slots: s.slotTersedia(jam2, rentang, {}, KINI) },
  ];
  const p = j.slotPertama(kandidat);
  assert.equal(p.service, "sabtu");
  assert.equal(p.slot.mulai, "2026-12-12 00:30:00.000Z");
  assert.equal(j.slotPertama([{ service: "x", slots: [] }]), null);
});

test("slot penuh dilewati: anak berikutnya mendapat slot setelahnya", () => {
  const jam = [{ hari: 6, jam_mulai: "07:30", jam_selesai: "08:30", durasi_slot_menit: 30, kuota: 1 }];
  const rentang = j.rentangCari("2026-12", KINI);
  const terisi = { [Date.parse("2026-12-12T00:30:00Z")]: 1 };
  assert.equal(s.slotTersedia(jam, rentang, terisi, KINI)[0].mulai, "2026-12-12 01:00:00.000Z");
});

test("pilihan aksi orang tua untuk jadwal wajib (ukur mandiri hanya pada hari H WIB)", () => {
  // Jadwal Senin 14 Des 2026 07:30 WIB
  const dasar = { jenis: "wajib", status: "dikonfirmasi", konfirmasi_orang_tua: "belum", scheduled_at: "2026-12-14 00:30:00.000Z" };
  // Sebelum hari H: konfirmasi hadir dan pindah, belum bisa ukur mandiri
  assert.deepEqual(j.aksiJadwalWajib(dasar, KINI), ["konfirmasi_hadir", "pindah"]);
  assert.deepEqual(j.aksiJadwalWajib({ ...dasar, konfirmasi_orang_tua: "hadir" }, KINI), ["pindah"]);
  // Hari H mulai 00:00 WIB (13 Des 17:00 UTC), sebelum jam jadwal: semua aksi
  assert.deepEqual(j.aksiJadwalWajib(dasar, new Date("2026-12-13T17:00:00Z")), ["konfirmasi_hadir", "pindah", "ukur_mandiri"]);
  assert.deepEqual(j.aksiJadwalWajib(dasar, new Date("2026-12-13T16:59:59Z")), ["konfirmasi_hadir", "pindah"]);
  // Hari H setelah jam jadwal: tidak bisa konfirmasi hadir, masih bisa pindah atau ukur mandiri
  assert.deepEqual(j.aksiJadwalWajib(dasar, new Date("2026-12-14T10:00:00Z")), ["pindah", "ukur_mandiri"]);
  // Sesudah hari H (15 Des 00:00 WIB = 14 Des 17:00 UTC): hanya pindah
  assert.deepEqual(j.aksiJadwalWajib(dasar, new Date("2026-12-14T17:00:00Z")), ["pindah"]);
  for (const st of ["selesai", "selesai_mandiri", "dibatalkan"]) assert.deepEqual(j.aksiJadwalWajib({ ...dasar, status: st }, KINI), []);
  assert.deepEqual(j.aksiJadwalWajib({ ...dasar, jenis: "tambahan" }, KINI), []);
});
