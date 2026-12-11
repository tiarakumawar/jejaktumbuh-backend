// Aturan peran admin, penanda sudah dibaca, dan rentang waktu untuk ringkasan (kontrak 1.5.0).
// File ini murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan
// node --test (growth-service/tests/ringkasan.test.js). Bagian yang membaca database ada di
// ringkasan_db.js.

const WIB_MS = 7 * 3600000;
const HARI_MS = 86400000;

// ---- Peran admin ----
// Admin hanya mengelola akun dokter dan petugas: melihat daftar dan mengubah status_akun.
const PERAN_DIKELOLA_ADMIN = ["dokter", "petugas"];
const STATUS_AKUN = ["aktif", "menunggu_verifikasi", "ditolak"];
// Status yang boleh dipilih admin saat memverifikasi.
const STATUS_PILIHAN_ADMIN = ["aktif", "ditolak"];
const BIDANG_UBAH_ADMIN = ["status_akun", "alasan_penolakan"];
const MAKS_ALASAN = 300;

// Saring daftar akun untuk admin dari query ?status_akun=&role=.
// Mengembalikan { error } atau { status_akun: "" | nilai, role: [peran, ...] }.
function saringDaftarAkun(q) {
  const status = String((q && q.status_akun) || "");
  const role = String((q && q.role) || "");
  if (status && !STATUS_AKUN.includes(status)) {
    return { error: `Parameter status_akun harus salah satu dari: ${STATUS_AKUN.join(", ")}.` };
  }
  if (role && !PERAN_DIKELOLA_ADMIN.includes(role)) {
    return { error: `Parameter role harus dokter atau petugas. Admin hanya melihat akun ${PERAN_DIKELOLA_ADMIN.join(" dan ")}.` };
  }
  return { status_akun: status, role: role ? [role] : PERAN_DIKELOLA_ADMIN.slice() };
}

// Admin mengubah status akun orang lain. info = { adminId, target: { id, role }, body }.
// Mengembalikan { kode, error } (kode HTTP 400 atau 403) atau { status_akun, alasan_penolakan }.
//   - hanya field status_akun dan alasan_penolakan yang boleh dikirim (role, email, password,
//     nama, fasilitas, dan field lain ditolak 403);
//   - akun sendiri, akun admin lain, dan akun orang tua ditolak 403;
//   - status hanya aktif atau ditolak; ditolak wajib alasan, aktif mengosongkan alasan.
function cekUbahStatusOlehAdmin(info) {
  const body = info.body && typeof info.body === "object" && !Array.isArray(info.body) ? info.body : {};
  const lain = Object.keys(body).filter((k) => !BIDANG_UBAH_ADMIN.includes(k));
  if (lain.length) {
    return { kode: 403, error: `Admin hanya bisa mengubah status_akun dan alasan_penolakan, tidak bisa mengubah ${lain.join(", ")}.` };
  }
  const target = info.target;
  if (target.id === info.adminId) return { kode: 403, error: "Admin tidak bisa mengubah status akunnya sendiri." };
  if (target.role === "admin") return { kode: 403, error: "Admin tidak bisa mengubah status akun admin lain." };
  if (target.role === "orang_tua") {
    return { kode: 403, error: "Akun orang tua tidak dikelola admin. Admin hanya memverifikasi akun dokter dan petugas." };
  }
  if (!PERAN_DIKELOLA_ADMIN.includes(target.role)) return { kode: 403, error: "Admin hanya memverifikasi akun dokter dan petugas." };
  const status = typeof body.status_akun === "string" ? body.status_akun : "";
  if (!STATUS_PILIHAN_ADMIN.includes(status)) {
    return { kode: 400, error: "Isi status_akun dengan aktif atau ditolak." };
  }
  const alasan = typeof body.alasan_penolakan === "string" ? body.alasan_penolakan.trim() : "";
  if (status === "ditolak") {
    if (!alasan) return { kode: 400, error: "Isi alasan_penolakan saat menolak akun." };
    if (alasan.length > MAKS_ALASAN) return { kode: 400, error: `alasan_penolakan maksimal ${MAKS_ALASAN} karakter.` };
    return { status_akun: "ditolak", alasan_penolakan: alasan };
  }
  return { status_akun: "aktif", alasan_penolakan: "" };
}

// ---- Penanda sudah dibaca ----
// Field penanda per collection dan pihak yang boleh menandai.
//   consultations   orang tua pemilik -> dibaca_orang_tua_at, dokter yang dipilih -> dibaca_dokter_at
//   facility_links  orang tua pemilik -> dilihat_orang_tua_at (pengajuan yang ditolak)
//   home_visits     orang tua pemilik -> dilihat_orang_tua_at (status yang diubah dokter)
// rec = { parent, doctor, status }. Mengembalikan nama field, atau null kalau akun ini bukan pihak
// yang terlibat (dibalas 404 seperti data milik orang lain). Konsultasi yang belum dibayar
// (menunggu_bayar) atau dibatalkan tidak terlihat oleh dokter, jadi dokter juga tidak bisa menandainya.
const KONSULTASI_TERSEMBUNYI_DARI_DOKTER = ["menunggu_bayar", "dibatalkan"];
function bidangPenandaDibaca(jenis, peran, authId, rec) {
  if (peran === "orang_tua" && rec.parent === authId) {
    return jenis === "consultations" ? "dibaca_orang_tua_at" : "dilihat_orang_tua_at";
  }
  if (jenis === "consultations" && peran === "dokter" && rec.doctor && rec.doctor === authId &&
      !KONSULTASI_TERSEMBUNYI_DARI_DOKTER.includes(rec.status)) return "dibaca_dokter_at";
  return null;
}

// Waktu dalam format PocketBase dibandingkan sebagai teks (YYYY-MM-DD HH:MM:SS.sssZ), sama seperti
// filter SQL di ringkasan_db.js. Teks kosong berarti belum pernah dibaca.
const lebihBaru = (waktu, dibacaAt) => Boolean(waktu) && String(waktu) > String(dibacaAt || "");

// Apakah satu konsultasi "belum dibaca" bagi satu pihak: ada pesan dari pihak lain yang lebih baru
// dari waktu terakhir dibacanya. Bagi dokter, pertanyaan awal konsultasi dihitung pesan orang tua.
// konsultasi = { created, dibaca_orang_tua_at, dibaca_dokter_at }; pesan = [{ sender_role, created }].
function konsultasiBelumDibaca(pihak, konsultasi, pesan) {
  const dibaca = pihak === "dokter" ? konsultasi.dibaca_dokter_at : konsultasi.dibaca_orang_tua_at;
  const lawan = pihak === "dokter" ? "orang_tua" : "dokter";
  if (pihak === "dokter" && lebihBaru(konsultasi.created, dibaca)) return true;
  return (pesan || []).some((m) => m.sender_role === lawan && lebihBaru(m.created, dibaca));
}

// Pesanan home service yang statusnya diubah dokter dan belum dilihat orang tua.
function statusBelumDilihat(statusDiubahAt, dilihatAt) {
  return lebihBaru(statusDiubahAt, dilihatAt);
}

// Perubahan status home service yang perlu diberitahukan ke orang tua: perubahan oleh selain
// orang tua itu sendiri (dokter atau sistem). Membatalkan sendiri tidak dihitung.
function perluTandaiStatusDiubah(peranPengubah, statusLama, statusBaru) {
  return statusLama !== statusBaru && peranPengubah !== "orang_tua";
}

// ---- Rentang waktu (dalam format PocketBase, UTC) ----
const formatPb = (ms) => new Date(ms).toISOString().replace("T", " ");
const tanggalWib = (d) => new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);

// Hari ini menurut WIB: [00:00 WIB, 00:00 WIB besok).
function rentangHariIniWib(sekarang) {
  const awal = new Date(`${tanggalWib(sekarang)}T00:00:00Z`).getTime() - WIB_MS;
  return { tanggal: tanggalWib(sekarang), awal: formatPb(awal), akhir: formatPb(awal + HARI_MS) };
}

// Bulan ini menurut WIB: [tanggal 1 00:00 WIB, tanggal 1 bulan berikutnya 00:00 WIB).
function rentangBulanIniWib(sekarang) {
  const [th, bl] = tanggalWib(sekarang).split("-").map(Number);
  const awal = Date.UTC(th, bl - 1, 1) - WIB_MS;
  const akhir = Date.UTC(bl === 12 ? th + 1 : th, bl === 12 ? 0 : bl, 1) - WIB_MS;
  return { bulan: `${th}-${("0" + bl).slice(-2)}`, awal: formatPb(awal), akhir: formatPb(akhir) };
}

// Mulai sekarang sampai sekian hari ke depan: [sekarang, sekarang + hari).
function rentangKeDepan(sekarang, hari) {
  return { awal: formatPb(sekarang.getTime()), akhir: formatPb(sekarang.getTime() + hari * HARI_MS) };
}

module.exports = {
  PERAN_DIKELOLA_ADMIN, STATUS_PILIHAN_ADMIN, BIDANG_UBAH_ADMIN, KONSULTASI_TERSEMBUNYI_DARI_DOKTER,
  saringDaftarAkun, cekUbahStatusOlehAdmin,
  bidangPenandaDibaca, konsultasiBelumDibaca, statusBelumDilihat, perluTandaiStatusDiubah,
  rentangHariIniWib, rentangBulanIniWib, rentangKeDepan, formatPb,
};
