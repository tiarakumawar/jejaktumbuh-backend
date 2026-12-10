// Tes slot jam layanan (slot.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/slot.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const s = require("../pb_hooks/slot.js");

// Contoh: Senin 07:30-09:00, slot 30 menit, kuota 2 (WIB)
const JAM = [{ hari: 1, jam_mulai: "07:30", jam_selesai: "09:00", durasi_slot_menit: 30, kuota: 2 }];
// 14 Desember 2026 adalah hari Senin
const SENIN = "2026-12-14";
const SEBELUM = new Date("2026-12-13T00:00:00Z");

test("hari dalam seminggu memakai tanggal WIB (1 = Senin, 7 = Minggu)", () => {
  assert.equal(s.hariDari("2026-12-14"), 1);
  assert.equal(s.hariDari("2026-12-13"), 7);
  // 13 Des 17:30 UTC = 14 Des 00:30 WIB
  assert.equal(s.tanggalWib(new Date("2026-12-13T17:30:00Z")), "2026-12-14");
});

test("slot dibuat dari jam mulai sampai jam selesai, waktu WIB disimpan UTC", () => {
  const slot = s.semuaSlot(JAM, { from: SENIN, to: SENIN }, {});
  assert.deepEqual(slot.map((x) => x.jam), ["07:30", "08:00", "08:30"]);
  assert.equal(slot[0].mulai, "2026-12-14 00:30:00.000Z");
  assert.equal(slot[0].selesai, "2026-12-14 01:00:00.000Z");
  assert.equal(slot[0].hari, "Senin");
});

test("slot yang tidak muat sampai jam selesai tidak dibuat", () => {
  const slot = s.semuaSlot([{ ...JAM[0], jam_selesai: "08:45" }], { from: SENIN, to: SENIN }, {});
  assert.deepEqual(slot.map((x) => x.jam), ["07:30", "08:00"]);
});

test("slot di luar hari layanan tidak ada", () => {
  assert.equal(s.semuaSlot(JAM, { from: "2026-12-15", to: "2026-12-20" }, {}).length, 0);
});

test("slot tersedia: yang sudah lewat dan yang penuh tidak dikembalikan", () => {
  const penuh = { [Date.parse("2026-12-14T01:00:00Z")]: 2 }; // 08:00 WIB penuh
  const sekarang = new Date("2026-12-14T00:45:00Z"); // 07:45 WIB, slot 07:30 sudah lewat
  const slot = s.slotTersedia(JAM, { from: SENIN, to: SENIN }, penuh, sekarang);
  assert.deepEqual(slot.map((x) => x.jam), ["08:30"]);
  assert.equal(slot[0].sisa_kuota, 2);
});

test("slot tersedia: sisa kuota berkurang sesuai jumlah pemesanan", () => {
  const isi = { [Date.parse("2026-12-14T00:30:00Z")]: 1 };
  const slot = s.slotTersedia(JAM, { from: SENIN, to: SENIN }, isi, SEBELUM);
  assert.equal(slot[0].sisa_kuota, 1);
});

test("pilih slot: harus tepat di awal slot, belum lewat, belum penuh", () => {
  assert.ok(s.cekPilihSlot(JAM, "2026-12-14 00:30:00.000Z", 0, SEBELUM).slot);
  assert.ok(s.cekPilihSlot(JAM, "2026-12-14T00:30:00Z", 1, SEBELUM).slot);
  assert.match(s.cekPilihSlot(JAM, "2026-12-14 00:40:00.000Z", 0, SEBELUM).error, /tidak sesuai slot/);
  assert.match(s.cekPilihSlot(JAM, "2026-12-15 00:30:00.000Z", 0, SEBELUM).error, /tidak sesuai slot/);
  assert.match(s.cekPilihSlot(JAM, "2026-12-14 00:30:00.000Z", 2, SEBELUM).error, /penuh/);
  assert.match(s.cekPilihSlot(JAM, "2026-12-14 00:30:00.000Z", 0, new Date("2026-12-14T02:00:00Z")).error, /sudah lewat/);
  assert.match(s.cekPilihSlot(JAM, "", 0, SEBELUM).error, /format tanggal/);
  assert.match(s.cekPilihSlot([], "2026-12-14 00:30:00.000Z", 0, SEBELUM).error, /Belum ada jam layanan/);
});

test("rentang slot: bawaan 14 hari dari hari ini (WIB), maksimal 31 hari", () => {
  assert.deepEqual(s.rentangSlot("", "", new Date("2026-12-13T18:00:00Z")), { from: "2026-12-14", to: "2026-12-27" });
  assert.deepEqual(s.rentangSlot("2026-12-01", "2026-12-31", SEBELUM), { from: "2026-12-01", to: "2026-12-31" });
  assert.match(s.rentangSlot("2026-12-01", "2027-01-01", SEBELUM).error, /31 hari/);
  assert.match(s.rentangSlot("2026-12-10", "2026-12-01", SEBELUM).error, /tidak boleh sebelum/);
  assert.match(s.rentangSlot("14-12-2026", "", SEBELUM).error, /YYYY-MM-DD/);
  assert.match(s.rentangSlot("2026-02-30", "", SEBELUM).error, /YYYY-MM-DD/);
});

test("validasi jam layanan", () => {
  const ok = { hari: 1, jam_mulai: "07:30", jam_selesai: "11:00", durasi_slot_menit: 30, kuota: 5 };
  assert.equal(s.cekJamLayanan(ok), null);
  assert.match(s.cekJamLayanan({ ...ok, hari: 8 }), /Hari/);
  assert.match(s.cekJamLayanan({ ...ok, jam_mulai: "7:30" }), /HH:MM/);
  assert.match(s.cekJamLayanan({ ...ok, jam_selesai: "07:00" }), /setelah jam mulai/);
  assert.match(s.cekJamLayanan({ ...ok, durasi_slot_menit: 300 }), /lebih panjang/);
  assert.match(s.cekJamLayanan({ ...ok, durasi_slot_menit: 2 }), /Durasi/);
  assert.match(s.cekJamLayanan({ ...ok, kuota: 0 }), /Kuota/);
});

test("jam layanan yang bertabrakan di hari yang sama ditolak", () => {
  const ada = [{ id: "a", hari: 1, jam_mulai: "07:30", jam_selesai: "11:00" }];
  assert.match(s.cekTumpangTindih({ hari: 1, jam_mulai: "10:30", jam_selesai: "12:00" }, ada), /bertabrakan/);
  assert.equal(s.cekTumpangTindih({ hari: 1, jam_mulai: "11:00", jam_selesai: "12:00" }, ada), null);
  assert.equal(s.cekTumpangTindih({ hari: 2, jam_mulai: "07:30", jam_selesai: "11:00" }, ada), null);
  // Mengubah baris yang sama tidak dianggap bertabrakan dengan dirinya sendiri
  assert.equal(s.cekTumpangTindih({ id: "a", hari: 1, jam_mulai: "08:00", jam_selesai: "11:00" }, ada), null);
});

test("data contoh Dago: slot Senin 7 slot, Jumat 5 slot (30 menit)", () => {
  const dago = [
    { hari: 1, jam_mulai: "07:30", jam_selesai: "11:00", durasi_slot_menit: 30, kuota: 5 },
    { hari: 5, jam_mulai: "07:30", jam_selesai: "10:00", durasi_slot_menit: 30, kuota: 5 },
  ];
  assert.equal(s.semuaSlot(dago, { from: "2026-12-14", to: "2026-12-14" }, {}).length, 7);
  assert.equal(s.semuaSlot(dago, { from: "2026-12-18", to: "2026-12-18" }, {}).length, 5);
});

// ---- Ketersediaan dokter menurut jam konsultasi (WIB) ----
// Jadwal contoh: Senin-Jumat 19:00-21:00 WIB = 12:00-14:00 UTC.
const KONSUL = [1, 2, 3, 4, 5].map((hari) => ({ hari, jam_mulai: "19:00", jam_selesai: "21:00" }));
const pada = (iso) => s.ketersediaan(KONSUL, new Date(iso));

test("ketersediaan: di dalam jadwal tersedia, tanpa waktu berikutnya", () => {
  assert.deepEqual(pada("2026-12-11T12:00:00Z"), { tersedia_sekarang: true, tersedia_berikutnya: "" }); // Jum 19:00 WIB
  assert.deepEqual(pada("2026-12-11T13:59:59Z"), { tersedia_sekarang: true, tersedia_berikutnya: "" }); // Jum 20:59:59 WIB
});

test("ketersediaan: di luar jadwal pada hari yang sama, berikutnya nanti malam", () => {
  assert.deepEqual(pada("2026-12-11T02:00:00Z"), { tersedia_sekarang: false, tersedia_berikutnya: "2026-12-11 12:00:00.000Z" }); // Jum 09:00 WIB
  assert.deepEqual(pada("2026-12-11T11:59:59Z"), { tersedia_sekarang: false, tersedia_berikutnya: "2026-12-11 12:00:00.000Z" });
});

test("ketersediaan: jam selesai tidak termasuk, lalu ganti hari ke hari kerja berikutnya", () => {
  // Kamis 21:00 WIB tepat: sudah selesai, berikutnya Jumat 19:00 WIB
  assert.deepEqual(pada("2026-12-10T14:00:00Z"), { tersedia_sekarang: false, tersedia_berikutnya: "2026-12-11 12:00:00.000Z" });
  // Jumat 21:30 WIB: lewati Sabtu dan Minggu, berikutnya Senin 14 Des 19:00 WIB
  assert.deepEqual(pada("2026-12-11T14:30:00Z"), { tersedia_sekarang: false, tersedia_berikutnya: "2026-12-14 12:00:00.000Z" });
  // Sabtu siang
  assert.equal(pada("2026-12-12T05:00:00Z").tersedia_berikutnya, "2026-12-14 12:00:00.000Z");
});

test("ketersediaan: tengah malam WIB memakai hari WIB, bukan hari UTC", () => {
  // Minggu 13 Des 23:59:59 WIB = 16:59:59 UTC (Minggu): berikutnya Senin 19:00 WIB
  assert.equal(pada("2026-12-13T16:59:59Z").tersedia_berikutnya, "2026-12-14 12:00:00.000Z");
  // Jadwal Senin 00:00-01:00 WIB = Minggu 17:00-18:00 UTC
  const malam = [{ hari: 1, jam_mulai: "00:00", jam_selesai: "01:00" }];
  assert.deepEqual(s.ketersediaan(malam, new Date("2026-12-13T16:59:59Z")), { tersedia_sekarang: false, tersedia_berikutnya: "2026-12-13 17:00:00.000Z" });
  assert.deepEqual(s.ketersediaan(malam, new Date("2026-12-13T17:00:00Z")), { tersedia_sekarang: true, tersedia_berikutnya: "" });
  // Senin 01:00 WIB lewat: berikutnya Senin minggu depan (hari yang sama, 7 hari lagi)
  assert.deepEqual(s.ketersediaan(malam, new Date("2026-12-13T18:00:00Z")), { tersedia_sekarang: false, tersedia_berikutnya: "2026-12-20 17:00:00.000Z" });
  // Jadwal sampai 23:59 WIB: 23:58 WIB masih tersedia
  const larut = [{ hari: 7, jam_mulai: "22:00", jam_selesai: "23:59" }];
  assert.equal(s.ketersediaan(larut, new Date("2026-12-13T16:58:00Z")).tersedia_sekarang, true);
});

test("ketersediaan: tanpa jadwal tidak tersedia dan tanpa waktu berikutnya", () => {
  assert.deepEqual(s.ketersediaan([], new Date("2026-12-11T12:30:00Z")), { tersedia_sekarang: false, tersedia_berikutnya: "" });
  assert.deepEqual(s.ketersediaan(undefined, new Date()), { tersedia_sekarang: false, tersedia_berikutnya: "" });
});

test("ketersediaan: beberapa jam dalam sehari diurutkan", () => {
  const dua = [{ hari: 5, jam_mulai: "19:00", jam_selesai: "21:00" }, { hari: 5, jam_mulai: "07:00", jam_selesai: "08:00" }];
  assert.equal(s.ketersediaan(dua, new Date("2026-12-10T23:00:00Z")).tersedia_berikutnya, "2026-12-11 00:00:00.000Z"); // Jum 06:00 WIB
  assert.equal(s.ketersediaan(dua, new Date("2026-12-11T01:30:00Z")).tersedia_berikutnya, "2026-12-11 12:00:00.000Z"); // Jum 08:30 WIB
});

test("validasi jam konsultasi (tanpa slot dan kuota)", () => {
  assert.equal(s.cekJamKonsultasi({ hari: 1, jam_mulai: "19:00", jam_selesai: "21:00" }), null);
  assert.match(s.cekJamKonsultasi({ hari: 8, jam_mulai: "19:00", jam_selesai: "21:00" }), /Hari harus/);
  assert.match(s.cekJamKonsultasi({ hari: 1, jam_mulai: "21:00", jam_selesai: "19:00" }), /setelah jam mulai/);
  assert.match(s.cekJamKonsultasi({ hari: 1, jam_mulai: "7:00", jam_selesai: "09:00" }), /HH:MM/);
});
