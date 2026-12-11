// Aturan pemantauan aktivitas oleh admin tanpa data kesehatan (kontrak 1.6.0).
// File ini murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan
// node --test (growth-service/tests/pantau.test.js). Query database ada di pantau_db.js.
//
// Prinsip privasi (UU 27/2022 tentang Pelindungan Data Pribadi; data kesehatan termasuk data
// pribadi yang bersifat spesifik, Pasal 4 ayat 2): admin hanya mendapat data yang perlu untuk
// memantau jalannya layanan (minimisasi data). Karena itu:
//   - setiap baris dibentuk dari daftar kunci yang diizinkan (KUNCI_*), bukan dari record utuh;
//   - query di pantau_db.js tidak memilih kolom kesehatan sama sekali;
//   - nama anak disamarkan di server; nama orang tua utuh karena admin perlu menghubungi pengguna.

const WIB_MS = 7 * 3600000;
const HARI_MS = 86400000;

// Kunci yang tidak boleh pernah muncul di respons admin (dipakai tes dan pemeriksaan respons).
// Data kesehatan pengukuran, isi konsultasi, keluhan, alamat lengkap, tanggal lahir, catatan.
const KUNCI_TERLARANG = [
  "weight_kg", "height_cm", "imt", "z_bb_u", "z_tb_u", "z_imt_u", "status_bb_u", "status_tb_u",
  "status_imt_u", "perlu_periksa", "kelompok_usia", "age_months", "koreksi_posisi_cm",
  "tinggi_terkoreksi_cm", "posisi_ukur", "catatan", "topic", "question", "body", "complaint",
  "address", "notes", "status_note", "birth_date", "sex", "child", "parent", "email", "phone",
];

// Kunci yang diizinkan per jenis pemantauan.
const KUNCI = {
  konsultasi: ["id", "dibuat", "status", "payment_status", "nama_dokter", "nama_orang_tua", "nama_anak",
    "umur_anak_tahun", "jumlah_pesan", "waktu_balasan_terakhir"],
  kunjungan: ["id", "waktu_kunjungan", "status", "payment_status", "nama_dokter", "nama_orang_tua", "nama_anak", "area"],
  jadwal: ["id", "waktu", "jenis", "status", "konfirmasi_hadir", "facility_id", "nama_faskes", "nama_layanan", "nama_anak"],
  pengukuran: ["id", "tanggal_ukur", "sumber", "facility_id", "nama_faskes", "nama_anak", "umur_anak_tahun"],
};

const STATUS = {
  konsultasi: ["menunggu_bayar", "terbuka", "ditangani", "ditutup", "dibatalkan"],
  kunjungan: ["menunggu", "diterima", "ditolak", "selesai", "dibatalkan"],
  jadwal: ["menunggu", "dikonfirmasi", "ditolak", "selesai", "selesai_mandiri", "dibatalkan"],
};
const SUMBER_UKUR = ["faskes", "mandiri", "catatan_orang_tua"];
const POLA_ID = /^[a-z0-9]{15}$/;
const POLA_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

// Nama anak disamarkan: huruf pertama dan terakhir, sisanya bintang ("Salsa" -> "S***a").
// Nama 1-2 huruf hanya menampilkan huruf pertama ("Al" -> "A*"), supaya nama tidak terlihat utuh.
// Spasi di tepi dibuang; spasi di tengah ikut menjadi bintang.
function samarkanNama(nama) {
  const h = Array.from(String(nama || "").trim());
  if (!h.length) return "";
  if (h.length === 1) return "*";
  if (h.length === 2) return `${h[0]}*`;
  return h[0] + "*".repeat(h.length - 2) + h[h.length - 1];
}

// Umur dalam tahun penuh pada tanggal tertentu (tanggal WIB). null kalau tanggal lahir kosong.
function umurTahun(lahir, pada) {
  const a = new Date(String(lahir || "").replace(" ", "T"));
  const b = pada instanceof Date ? pada : new Date(String(pada || "").replace(" ", "T"));
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return null;
  const tl = new Date(a.getTime() + WIB_MS);
  const tp = new Date(b.getTime() + WIB_MS);
  let umur = tp.getUTCFullYear() - tl.getUTCFullYear();
  const belumUlangTahun = tp.getUTCMonth() < tl.getUTCMonth() ||
    (tp.getUTCMonth() === tl.getUTCMonth() && tp.getUTCDate() < tl.getUTCDate());
  if (belumUlangTahun) umur--;
  return Math.max(0, umur);
}

// page dan perPage (bawaan 1 dan 30, perPage maksimal 100). Nilai tidak valid memakai bawaan.
function halaman(q) {
  const perPage = Math.min(100, Math.max(1, parseInt(q && q.perPage, 10) || 30));
  const page = Math.max(1, parseInt(q && q.page, 10) || 1);
  return { page, perPage, offset: (page - 1) * perPage };
}

const tanggalValid = (s) => POLA_TANGGAL.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const formatPb = (ms) => new Date(ms).toISOString().replace("T", " ");

// Rentang tanggal WIB dari ?dari=YYYY-MM-DD&sampai=YYYY-MM-DD (keduanya opsional, termasuk ujungnya).
// Mengembalikan { error } atau { awal, akhir } dalam format PocketBase UTC ("" kalau tidak dibatasi).
function rentangTanggal(dari, sampai) {
  const d = String(dari || "");
  const s = String(sampai || "");
  if (d && !tanggalValid(d)) return { error: "Parameter dari harus tanggal YYYY-MM-DD." };
  if (s && !tanggalValid(s)) return { error: "Parameter sampai harus tanggal YYYY-MM-DD." };
  if (d && s && d > s) return { error: "Parameter dari tidak boleh setelah sampai." };
  return {
    awal: d ? formatPb(new Date(`${d}T00:00:00Z`).getTime() - WIB_MS) : "",
    akhir: s ? formatPb(new Date(`${s}T00:00:00Z`).getTime() - WIB_MS + HARI_MS) : "",
  };
}

// Saringan per jenis. q = query string. Mengembalikan { error } atau
// { status, dokter, faskes, sumber, awal, akhir } (kosong = tidak disaring).
function saringan(jenis, q) {
  const p = q || {};
  const hasil = { status: "", dokter: "", faskes: "", sumber: "" };
  const status = String(p.status || "");
  if (status) {
    if (!STATUS[jenis]) return { error: "Parameter status tidak berlaku untuk pengukuran. Pakai sumber." };
    if (!STATUS[jenis].includes(status)) return { error: `Parameter status harus salah satu dari: ${STATUS[jenis].join(", ")}.` };
    hasil.status = status;
  }
  const dokter = String(p.dokter || "");
  if (dokter) {
    if (!["konsultasi", "kunjungan"].includes(jenis)) return { error: "Parameter dokter hanya untuk konsultasi dan kunjungan." };
    if (!POLA_ID.test(dokter)) return { error: "Parameter dokter harus ID akun dokter (15 huruf kecil/angka)." };
    hasil.dokter = dokter;
  }
  const faskes = String(p.faskes || "");
  if (faskes) {
    if (!["jadwal", "pengukuran"].includes(jenis)) return { error: "Parameter faskes hanya untuk jadwal dan pengukuran." };
    if (!POLA_ID.test(faskes)) return { error: "Parameter faskes harus ID fasilitas (15 huruf kecil/angka)." };
    hasil.faskes = faskes;
  }
  const sumber = String(p.sumber || "");
  if (sumber) {
    if (jenis !== "pengukuran") return { error: "Parameter sumber hanya untuk pengukuran." };
    if (!SUMBER_UKUR.includes(sumber)) return { error: `Parameter sumber harus salah satu dari: ${SUMBER_UKUR.join(", ")}.` };
    hasil.sumber = sumber;
  }
  const rentang = rentangTanggal(p.dari, p.sampai);
  if (rentang.error) return { error: rentang.error };
  return { ...hasil, awal: rentang.awal, akhir: rentang.akhir };
}

const atauNull = (v) => (v === undefined || v === null || v === "" ? null : v);

// Bentuk satu baris respons dari baris mentah query. Hanya kunci di KUNCI[jenis] yang keluar,
// apa pun isi baris mentahnya. sekarang = Date untuk umur anak (konsultasi).
function bentukBaris(jenis, b, sekarang) {
  let hasil;
  if (jenis === "konsultasi") {
    hasil = {
      id: b.id, dibuat: b.created, status: b.status, payment_status: atauNull(b.payment_status),
      nama_dokter: b.nama_dokter || "", nama_orang_tua: b.nama_orang_tua || "",
      nama_anak: samarkanNama(b.nama_anak), umur_anak_tahun: umurTahun(b.lahir_anak, sekarang),
      jumlah_pesan: Number(b.jumlah_pesan) || 0, waktu_balasan_terakhir: atauNull(b.waktu_balasan_terakhir),
    };
  } else if (jenis === "kunjungan") {
    hasil = {
      id: b.id, waktu_kunjungan: b.scheduled_at, status: b.status, payment_status: atauNull(b.payment_status),
      nama_dokter: b.nama_dokter || "", nama_orang_tua: b.nama_orang_tua || "",
      nama_anak: samarkanNama(b.nama_anak), area: b.area || "",
    };
  } else if (jenis === "jadwal") {
    hasil = {
      id: b.id, waktu: b.scheduled_at, jenis: b.jenis || "tambahan", status: b.status,
      konfirmasi_hadir: atauNull(b.konfirmasi_orang_tua), facility_id: b.facility_id || "",
      nama_faskes: b.facility_name || "", nama_layanan: b.service_name || "", nama_anak: samarkanNama(b.nama_anak),
    };
  } else if (jenis === "pengukuran") {
    hasil = {
      id: b.id, tanggal_ukur: b.measured_at, sumber: b.sumber || "",
      facility_id: atauNull(b.facility_id), nama_faskes: atauNull(b.facility_name),
      nama_anak: samarkanNama(b.nama_anak), umur_anak_tahun: umurTahun(b.lahir_anak, b.measured_at),
    };
  } else {
    throw new Error(`Jenis pemantauan tidak dikenal: ${jenis}`);
  }
  const keluar = {};
  for (const k of KUNCI[jenis]) keluar[k] = hasil[k];
  return keluar;
}

// Semua kunci (bertingkat) dalam sebuah nilai JSON, untuk memeriksa respons.
function semuaKunci(nilai, kumpulan) {
  const hasil = kumpulan || new Set();
  if (Array.isArray(nilai)) for (const v of nilai) semuaKunci(v, hasil);
  else if (nilai && typeof nilai === "object") {
    for (const k of Object.keys(nilai)) {
      hasil.add(k);
      semuaKunci(nilai[k], hasil);
    }
  }
  return hasil;
}

// ---- Faskes ----
const NAMA_HARI = ["", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

// Layanan aktif = layanan yang punya minimal satu jam layanan (bisa dipesan). layanan = [{ id, name,
// layanan_rutin, fee }], jam = [{ service, hari, jam_mulai, jam_selesai, durasi_slot_menit, kuota }].
// Mengembalikan { layanan_aktif: [{ id, nama, layanan_rutin, jam_per_hari: [...] }], jumlah_layanan_tanpa_jam }.
function susunLayanan(layanan, jam) {
  const aktif = [];
  let tanpaJam = 0;
  for (const l of layanan) {
    const milik = jam.filter((j) => j.service === l.id)
      .sort((x, y) => x.hari - y.hari || String(x.jam_mulai).localeCompare(String(y.jam_mulai)));
    if (!milik.length) {
      tanpaJam++;
      continue;
    }
    aktif.push({
      id: l.id, nama: l.name, layanan_rutin: Boolean(l.layanan_rutin),
      jam_per_hari: milik.map((j) => ({
        hari: j.hari, nama_hari: NAMA_HARI[j.hari] || "", jam_mulai: j.jam_mulai, jam_selesai: j.jam_selesai,
        durasi_slot_menit: j.durasi_slot_menit, kuota: j.kuota,
      })),
    });
  }
  aktif.sort((x, y) => String(x.nama).localeCompare(String(y.nama)));
  return { layanan_aktif: aktif, jumlah_layanan_tanpa_jam: tanpaJam };
}

// Saringan daftar faskes: ?type=puskesmas&q=dago (q mencari di nama, tanpa membedakan huruf besar).
function saringFaskes(daftar, q) {
  const p = q || {};
  const type = String(p.type || "");
  const cari = String(p.q || "").trim().toLowerCase();
  return daftar.filter((f) => (!type || f.type === type) && (!cari || String(f.name || "").toLowerCase().includes(cari)));
}

module.exports = {
  KUNCI_TERLARANG, KUNCI, STATUS, SUMBER_UKUR,
  samarkanNama, umurTahun, halaman, rentangTanggal, saringan, bentukBaris, semuaKunci,
  susunLayanan, saringFaskes,
};
