// Aturan bisnis growth-service untuk peran, jadwal pemeriksaan, home service, dan konsultasi.
// File ini murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan
// node --test (growth-service/tests/aturan.test.js). Hook di akses.js memanggil fungsi di sini
// lalu mengubah pesan error menjadi respons 400/403.

// Peran yang bisa dipilih saat daftar lewat aplikasi.
const PERAN = ["orang_tua", "petugas", "dokter"];
// Semua nilai role di users. admin (kontrak 1.5.0) hanya dibuat superuser lewat dashboard.
const SEMUA_PERAN = [...PERAN, "admin"];
const PESAN_DAFTAR_ADMIN = "Akun admin tidak bisa dibuat lewat pendaftaran. Akun admin hanya dibuat pengelola JejakTumbuh. Silakan daftar sebagai orang tua, dokter, atau petugas.";

// Status akun. Orang tua langsung aktif; dokter dan petugas menunggu verifikasi admin.
const STATUS_AKUN = ["aktif", "menunggu_verifikasi", "ditolak"];

// Field akun yang hanya boleh diubah admin (superuser), bukan oleh pemilik akun.
const BIDANG_AKUN_TERKUNCI = ["role", "facility_id", "status_akun", "alasan_penolakan"];

// Field profil publik dokter (disimpan di users, diubah sendiri oleh dokter).
const BIDANG_PROFIL_DOKTER = [
  "spesialisasi", "keterangan", "area_layanan", "biaya_home_service", "terima_konsultasi", "terima_home_service",
  "tempat_praktik", "biaya_konsultasi",
];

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
    // menunggu_bayar -> terbuka hanya lewat pembayaran (diisi server), bukan lewat field status.
    orang_tua: { menunggu_bayar: ["dibatalkan"], terbuka: ["ditutup"], ditangani: ["ditutup"] },
    dokter: { ditangani: ["ditutup"] },
  },
  // Penghubungan anak ke faskes: petugas fasilitas itu menerima atau menolak; orang tua
  // membatalkan pengajuan yang masih menunggu atau melepas hubungan yang sudah diterima.
  facility_links: {
    orang_tua: { menunggu: ["dibatalkan"], diterima: ["dilepas"] },
    petugas: { menunggu: ["diterima", "ditolak"] },
  },
};

// Field yang boleh diubah lewat PATCH oleh setiap peran. Field lain ditolak.
const BIDANG_BOLEH_UBAH = {
  facility_services: { petugas: ["name", "schedule", "fee", "layanan_rutin"] },
  service_hours: {
    petugas: ["hari", "jam_mulai", "jam_selesai", "durasi_slot_menit", "kuota"],
    dokter: ["hari", "jam_mulai", "jam_selesai", "durasi_slot_menit", "kuota"],
  },
  appointments: { orang_tua: ["status", "scheduled_at", "konfirmasi_orang_tua"], petugas: ["status", "status_note", "scheduled_at"] },
  // Biaya home service diambil otomatis dari profil dokter saat pesanan dibuat; tidak ada yang bisa mengubahnya.
  home_visits: { orang_tua: ["status", "payment_method", "payment_status"], dokter: ["status", "status_note"] },
  // Biaya konsultasi diambil dari profil dokter saat dibuat; pembayaran hanya oleh orang tua.
  consultations: { orang_tua: ["status", "payment_method", "payment_status"], dokter: ["status"] },
  facility_links: { orang_tua: ["status"], petugas: ["status", "alasan"] },
};

const NAMA_PERAN = { orang_tua: "orang tua", petugas: "petugas", dokter: "dokter", admin: "admin" };

// Spesialisasi dokter tetap wajib, berupa teks bebas (tidak ada daftar tetap di server), dengan
// minimal 3 huruf. Angka dan tanda baca tidak dihitung, jadi "123" atau "..." ditolak.
// Huruf = karakter yang punya bentuk huruf besar dan kecil berbeda (Latin, termasuk é dan ñ).
// Sengaja tidak memakai regex \p{L}: mesin JavaScript PocketBase (goja) tidak mendukungnya.
function jumlahHuruf(teks) {
  let n = 0;
  for (const c of String(teks || "")) if (c.toLowerCase() !== c.toUpperCase()) n++;
  return n;
}

// Profil dokter: spesialisasi wajib; kalau menerima home service, area layanan dan biaya wajib.
// profil berisi field BIDANG_PROFIL_DOKTER. Mengembalikan pesan error atau null.
function cekProfilDokter(profil) {
  if (jumlahHuruf(profil.spesialisasi) < 3) {
    return "Isi spesialisasi dokter (minimal 3 huruf), misalnya Dokter umum atau Dokter spesialis anak.";
  }
  if (profil.biaya_konsultasi !== undefined && profil.biaya_konsultasi !== null && profil.biaya_konsultasi !== "") {
    const b = Number(profil.biaya_konsultasi);
    if (!Number.isInteger(b) || b < 0) return "Biaya konsultasi harus bilangan bulat 0 atau lebih (0 berarti biaya belum dicantumkan).";
  }
  if (profil.terima_home_service) {
    if (String(profil.area_layanan || "").trim().length < 3) {
      return "Dokter yang menerima home service wajib mengisi area layanan (kecamatan atau kota).";
    }
    if (!(Number(profil.biaya_home_service) > 0)) {
      return "Dokter yang menerima home service wajib mengisi biaya home service (lebih dari 0).";
    }
  }
  return null;
}

// Pendaftaran lewat aplikasi: pengguna memilih role orang_tua, dokter, atau petugas.
//   orang_tua  langsung aktif, tanpa fasilitas dan tanpa profil dokter.
//   petugas    wajib memilih facility_id (dicek ke recommendation-service oleh hook),
//              status menunggu_verifikasi.
//   dokter     wajib mengisi profil dokter, status menunggu_verifikasi, tanpa fasilitas.
// Role kosong dianggap orang_tua (kompatibel dengan aplikasi lama).
// Mengembalikan { error } atau { role, status_akun, facility_id, profilDikosongkan }.
function aturPendaftaran(data) {
  const role = data.role || "orang_tua";
  if (role === "admin") return { error: PESAN_DAFTAR_ADMIN };
  if (!PERAN.includes(role)) return { error: `Role harus salah satu dari: ${PERAN.join(", ")}.` };
  if (role === "orang_tua") return { role, status_akun: "aktif", facility_id: "", profilDikosongkan: true };
  if (role === "petugas") {
    if (!data.facility_id) return { error: "Akun petugas wajib memilih fasilitas tempat bertugas (facility_id)." };
    return { role, status_akun: "menunggu_verifikasi", facility_id: data.facility_id, profilDikosongkan: true };
  }
  const err = cekProfilDokter(data);
  if (err) return { error: err };
  return { role, status_akun: "menunggu_verifikasi", facility_id: "", profilDikosongkan: false };
}

// Mengembalikan pesan error kalau pemilik akun mencoba mengubah field yang terkunci,
// atau akun selain dokter mengubah field profil dokter.
function cekUbahAkun(bidangBerubah, peran) {
  const terlarang = bidangBerubah.filter((b) => BIDANG_AKUN_TERKUNCI.includes(b));
  if (terlarang.length) return `Field ${terlarang.join(" dan ")} hanya bisa diubah admin.`;
  if (peran !== "dokter") {
    const profil = bidangBerubah.filter((b) => BIDANG_PROFIL_DOKTER.includes(b));
    if (profil.length) return `Field ${profil.join(", ")} hanya untuk akun dokter.`;
  }
  return null;
}

// Akun yang dibuat atau diubah superuser (dashboard): hanya petugas yang terhubung ke fasilitas.
// Dokter mandiri, orang tua, dan admin tidak punya facility_id (dikosongkan). Petugas wajib punya facility_id.
// Status kosong menjadi aktif (akun buatan admin). Menolak akun wajib menulis alasan_penolakan;
// alasan dikosongkan kalau status bukan ditolak.
// Mengembalikan { facility_id, status_akun, alasan_penolakan } yang harus disimpan, atau { error }.
function aturAkunAdmin(role, facilityId, statusAkun, alasan) {
  if (!SEMUA_PERAN.includes(role)) return { error: `Role harus salah satu dari: ${SEMUA_PERAN.join(", ")}.` };
  const status = statusAkun || "aktif";
  if (!STATUS_AKUN.includes(status)) return { error: `status_akun harus salah satu dari: ${STATUS_AKUN.join(", ")}.` };
  const teksAlasan = String(alasan || "").trim();
  if (status === "ditolak" && !teksAlasan) return { error: "Isi alasan_penolakan saat menolak akun." };
  const hasil = { status_akun: status, alasan_penolakan: status === "ditolak" ? teksAlasan : "" };
  if (role !== "petugas") return { ...hasil, facility_id: "" };
  if (!facilityId) return { error: "Akun petugas wajib dihubungkan ke satu fasilitas (facility_id)." };
  return { ...hasil, facility_id: facilityId };
}

// Pesan untuk akun yang belum aktif (dipakai semua aksi peran). null kalau akun aktif.
function pesanAkunBelumAktif(statusAkun, alasan) {
  if (statusAkun === "aktif") return null;
  if (statusAkun === "ditolak") {
    const a = String(alasan || "").trim();
    return a ? `Pendaftaran akunmu ditolak admin. Alasan: ${a}` : "Pendaftaran akunmu ditolak admin.";
  }
  return "Akunmu masih menunggu verifikasi admin.";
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

// Petugas yang menolak jadwal pemeriksaan wajib menulis alasannya di status_note;
// yang menolak pengajuan penghubungan faskes wajib menulis alasannya di alasan.
const FIELD_ALASAN = { appointments: "status_note", facility_links: "alasan" };
function cekAlasanTolak(jenis, dari, ke, catatan) {
  if (!FIELD_ALASAN[jenis] || ke !== "ditolak" || dari === ke) return null;
  if (!String(catatan || "").trim()) return `Isi alasan penolakan di field ${FIELD_ALASAN[jenis]}.`;
  return null;
}

// Memindahkan jadwal pemeriksaan (mengubah scheduled_at): hanya selama menunggu atau dikonfirmasi,
// tidak bersamaan dengan perubahan status lain, dan jadwal harus punya layanan (slot).
function cekPindahJadwal(statusLama, statusBaru, idLayanan) {
  if (!["menunggu", "dikonfirmasi"].includes(statusLama)) {
    return "Jadwal hanya bisa dipindah selama statusnya menunggu atau dikonfirmasi.";
  }
  if (statusBaru !== statusLama) return "Memindahkan jadwal tidak bisa digabung dengan perubahan status.";
  if (!idLayanan) return "Jadwal lama tanpa layanan tidak bisa dipindah. Buat jadwal baru dengan memilih slot.";
  return null;
}

// Perpindahan status dan konfirmasi jadwal pemeriksaan, dibedakan menurut jenis jadwal.
//   tambahan (dibuat orang tua): aturan TRANSISI.appointments biasa; tidak ada konfirmasi hadir.
//   wajib (dibuat sistem atau petugas):
//     orang tua  tidak bisa mengubah status (tidak bisa membatalkan); pilihannya konfirmasi hadir
//                (konfirmasi_orang_tua belum -> hadir, hanya saat dikonfirmasi), pindah slot, atau
//                ukur mandiri (lewat POST /api/measurements dengan appointment).
//     petugas    menunggu -> dikonfirmasi atau dibatalkan, dikonfirmasi -> selesai atau dibatalkan.
// lama dan baru berisi { status, konfirmasi_orang_tua }. Mengembalikan pesan error atau null.
const TRANSISI_WAJIB_PETUGAS = { menunggu: ["dikonfirmasi", "dibatalkan"], dikonfirmasi: ["selesai", "dibatalkan"] };
function cekUbahJadwalJenis(peran, jenis, lama, baru) {
  const konfirmasiBerubah = (lama.konfirmasi_orang_tua || "") !== (baru.konfirmasi_orang_tua || "");
  if (jenis !== "wajib") {
    if (konfirmasiBerubah) return "Konfirmasi hadir hanya untuk jadwal wajib.";
    return cekTransisi("appointments", peran, lama.status, baru.status);
  }
  if (peran === "orang_tua") {
    if (lama.status !== baru.status) {
      return "Jadwal wajib tidak bisa dibatalkan orang tua. Pilihannya: konfirmasi hadir, pindah ke slot lain, atau ukur mandiri.";
    }
    if (konfirmasiBerubah) {
      if (baru.konfirmasi_orang_tua !== "hadir") return "Konfirmasi hadir tidak bisa ditarik kembali. Pindahkan jadwal kalau tidak bisa hadir.";
      if (lama.status !== "dikonfirmasi") return "Konfirmasi hadir hanya untuk jadwal yang statusnya dikonfirmasi.";
    }
    return null;
  }
  if (peran === "petugas") {
    if (konfirmasiBerubah) return "Konfirmasi hadir hanya bisa diisi orang tua.";
    if (lama.status === baru.status) return null;
    if ((TRANSISI_WAJIB_PETUGAS[lama.status] || []).includes(baru.status)) return null;
    return `Status jadwal wajib tidak bisa diubah dari "${lama.status}" menjadi "${baru.status}" oleh akun petugas.`;
  }
  return `Akun ${NAMA_PERAN[peran] || peran} tidak boleh mengubah data ini.`;
}

// Sumber pengukuran dan jadwal yang terhubung. Mengembalikan { sumber } atau { error }.
//   orang tua tanpa jadwal          catatan_orang_tua
//   orang tua dengan jadwal wajib   mandiri (ukur mandiri), jadwal menunggu/dikonfirmasi, tanggal ukur
//                                   tidak sebelum bulan jadwal wajib
//   petugas dengan jadwal di faskesnya  faskes, jadwal dikonfirmasi
// jadwal = { child, jenis, status, facility_id, bulan_wajib } atau null; info = { child, peran,
// facility_auth, tanggal_ukur (YYYY-MM-DD) }.
// Orang tua boleh mencatat kapan saja tanpa jadwal (pencatatan bebas, sumber mandiri). Kalau
// appointment diisi, jadwal itu harus jadwal wajib milik anak yang sama dan akan ditandai
// selesai_mandiri. catatan_orang_tua hanya tersisa untuk data sebelum kontrak 1.4.1.
// Aturan hari H (kontrak 1.4.2): ukur sendiri untuk jadwal wajib hanya pada hari pemeriksaan, yaitu
// tanggal hari ini (WIB) dan tanggal measured_at (WIB) sama dengan tanggal scheduled_at (WIB).
// info.hari_ini, info.tanggal_ukur, dan jadwal.tanggal_jadwal adalah tanggal WIB YYYY-MM-DD.
// Petugas tetap wajib lewat jadwal di fasilitasnya (sumber faskes).
const PESAN_HARI_H = "Ukur sendiri untuk jadwal wajib hanya bisa dilakukan pada hari pemeriksaan.";

// true kalau hari ini dan tanggal ukur sama-sama tanggal jadwal (semua tanggal WIB).
function hariPemeriksaan(hariIni, tanggalUkur, tanggalJadwal) {
  return Boolean(tanggalJadwal) && hariIni === tanggalJadwal && tanggalUkur === tanggalJadwal;
}

function tentukanSumberUkur(info, jadwal) {
  if (info.peran === "orang_tua") {
    if (!jadwal) return { sumber: "mandiri" };
    if (jadwal.child !== info.child) return { error: "Jadwal ini bukan untuk anak yang dipilih." };
    if (jadwal.jenis !== "wajib") return { error: "Ukur mandiri hanya untuk jadwal pemeriksaan wajib." };
    if (!["menunggu", "dikonfirmasi"].includes(jadwal.status)) return { error: "Jadwal ini sudah selesai atau dibatalkan." };
    if (!hariPemeriksaan(info.hari_ini, info.tanggal_ukur, jadwal.tanggal_jadwal)) return { error: PESAN_HARI_H };
    return { sumber: "mandiri" };
  }
  if (info.peran === "petugas") {
    if (!jadwal) return { error: "Petugas mencatat pengukuran lewat jadwal pemeriksaan (appointment) di fasilitasnya." };
    if (jadwal.facility_id !== info.facility_auth) return { error: "Jadwal ini bukan di fasilitas Anda." };
    if (jadwal.child !== info.child) return { error: "Jadwal ini bukan untuk anak yang dipilih." };
    if (jadwal.status !== "dikonfirmasi") return { error: "Pengukuran faskes hanya untuk jadwal yang statusnya dikonfirmasi." };
    return { sumber: "faskes" };
  }
  return { error: "Akun ini tidak bisa menambah pengukuran." };
}

// Pengajuan penghubungan anak ke faskes. daftar = pengajuan anak itu yang sudah ada
// [{ id, facility_id, status }]. Satu anak hanya punya satu faskes aktif:
//   - anak yang sudah diterima di fasilitas yang sama tidak perlu mengajukan lagi (error);
//   - pengajuan menunggu sebelumnya (fasilitas mana pun) dibatalkan;
//   - hubungan diterima di fasilitas lain tetap berlaku sampai pengajuan baru diterima.
// Mengembalikan { error } atau { batalkan: [id, ...] }.
function rencanaPengajuan(daftar, facilityId) {
  if (daftar.some((l) => l.status === "diterima" && l.facility_id === facilityId)) {
    return { error: "Anak ini sudah terhubung ke fasilitas tersebut." };
  }
  return { batalkan: daftar.filter((l) => l.status === "menunggu").map((l) => l.id) };
}

// Setelah petugas menerima pengajuan: hubungan diterima lain milik anak itu dilepas dan
// pengajuan menunggu lain dibatalkan. Mengembalikan { dilepas: [id], dibatalkan: [id] }.
function akibatDiterima(daftar, idDiterima) {
  const lain = daftar.filter((l) => l.id !== idDiterima);
  return {
    dilepas: lain.filter((l) => l.status === "diterima").map((l) => l.id),
    dibatalkan: lain.filter((l) => l.status === "menunggu").map((l) => l.id),
  };
}

// Field yang disembunyikan dari respons untuk peran tertentu (dipakai hook onRecordEnrich).
//   children    petugas hanya melihat data dasar: nama, jenis kelamin, usia, pengukuran terakhir.
//   home_visits dokter baru melihat alamat lengkap setelah ia menerima pesanan (doctor = dirinya).
//               Sebelumnya hanya alamat kasar (area) yang terlihat.
function bidangTersembunyi(jenis, peran, info) {
  if (jenis === "children" && peran === "petugas") return ["parent", "birth_date", "facility_id", "facility_name"];
  if (jenis === "facility_links" && peran === "petugas") return ["parent"];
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
  if (!(baru.fee > 0)) return "Biaya kunjungan belum dicantumkan dokter, jadi belum bisa dibayar.";
  return null;
}

// Dokter yang dipilih orang tua untuk home service atau konsultasi harus aktif dan menerima
// layanan itu. dokter = { role, status_akun, terima_home_service, terima_konsultasi, biaya_home_service }.
// layanan: "home_service" atau "konsultasi". Mengembalikan pesan error atau null.
function cekDokterDipilih(dokter, layanan) {
  if (!dokter || dokter.role !== "dokter" || dokter.status_akun !== "aktif") return "Dokter yang dipilih tidak ditemukan.";
  if (layanan === "home_service") {
    if (!dokter.terima_home_service) return "Dokter yang dipilih tidak menerima home service.";
    if (!(dokter.biaya_home_service > 0)) return "Dokter yang dipilih belum mencantumkan biaya home service.";
  }
  if (layanan === "konsultasi" && !dokter.terima_konsultasi) return "Dokter yang dipilih tidak menerima konsultasi.";
  return null;
}

// ---- Pembayaran simulasi konsultasi (kontrak 1.5.1), mengikuti pola home_visits ----
// Konsultasi ke dokter dengan biaya_konsultasi > 0 dibuat menunggu_bayar (payment_status
// belum_bayar). Biaya 0 berarti biaya belum dicantumkan: langsung terbuka, payment_status kosong
// (tidak ada pembayaran, sama seperti home service berbiaya 0 yang tidak bisa dibayar).
// Selama menunggu_bayar atau dibatalkan (belum pernah dibayar), dokter tidak melihat konsultasi itu.
const STATUS_KONSULTASI_TERSEMBUNYI = ["menunggu_bayar", "dibatalkan"];
const BIDANG_BAYAR_KONSULTASI = ["fee", "payment_status", "payment_method", "paid_at"];

// Data awal pembayaran saat konsultasi dibuat. fee = biaya_konsultasi dokter.
function awalKonsultasi(fee) {
  const biaya = Number(fee) > 0 ? Number(fee) : 0;
  if (biaya > 0) return { fee: biaya, status: "menunggu_bayar", payment_status: "belum_bayar" };
  return { fee: 0, status: "terbuka", payment_status: "" };
}

// Klien tidak boleh mengirim field pembayaran saat membuka konsultasi. kunci = nama field di body.
function cekBidangBayarSaatBuat(kunci) {
  const dikirim = (kunci || []).filter((k) => BIDANG_BAYAR_KONSULTASI.includes(k));
  if (!dikirim.length) return null;
  return `Field ${dikirim.join(", ")} diisi server. Biaya konsultasi diambil dari profil dokter; bayar lewat PATCH setelah konsultasi dibuat.`;
}

// Membayar konsultasi: PATCH oleh orang tua pemilik dengan payment_method dan payment_status lunas.
// lama dan baru berisi { status, fee, payment_method, payment_status }.
// Mengembalikan pesan error atau null. Kalau baru.payment_status lunas dan tidak ada error,
// hook mengisi paid_at dan mengubah status menjadi terbuka.
function cekPembayaranKonsultasi(peran, lama, baru) {
  const bayarBerubah = (lama.payment_status || "") !== (baru.payment_status || "") || (lama.payment_method || "") !== (baru.payment_method || "");
  if (!bayarBerubah) return null;
  if (lama.payment_status === "lunas") return "Pembayaran yang sudah lunas tidak bisa diubah.";
  if (peran !== "orang_tua") return "Hanya orang tua yang bisa melakukan pembayaran.";
  if (lama.status === "dibatalkan") return "Konsultasi yang sudah dibatalkan tidak bisa dibayar.";
  if (lama.status !== "menunggu_bayar") return "Konsultasi ini tidak memerlukan pembayaran.";
  if (baru.status !== lama.status) return "Pembayaran tidak bisa digabung dengan perubahan status. Kirim payment_method dan payment_status saja.";
  if (baru.payment_status !== "lunas") return "Status pembayaran hanya bisa diubah menjadi lunas.";
  if (!baru.payment_method) return "Pilih metode pembayaran terlebih dahulu.";
  if (!(Number(baru.fee) > 0)) return "Biaya konsultasi belum dicantumkan dokter, jadi belum bisa dibayar.";
  return null;
}

// Pesan konsultasi: ditolak kalau konsultasi sudah ditutup, belum dibayar, atau dibatalkan, atau
// pengirim bukan orang tua pemilik atau dokter yang dipilih. Balasan pertama dokter yang dipilih
// menandai konsultasi "ditangani". Konsultasi yang tersembunyi dari dokter dibalas 404 ke dokter.
// Mengembalikan { error, kode? } atau { ditangani: true } atau {}.
function cekPesanKonsultasi(peran, idPengirim, konsultasi) {
  if (peran === "dokter" && STATUS_KONSULTASI_TERSEMBUNYI.includes(konsultasi.status)) {
    return { error: "Konsultasi tidak ditemukan.", kode: 404 };
  }
  if (konsultasi.status === "ditutup") return { error: "Konsultasi sudah ditutup." };
  if (konsultasi.status === "dibatalkan") return { error: "Konsultasi sudah dibatalkan." };
  if (peran === "orang_tua") {
    if (konsultasi.parent !== idPengirim) return { error: "Konsultasi ini bukan milik akun Anda." };
    if (konsultasi.status === "menunggu_bayar") return { error: "Selesaikan pembayaran konsultasi dulu sebelum mengirim pesan." };
    return {};
  }
  if (peran === "dokter") {
    if (konsultasi.doctor !== idPengirim) return { error: "Konsultasi ini ditujukan ke dokter lain." };
    return konsultasi.status === "terbuka" ? { ditangani: true } : {};
  }
  return { error: "Akun ini tidak bisa mengirim pesan konsultasi." };
}

module.exports = {
  PERAN, SEMUA_PERAN, PESAN_DAFTAR_ADMIN, STATUS_AKUN, jumlahHuruf, TRANSISI, BIDANG_BOLEH_UBAH, BIDANG_AKUN_TERKUNCI, BIDANG_PROFIL_DOKTER,
  PESAN_HARI_H, hariPemeriksaan,
  aturPendaftaran, cekProfilDokter, pesanAkunBelumAktif, cekUbahAkun, aturAkunAdmin, cekBidangUbah, cekTransisi, cekWaktuMendatang,
  cekPembayaran, cekDokterDipilih, cekPesanKonsultasi,
  STATUS_KONSULTASI_TERSEMBUNYI, BIDANG_BAYAR_KONSULTASI, awalKonsultasi, cekBidangBayarSaatBuat, cekPembayaranKonsultasi, cekAlasanTolak, bidangTersembunyi,
  rencanaPengajuan, akibatDiterima, cekPindahJadwal, cekUbahJadwalJenis, tentukanSumberUkur,
};
