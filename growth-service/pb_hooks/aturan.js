// Aturan bisnis growth-service untuk peran, jadwal pemeriksaan, home service, dan konsultasi.
// File ini murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan
// node --test (growth-service/tests/aturan.test.js). Hook di akses.js memanggil fungsi di sini
// lalu mengubah pesan error menjadi respons 400/403.

const PERAN = ["orang_tua", "petugas", "dokter"];
const PERAN_PENDAFTARAN = "orang_tua";

// Field akun yang hanya boleh diubah admin (superuser), bukan oleh pemilik akun.
const BIDANG_AKUN_TERKUNCI = ["role", "facility_id"];

// Perpindahan status yang boleh dilakukan setiap peran: { statusAsal: [statusTujuan, ...] }.
const TRANSISI = {
  appointments: {
    orang_tua: { menunggu: ["dibatalkan"], dikonfirmasi: ["dibatalkan"] },
    petugas: { menunggu: ["dikonfirmasi", "ditolak"], dikonfirmasi: ["selesai", "ditolak"] },
  },
  home_visits: {
    // Orang tua hanya bisa membatalkan sebelum pesanan diterima dokter.
    orang_tua: { menunggu: ["dibatalkan"] },
    dokter: { menunggu: ["diterima", "ditolak"], diterima: ["selesai"] },
  },
  consultations: {
    orang_tua: { terbuka: ["ditutup"], ditangani: ["ditutup"] },
    dokter: { ditangani: ["ditutup"] },
  },
};

// Field yang boleh diubah lewat PATCH oleh setiap peran. Field lain ditolak.
const BIDANG_BOLEH_UBAH = {
  facility_services: { petugas: ["name", "schedule", "fee"] },
  appointments: { orang_tua: ["status"], petugas: ["status", "status_note"] },
  home_visits: { orang_tua: ["status", "payment_method", "payment_status"], dokter: ["status", "status_note", "fee"] },
  consultations: { orang_tua: ["status"], dokter: ["status"] },
};

const NAMA_PERAN = { orang_tua: "orang tua", petugas: "petugas", dokter: "dokter" };

// Peran akun baru yang mendaftar sendiri lewat aplikasi selalu orang_tua,
// apa pun nilai role yang dikirim.
function peranAkunBaru() {
  return PERAN_PENDAFTARAN;
}

// Mengembalikan pesan error kalau pemilik akun mencoba mengubah field yang terkunci.
function cekUbahAkun(bidangBerubah) {
  const terlarang = bidangBerubah.filter((b) => BIDANG_AKUN_TERKUNCI.includes(b));
  if (terlarang.length) return `Field ${terlarang.join(" dan ")} hanya bisa diubah admin.`;
  return null;
}

// Akun yang dibuat atau diubah admin (superuser): hanya petugas yang terhubung ke fasilitas.
// Dokter mandiri dan orang tua tidak punya facility_id (dikosongkan). Petugas wajib punya facility_id.
// Mengembalikan { facility_id } yang harus disimpan, atau { error }.
function aturAkunAdmin(role, facilityId) {
  if (!PERAN.includes(role)) return { error: `Role harus salah satu dari: ${PERAN.join(", ")}.` };
  if (role !== "petugas") return { facility_id: "" };
  if (!facilityId) return { error: "Akun petugas wajib dihubungkan ke satu fasilitas (facility_id)." };
  return { facility_id: facilityId };
}

// Mengembalikan pesan error kalau ada field yang tidak boleh diubah peran ini.
function cekBidangUbah(jenis, peran, bidangBerubah) {
  const boleh = (BIDANG_BOLEH_UBAH[jenis] || {})[peran];
  if (!boleh) return `Akun ${NAMA_PERAN[peran] || peran} tidak boleh mengubah data ini.`;
  const terlarang = bidangBerubah.filter((b) => !boleh.includes(b));
  if (terlarang.length) return `Akun ${NAMA_PERAN[peran] || peran} tidak boleh mengubah field ${terlarang.join(", ")}.`;
  return null;
}

// Mengembalikan pesan error kalau perpindahan status tidak diizinkan untuk peran ini.
function cekTransisi(jenis, peran, dari, ke) {
  if (dari === ke) return null;
  const tabel = (TRANSISI[jenis] || {})[peran] || {};
  const tujuan = tabel[dari] || [];
  if (tujuan.includes(ke)) return null;
  return `Status tidak bisa diubah dari "${dari}" menjadi "${ke}" oleh akun ${NAMA_PERAN[peran] || peran}.`;
}

// Petugas yang menolak jadwal pemeriksaan wajib menulis alasannya di status_note.
function cekAlasanTolak(jenis, dari, ke, catatan) {
  if (jenis !== "appointments" || ke !== "ditolak" || dari === ke) return null;
  if (!String(catatan || "").trim()) return "Isi alasan penolakan di status_note.";
  return null;
}

// Field yang disembunyikan dari respons untuk peran tertentu (dipakai hook onRecordEnrich).
//   children    petugas hanya melihat data dasar: nama, jenis kelamin, usia, pengukuran terakhir.
//   home_visits dokter baru melihat alamat lengkap setelah ia menerima pesanan (doctor = dirinya).
//               Sebelumnya hanya alamat kasar (area) yang terlihat.
function bidangTersembunyi(jenis, peran, info) {
  if (jenis === "children" && peran === "petugas") return ["parent", "birth_date", "facility_id", "facility_name"];
  if (jenis === "home_visits" && peran === "dokter" && info.doctor !== info.authId) return ["address"];
  return [];
}

// Waktu jadwal (pemeriksaan atau kunjungan) harus di masa depan, dengan toleransi 5 menit.
function cekWaktuMendatang(waktu, sekarang) {
  if (!(waktu instanceof Date) || isNaN(waktu.getTime())) return "Waktu jadwal wajib diisi dengan format tanggal yang benar.";
  if (waktu.getTime() < sekarang.getTime() - 5 * 60000) return "Waktu jadwal tidak boleh di masa lalu.";
  return null;
}

// Aturan pembayaran simulasi home service. lama dan baru berisi
// { status, fee, payment_method, payment_status }. Mengembalikan pesan error atau null.
function cekPembayaran(peran, lama, baru) {
  const bayarBerubah = lama.payment_status !== baru.payment_status || lama.payment_method !== baru.payment_method;
  if (lama.payment_status === "lunas" && bayarBerubah) return "Pembayaran yang sudah lunas tidak bisa diubah.";
  if (lama.payment_status === "lunas" && baru.status === "dibatalkan" && lama.status !== "dibatalkan") {
    return "Pesanan yang sudah dibayar tidak bisa dibatalkan.";
  }
  if (!bayarBerubah) return null;
  if (peran !== "orang_tua") return "Hanya orang tua yang bisa melakukan pembayaran.";
  if (baru.payment_status !== "lunas") return "Status pembayaran hanya bisa diubah menjadi lunas.";
  if (!["diterima", "selesai"].includes(baru.status)) return "Pembayaran hanya bisa dilakukan setelah dokter menerima pesanan.";
  if (!baru.payment_method) return "Pilih metode pembayaran terlebih dahulu.";
  if (!(baru.fee > 0)) return "Biaya kunjungan belum ditentukan dokter.";
  return null;
}

// Dokter wajib mengisi biaya (lebih dari 0) saat menerima pesanan home service.
// Biaya hanya boleh diubah saat menerima, tidak sesudahnya.
function cekBiayaKunjungan(lama, baru) {
  if (lama.fee !== baru.fee && !(lama.status === "menunggu" && baru.status === "diterima")) {
    return "Biaya hanya bisa diisi saat menerima pesanan.";
  }
  if (lama.status === "menunggu" && baru.status === "diterima" && !(baru.fee > 0)) {
    return "Isi biaya kunjungan (lebih dari 0) saat menerima pesanan.";
  }
  return null;
}

// Pesan konsultasi: ditolak kalau konsultasi sudah ditutup, atau dokter lain sudah menangani.
// Mengembalikan { error } atau { ambil: true } kalau dokter ini menjadi penangan konsultasi.
function cekPesanKonsultasi(peran, idPengirim, konsultasi) {
  if (konsultasi.status === "ditutup") return { error: "Konsultasi sudah ditutup." };
  if (peran === "orang_tua") {
    if (konsultasi.parent !== idPengirim) return { error: "Konsultasi ini bukan milik akun Anda." };
    return {};
  }
  if (peran === "dokter") {
    if (!konsultasi.doctor) return { ambil: true };
    if (konsultasi.doctor !== idPengirim) return { error: "Konsultasi ini sudah ditangani dokter lain." };
    return {};
  }
  return { error: "Akun ini tidak bisa mengirim pesan konsultasi." };
}

module.exports = {
  PERAN, TRANSISI, BIDANG_BOLEH_UBAH, BIDANG_AKUN_TERKUNCI,
  peranAkunBaru, cekUbahAkun, aturAkunAdmin, cekBidangUbah, cekTransisi, cekWaktuMendatang,
  cekPembayaran, cekBiayaKunjungan, cekPesanKonsultasi, cekAlasanTolak, bidangTersembunyi,
};
