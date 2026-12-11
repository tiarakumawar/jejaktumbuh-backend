// Tes pemantauan aktivitas oleh admin tanpa data kesehatan (pantau.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/pantau.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const p = require("../pb_hooks/pantau.js");
const fs = require("node:fs");
const path = require("node:path");

const KEMARIN = new Date("2026-12-11T05:00:00Z");

// Baris mentah yang SENGAJA berisi semua field kesehatan dan isi: bentukBaris tidak boleh meneruskannya.
const BOCOR = {
  weight_kg: 11.2, height_cm: 84.5, imt: 15.7, z_bb_u: -1.1, z_tb_u: -2.3, z_imt_u: 0.2,
  status_bb_u: "Berat badan kurang", status_tb_u: "Pendek (stunted)", status_imt_u: "Gizi baik",
  perlu_periksa: true, kelompok_usia: "balita", age_months: 22, koreksi_posisi_cm: 0.7, tinggi_terkoreksi_cm: 85.2,
  posisi_ukur: "berdiri", topic: "Topik rahasia", question: "Pertanyaan rahasia", body: "Isi pesan rahasia",
  complaint: "Keluhan rahasia", address: "Jl. Rahasia No. 1", notes: "Catatan rahasia", status_note: "Catatan status",
  birth_date: "2024-01-15 00:00:00.000Z", sex: "L", child: "anak00000000001", parent: "ortu00000000001",
  email: "ortu@contoh.test", phone: "08123", catatan: "rahasia",
};
const MENTAH = {
  konsultasi: { ...BOCOR, id: "k00000000000001", created: "2026-12-10 01:00:00.000Z", status: "ditangani", payment_status: "lunas",
    nama_dokter: "dr. Andi", nama_orang_tua: "Budi Santoso", nama_anak: "Salsa", lahir_anak: "2018-08-15 00:00:00.000Z",
    jumlah_pesan: 3, waktu_balasan_terakhir: "2026-12-10 05:00:00.000Z" },
  kunjungan: { ...BOCOR, id: "h00000000000001", scheduled_at: "2026-12-12 08:00:00.000Z", status: "diterima", payment_status: "belum_bayar",
    nama_dokter: "dr. Andi", nama_orang_tua: "Budi Santoso", nama_anak: "Raka", area: "Coblong, Kota Bandung" },
  jadwal: { ...BOCOR, id: "j00000000000001", scheduled_at: "2026-12-12 00:30:00.000Z", jenis: "wajib", status: "dikonfirmasi",
    konfirmasi_orang_tua: "belum", facility_id: "fspkmdago000001", facility_name: "UPTD Puskesmas Dago",
    service_name: "Penimbangan", nama_anak: "Raka" },
  pengukuran: { ...BOCOR, id: "m00000000000001", measured_at: "2026-11-01 00:00:00.000Z", sumber: "faskes",
    facility_id: "fspkmdago000001", facility_name: "UPTD Puskesmas Dago", nama_anak: "Raka", lahir_anak: "2024-11-01 00:00:00.000Z" },
};
const TEKS_RAHASIA = ["rahasia", "Rahasia", "Pendek", "Berat badan kurang", "Gizi baik", "84.5", "11.2", "ortu@contoh.test", "Salsa", "Raka"];

// ---------- Kunci terlarang tidak pernah keluar (dicek kunci per kunci) ----------

for (const jenis of Object.keys(MENTAH)) {
  test(`${jenis}: setiap kunci kesehatan dan isi tidak ada di respons`, () => {
    const b = p.bentukBaris(jenis, MENTAH[jenis], KEMARIN);
    const kunci = p.semuaKunci(b);
    for (const k of p.KUNCI_TERLARANG) assert.ok(!kunci.has(k), `${jenis} membocorkan kunci ${k}`);
    // Persis kunci yang diizinkan, tidak lebih, tidak kurang
    assert.deepEqual(Object.keys(b), p.KUNCI[jenis]);
    const teks = JSON.stringify(b);
    for (const t of TEKS_RAHASIA) assert.ok(!teks.includes(t), `${jenis} membocorkan nilai "${t}"`);
  });
}

test("daftar kunci yang diizinkan tidak beririsan dengan kunci terlarang", () => {
  for (const jenis of Object.keys(p.KUNCI)) {
    for (const k of p.KUNCI[jenis]) assert.ok(!p.KUNCI_TERLARANG.includes(k), `${jenis}.${k}`);
  }
});

test("kunci terlarang mencakup semua field kesehatan pengukuran dan isi konsultasi", () => {
  for (const k of ["weight_kg", "height_cm", "imt", "z_bb_u", "z_tb_u", "z_imt_u", "status_bb_u", "status_tb_u",
    "status_imt_u", "perlu_periksa", "topic", "question", "body", "complaint", "address"]) {
    assert.ok(p.KUNCI_TERLARANG.includes(k), k);
  }
});

test("query pemantauan tidak pernah memilih kolom kesehatan atau isi", () => {
  // pantau_db.js membaca database; kolom terlarang tidak boleh disebut sama sekali di file itu.
  const sumber = fs.readFileSync(path.join(__dirname, "../pb_hooks/pantau_db.js"), "utf8")
    .split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  for (const k of ["weight_kg", "height_cm", "imt", "z_bb_u", "z_tb_u", "z_imt_u", "status_bb_u", "status_tb_u",
    "status_imt_u", "perlu_periksa", "topic", "question", "body", "complaint", "notes", "status_note", "address", "email", "phone"]) {
    assert.ok(!new RegExp(`\\b${k}\\b`).test(sumber), `pantau_db.js menyebut kolom ${k}`);
  }
});

test("isi baris: konsultasi", () => {
  assert.deepEqual(p.bentukBaris("konsultasi", MENTAH.konsultasi, KEMARIN), {
    id: "k00000000000001", dibuat: "2026-12-10 01:00:00.000Z", status: "ditangani", payment_status: "lunas",
    nama_dokter: "dr. Andi", nama_orang_tua: "Budi Santoso", nama_anak: "S***a", umur_anak_tahun: 8,
    jumlah_pesan: 3, waktu_balasan_terakhir: "2026-12-10 05:00:00.000Z",
  });
  const kosong = p.bentukBaris("konsultasi", { ...MENTAH.konsultasi, payment_status: "", waktu_balasan_terakhir: "", jumlah_pesan: 0 }, KEMARIN);
  assert.equal(kosong.payment_status, null);
  assert.equal(kosong.waktu_balasan_terakhir, null);
  assert.equal(kosong.jumlah_pesan, 0);
});

test("isi baris: kunjungan, jadwal, pengukuran", () => {
  assert.deepEqual(p.bentukBaris("kunjungan", MENTAH.kunjungan, KEMARIN), {
    id: "h00000000000001", waktu_kunjungan: "2026-12-12 08:00:00.000Z", status: "diterima", payment_status: "belum_bayar",
    nama_dokter: "dr. Andi", nama_orang_tua: "Budi Santoso", nama_anak: "R**a", area: "Coblong, Kota Bandung",
  });
  assert.deepEqual(p.bentukBaris("jadwal", MENTAH.jadwal, KEMARIN), {
    id: "j00000000000001", waktu: "2026-12-12 00:30:00.000Z", jenis: "wajib", status: "dikonfirmasi", konfirmasi_hadir: "belum",
    facility_id: "fspkmdago000001", nama_faskes: "UPTD Puskesmas Dago", nama_layanan: "Penimbangan", nama_anak: "R**a",
  });
  assert.equal(p.bentukBaris("jadwal", { ...MENTAH.jadwal, konfirmasi_orang_tua: "", jenis: "" }, KEMARIN).konfirmasi_hadir, null);
  assert.equal(p.bentukBaris("jadwal", { ...MENTAH.jadwal, jenis: "" }, KEMARIN).jenis, "tambahan"); // data lama
  assert.deepEqual(p.bentukBaris("pengukuran", MENTAH.pengukuran, KEMARIN), {
    id: "m00000000000001", tanggal_ukur: "2026-11-01 00:00:00.000Z", sumber: "faskes", facility_id: "fspkmdago000001",
    nama_faskes: "UPTD Puskesmas Dago", nama_anak: "R**a", umur_anak_tahun: 2,
  });
  const mandiri = p.bentukBaris("pengukuran", { ...MENTAH.pengukuran, sumber: "mandiri", facility_id: "", facility_name: "" }, KEMARIN);
  assert.equal(mandiri.nama_faskes, null);
  assert.equal(mandiri.facility_id, null);
  assert.throws(() => p.bentukBaris("anak", {}, KEMARIN), /tidak dikenal/);
});

// ---------- Penyamaran nama anak ----------

test("nama anak disamarkan: huruf pertama dan terakhir, sisanya bintang", () => {
  assert.equal(p.samarkanNama("Salsa"), "S***a");
  assert.equal(p.samarkanNama("Raka"), "R**a");
  assert.equal(p.samarkanNama("Ani"), "A*i");
  assert.equal(p.samarkanNama("Anak Uji Dua"), "A**********a"); // spasi di tengah ikut disamarkan
  assert.equal(p.samarkanNama("  Budi  "), "B**i");             // spasi di tepi dibuang
  assert.equal(p.samarkanNama("Élodie"), "É****e");
});

test("nama pendek tidak pernah terlihat utuh; nama kosong tetap kosong", () => {
  assert.equal(p.samarkanNama("Al"), "A*");
  assert.equal(p.samarkanNama("A"), "*");
  assert.equal(p.samarkanNama(""), "");
  assert.equal(p.samarkanNama(null), "");
  for (const n of ["Al", "Ani", "Salsa", "Muhammad Rizki"]) assert.notEqual(p.samarkanNama(n), n);
});

test("umur anak dalam tahun penuh (WIB)", () => {
  assert.equal(p.umurTahun("2018-08-15 00:00:00.000Z", new Date("2026-08-14T10:00:00Z")), 7);
  assert.equal(p.umurTahun("2018-08-15 00:00:00.000Z", new Date("2026-08-15T10:00:00Z")), 8);
  // Lahir 15 Agu 00:00 WIB tersimpan 14 Agu 17:00 UTC; ulang tahun tetap 15 Agu WIB
  assert.equal(p.umurTahun("2018-08-14 17:00:00.000Z", new Date("2026-08-14T16:59:00Z")), 7);
  assert.equal(p.umurTahun("2018-08-14 17:00:00.000Z", new Date("2026-08-14T17:00:00Z")), 8);
  assert.equal(p.umurTahun("2026-11-01 00:00:00.000Z", "2026-12-01 00:00:00.000Z"), 0);
  assert.equal(p.umurTahun("", KEMARIN), null);
});

// ---------- Saringan dan halaman ----------

test("halaman: bawaan 1 dan 30, perPage maksimal 100", () => {
  assert.deepEqual(p.halaman({}), { page: 1, perPage: 30, offset: 0 });
  assert.deepEqual(p.halaman({ page: "3", perPage: "10" }), { page: 3, perPage: 10, offset: 20 });
  assert.deepEqual(p.halaman({ page: "-1", perPage: "1000" }), { page: 1, perPage: 100, offset: 0 });
  assert.deepEqual(p.halaman({ page: "x", perPage: "0" }), { page: 1, perPage: 30, offset: 0 });
});

test("rentang tanggal WIB: dari dan sampai termasuk ujungnya", () => {
  assert.deepEqual(p.rentangTanggal("2026-12-01", "2026-12-31"), { awal: "2026-11-30 17:00:00.000Z", akhir: "2026-12-31 17:00:00.000Z" });
  assert.deepEqual(p.rentangTanggal("", ""), { awal: "", akhir: "" });
  assert.deepEqual(p.rentangTanggal("2026-12-11", ""), { awal: "2026-12-10 17:00:00.000Z", akhir: "" });
  assert.match(p.rentangTanggal("2026-12-31", "2026-12-01").error, /tidak boleh setelah/);
  assert.match(p.rentangTanggal("2026-02-30", "").error, /dari harus tanggal/);
  assert.match(p.rentangTanggal("", "11-12-2026").error, /sampai harus tanggal/);
});

test("saringan konsultasi dan kunjungan: status, dokter, tanggal", () => {
  assert.deepEqual(p.saringan("konsultasi", { status: "menunggu_bayar", dokter: "dok000000000001", dari: "2026-12-01" }),
    { status: "menunggu_bayar", dokter: "dok000000000001", faskes: "", sumber: "", awal: "2026-11-30 17:00:00.000Z", akhir: "" });
  assert.match(p.saringan("konsultasi", { status: "menunggu" }).error, /status harus salah satu/);
  assert.equal(p.saringan("kunjungan", { status: "menunggu" }).status, "menunggu");
  assert.match(p.saringan("kunjungan", { status: "ditangani" }).error, /status harus salah satu/);
  assert.match(p.saringan("konsultasi", { dokter: "x' OR 1=1 --" }).error, /ID akun dokter/);
  assert.match(p.saringan("konsultasi", { faskes: "fspkmdago000001" }).error, /hanya untuk jadwal dan pengukuran/);
  assert.match(p.saringan("kunjungan", { sumber: "faskes" }).error, /hanya untuk pengukuran/);
});

test("saringan jadwal dan pengukuran: faskes, status/sumber, tanggal", () => {
  assert.equal(p.saringan("jadwal", { faskes: "fspkmdago000001", status: "selesai_mandiri" }).faskes, "fspkmdago000001");
  assert.match(p.saringan("jadwal", { dokter: "dok000000000001" }).error, /hanya untuk konsultasi dan kunjungan/);
  assert.match(p.saringan("jadwal", { faskes: "DAGO" }).error, /ID fasilitas/);
  assert.equal(p.saringan("pengukuran", { sumber: "mandiri" }).sumber, "mandiri");
  assert.match(p.saringan("pengukuran", { sumber: "dokter" }).error, /sumber harus salah satu/);
  assert.match(p.saringan("pengukuran", { status: "selesai" }).error, /Pakai sumber/);
  assert.match(p.saringan("pengukuran", { sampai: "kemarin" }).error, /sampai harus tanggal/);
});

// ---------- Faskes ----------

test("layanan aktif = layanan yang punya jam, jam diurutkan per hari", () => {
  const layanan = [
    { id: "l1", name: "Penimbangan", layanan_rutin: true },
    { id: "l2", name: "Imunisasi", layanan_rutin: false },
    { id: "l3", name: "Konsultasi gizi", layanan_rutin: false },
  ];
  const jam = [
    { service: "l1", hari: 5, jam_mulai: "07:30", jam_selesai: "10:00", durasi_slot_menit: 30, kuota: 5 },
    { service: "l1", hari: 1, jam_mulai: "07:30", jam_selesai: "11:00", durasi_slot_menit: 30, kuota: 5 },
    { service: "l2", hari: 3, jam_mulai: "08:00", jam_selesai: "09:00", durasi_slot_menit: 60, kuota: 2 },
  ];
  const h = p.susunLayanan(layanan, jam);
  assert.equal(h.jumlah_layanan_tanpa_jam, 1);
  assert.deepEqual(h.layanan_aktif.map((l) => l.nama), ["Imunisasi", "Penimbangan"]);
  const timbang = h.layanan_aktif[1];
  assert.equal(timbang.layanan_rutin, true);
  assert.deepEqual(timbang.jam_per_hari.map((j) => `${j.nama_hari} ${j.jam_mulai}-${j.jam_selesai}`), ["Senin 07:30-11:00", "Jumat 07:30-10:00"]);
  assert.deepEqual(p.susunLayanan([], []), { layanan_aktif: [], jumlah_layanan_tanpa_jam: 0 });
});

test("saringan daftar faskes: jenis dan nama", () => {
  const daftar = [
    { id: "a", name: "UPTD Puskesmas Dago", type: "puskesmas" },
    { id: "b", name: "RS Contoh", type: "rumah_sakit" },
    { id: "c", name: "UPTD Puskesmas Sekeloa", type: "puskesmas" },
  ];
  assert.equal(p.saringFaskes(daftar, {}).length, 3);
  assert.deepEqual(p.saringFaskes(daftar, { type: "puskesmas" }).map((f) => f.id), ["a", "c"]);
  assert.deepEqual(p.saringFaskes(daftar, { q: "DAGO" }).map((f) => f.id), ["a"]);
  assert.deepEqual(p.saringFaskes(daftar, { type: "rumah_sakit", q: "dago" }), []);
});

test("semuaKunci membaca kunci bertingkat dalam objek dan array", () => {
  const k = p.semuaKunci({ items: [{ a: 1, b: { weight_kg: 2 } }], page: 1 });
  assert.deepEqual([...k].sort(), ["a", "b", "items", "page", "weight_kg"]);
});
