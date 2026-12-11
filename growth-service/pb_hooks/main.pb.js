/// <reference path="../pb_data/types.d.ts" />
// Hook growth-service: setiap kali data pengukuran dibuat atau diubah,
// cek isinya lalu hitung usia, z-score, dan status gizi secara otomatis.
// Catatan: kode di dalam handler PocketBase berjalan terpisah, jadi semua
// require() harus ditulis DI DALAM handler.

// ---- Status akun ----
// Akun dokter dan petugas yang belum diverifikasi admin (atau ditolak) bisa login dan membaca
// profilnya sendiri, tetapi tidak bisa membaca data peran. Aksi tulis dijaga wajibPeran/wajibAktif
// di akses.js. Pesannya: "Akunmu masih menunggu verifikasi admin." atau alasan penolakan.
onRecordsListRequest((e) => {
  require(`${__hooks}/akses.js`).wajibAktif(e);
  e.next();
}, "children", "measurements", "appointments", "home_visits", "consultations", "consultation_messages", "snack_logs", "facility_links");

onRecordViewRequest((e) => {
  require(`${__hooks}/akses.js`).wajibAktif(e);
  e.next();
}, "children", "measurements", "appointments", "home_visits", "consultations", "consultation_messages", "snack_logs", "facility_links");

// Pengukuran: orang tua pemilik anak (sumber mandiri, dengan atau tanpa jadwal wajib)
// dan petugas lewat jadwal di fasilitasnya (sumber faskes). Mengubah dan menghapus hanya orang tua,
// kecuali pengukuran faskes. Dokter terkait hanya membaca (rule), jadi perubahan darinya dibalas 403.
onRecordCreateRequest((e) => {
  const akses = require(`${__hooks}/akses.js`);
  const info = akses.siapkanPengukuran(e);
  require(`${__hooks}/handler.js`).hitung(e);
  e.next();
  akses.setelahPengukuran(info);
}, "measurements");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahPengukuran(e);
  require(`${__hooks}/handler.js`).hitung(e);
  e.next();
}, "measurements");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).hapusPengukuran(e);
  e.next();
}, "measurements");

// Pemilik profil anak selalu diisi otomatis dengan akun yang sedang login,
// supaya orang tua tidak bisa membuat profil atas nama akun lain.
// Tanggal lahir dicek: tidak di masa depan dan usia anak maksimal 228 bulan.
// facility_id anak tidak bisa diisi langsung; diisi saat petugas menerima pengajuan (facility_links).
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPeran(e, ["orang_tua"], "membuat profil anak");
  if (e.auth?.collection().name === "users") {
    e.record.set("parent", e.auth.id);
  }
  const { cekAnak } = require(`${__hooks}/handler.js`);
  cekAnak(e, false);
  require(`${__hooks}/akses.js`).tolakFasilitasAnak(e, false);
  e.next();
}, "children");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "mengubah profil anak");
  const { cekAnak } = require(`${__hooks}/handler.js`);
  cekAnak(e, true);
  require(`${__hooks}/akses.js`).tolakFasilitasAnak(e, true);
  e.next();
}, "children");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "menghapus profil anak");
  e.next();
}, "children");

// Petugas hanya melihat data dasar anak (nama, jenis kelamin, usia, pengukuran terakhir).
onRecordEnrich((e) => {
  require(`${__hooks}/akses.js`).sembunyikanBidang(e, "children");
  e.next();
}, "children");

// ---- Peran pengguna (orang_tua, petugas, dokter, admin) ----
// Saat daftar, pengguna memilih role orang_tua, petugas, atau dokter (admin ditolak; akun admin
// hanya dibuat superuser). Orang tua langsung aktif; dokter dan petugas menunggu verifikasi admin. Role, facility_id, status_akun, dan alasan_penolakan hanya bisa diubah admin;
// pemilik akun boleh mengubah nama, telepon, alamat, kata sandi, dan (dokter) profil dokter.
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanAkunBaru(e);
  e.next();
}, "users");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahAkun(e);
  e.next();
}, "users");

// ---- Penghubungan anak ke faskes: diajukan orang tua, diterima/ditolak petugas fasilitas itu ----
onRecordCreateRequest((e) => {
  const akses = require(`${__hooks}/akses.js`);
  akses.siapkanPengajuan(e);
  e.next();
  akses.setelahPengajuan(e);
}, "facility_links");

onRecordUpdateRequest((e) => {
  const akses = require(`${__hooks}/akses.js`);
  const info = akses.cekUbahPengajuan(e);
  e.next();
  akses.setelahUbahPengajuan(e, info);
}, "facility_links");

// Petugas tidak melihat ID akun orang tua; ia melihat nama, jenis kelamin, dan usia anak.
onRecordEnrich((e) => {
  require(`${__hooks}/akses.js`).sembunyikanBidang(e, "facility_links");
  e.next();
}, "facility_links");

// ---- Layanan fasilitas: dikelola petugas fasilitas itu, dibaca semua orang ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanLayanan(e);
  e.next();
}, "facility_services");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahLayanan(e);
  e.next();
}, "facility_services");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPeran(e, ["petugas"], "menghapus layanan fasilitas");
  e.next();
}, "facility_services");

// Biaya 0 = biaya belum dicantumkan (bukan gratis); respons diberi fee_keterangan.
onRecordEnrich((e) => {
  require(`${__hooks}/akses.js`).keteranganBiayaLayanan(e);
  e.next();
}, "facility_services");

// ---- Jam layanan (slot): layanan fasilitas oleh petugas, jadwal praktik oleh dokter ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanJamLayanan(e);
  e.next();
}, "service_hours");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahJamLayanan(e);
  e.next();
}, "service_hours");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).hapusJamLayanan(e);
  e.next();
}, "service_hours");

// Daftar dokter aktif (profil publik saja) dan slot home service seorang dokter (publik).
// Lewat gateway: GET /api/doctors?konsultasi=1&home_service=1, GET /api/doctors/{id},
// GET /api/doctors/{id}/slots
routerAdd("GET", "/api/doctors", (e) => {
  return require(`${__hooks}/akses.js`).daftarDokter(e);
});

routerAdd("GET", "/api/doctors/{id}", (e) => {
  return require(`${__hooks}/akses.js`).detailDokter(e);
});

routerAdd("GET", "/api/doctors/{id}/slots", (e) => {
  return require(`${__hooks}/akses.js`).daftarSlotDokter(e);
});

// Slot tersedia satu layanan fasilitas (publik). Lewat gateway: GET /api/service-slots
routerAdd("GET", "/api/service-slots", (e) => {
  return require(`${__hooks}/akses.js`).daftarSlotLayanan(e);
});

// ---- Jadwal pemeriksaan: tambahan dari orang tua, wajib dari sistem (cron) atau petugas ----
onRecordCreateRequest((e) => {
  const akses = require(`${__hooks}/akses.js`);
  const info = akses.siapkanJadwal(e);
  e.next();
  if (info) akses.cekKuotaSetelahSimpan("appointments", info.pemilik, e.record, info.kuota);
}, "appointments");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahJadwal(e);
  e.next();
}, "appointments");

// ---- Home service: orang tua memilih dokter dan slot; dokter itu menerima/menolak/menyelesaikan; bayar simulasi ----
onRecordCreateRequest((e) => {
  const akses = require(`${__hooks}/akses.js`);
  const info = akses.siapkanKunjungan(e);
  e.next();
  if (info) akses.cekKuotaSetelahSimpan("home_visits", info.pemilik, e.record, info.kuota);
}, "home_visits");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahKunjungan(e);
  e.next();
}, "home_visits");

// Alamat lengkap disembunyikan dari dokter sampai ia menerima pesanan (alamat kasar tetap terlihat).
onRecordEnrich((e) => {
  require(`${__hooks}/akses.js`).sembunyikanBidang(e, "home_visits");
  e.next();
}, "home_visits");

// ---- Konsultasi asinkron: orang tua memilih dokter, hanya dokter itu yang membalas dalam satu utas ----
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanKonsultasi(e);
  e.next();
}, "consultations");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).cekUbahKonsultasi(e);
  e.next();
}, "consultations");

onRecordCreateRequest((e) => {
  const akses = require(`${__hooks}/akses.js`);
  const info = akses.siapkanPesan(e);
  e.next();
  akses.setelahPesan(info);
}, "consultation_messages");

// belum_dibaca (true/false) untuk orang tua pemilik dan dokter yang dipilih: ada pesan dari pihak
// lain yang lebih baru dari waktu terakhir ia menandai dibaca.
onRecordEnrich((e) => {
  require(`${__hooks}/ringkasan_db.js`).tandaBelumDibaca(e);
  e.next();
}, "consultations");

// ---- Penanda sudah dibaca (kontrak 1.5.0), hanya pihak yang terlibat ----
// Konsultasi: orang tua pemilik atau dokter yang dipilih. Pengajuan faskes dan home service: orang tua.
routerAdd("POST", "/api/consultations/{id}/dibaca", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).tandaiDibaca(e, "consultations");
});
routerAdd("POST", "/api/facility-links/{id}/dibaca", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).tandaiDibaca(e, "facility_links");
});
routerAdd("POST", "/api/home-visits/{id}/dibaca", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).tandaiDibaca(e, "home_visits");
});

// ---- Ringkasan angka untuk badge notifikasi dan dashboard, sesuai peran yang login ----
// Lewat gateway: GET /api/ringkasan-saya (tidak di-cache)
routerAdd("GET", "/api/ringkasan-saya", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).ringkasanSaya(e);
});

// ---- Peran admin (kontrak 1.5.0): hanya akun dokter dan petugas, dan angka ringkasan ----
// Akun admin dibuat superuser lewat dashboard (pendaftaran dengan role admin ditolak).
// Admin tidak bisa membaca record mentah anak, pengukuran, konsultasi, atau pesanan lewat endpoint
// collection (rule tidak memberi akses ke role admin, karena record itu memuat data kesehatan), dan
// tidak bisa mengubah role, email, atau kata sandi orang lain. Pemantauan aktivitas tanpa data
// kesehatan ada di /api/admin/pantau/* dan /api/admin/faskes (kontrak 1.6.0, di bawah).
// Lewat gateway: GET /api/admin/akun, PATCH /api/admin/akun/{id}, GET /api/admin/ringkasan
routerAdd("GET", "/api/admin/akun", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).daftarAkun(e);
});
routerAdd("PATCH", "/api/admin/akun/{id}", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).ubahStatusAkun(e);
});
routerAdd("GET", "/api/admin/ringkasan", (e) => {
  return require(`${__hooks}/ringkasan_db.js`).ringkasanAdmin(e);
});

// ---- Pemantauan aktivitas oleh admin tanpa data kesehatan (kontrak 1.6.0), hanya baca ----
// Tanpa berat, tinggi, IMT, z-score, status gizi, topik, pertanyaan, isi pesan, keluhan, dan alamat
// lengkap; nama anak disamarkan di server (pantau.js). Lewat gateway (prefix /api/admin/, tanpa cache):
// GET /api/admin/pantau/konsultasi, /kunjungan, /jadwal, /pengukuran, GET /api/admin/faskes[/{id}]
routerAdd("GET", "/api/admin/pantau/konsultasi", (e) => {
  return require(`${__hooks}/pantau_db.js`).daftarPantau(e, "konsultasi");
});
routerAdd("GET", "/api/admin/pantau/kunjungan", (e) => {
  return require(`${__hooks}/pantau_db.js`).daftarPantau(e, "kunjungan");
});
routerAdd("GET", "/api/admin/pantau/jadwal", (e) => {
  return require(`${__hooks}/pantau_db.js`).daftarPantau(e, "jadwal");
});
routerAdd("GET", "/api/admin/pantau/pengukuran", (e) => {
  return require(`${__hooks}/pantau_db.js`).daftarPantau(e, "pengukuran");
});
routerAdd("GET", "/api/admin/faskes", (e) => {
  return require(`${__hooks}/pantau_db.js`).daftarFaskes(e);
});
routerAdd("GET", "/api/admin/faskes/{id}", (e) => {
  return require(`${__hooks}/pantau_db.js`).detailFaskes(e);
});

// ---- Riwayat jajan dari CekJajan (MandaBita) ----
// Dicatat dan diubah hanya oleh orang tua pemilik anak; dokter terkait hanya membaca (rule).
onRecordCreateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanJajan(e, false);
  e.next();
}, "snack_logs");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/akses.js`).siapkanJajan(e, true);
  e.next();
}, "snack_logs");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/akses.js`).wajibPemilikAnak(e, "menghapus riwayat jajan");
  e.next();
}, "snack_logs");

// Ringkasan gula, natrium, dan lemak dari jajanan satu anak dalam rentang tanggal.
// Lewat gateway: GET /api/snack-summary?child=ID&from=YYYY-MM-DD&to=YYYY-MM-DD
routerAdd("GET", "/api/snack-summary", (e) => {
  return require(`${__hooks}/akses.js`).ringkasanJajan(e);
});

// ---- Panduan ukur mandiri (publik, statis, setiap bagian mencantumkan sumber resmi) ----
// Lewat gateway: GET /api/panduan-ukur atau /api/panduan-ukur?usia_bulan=18
routerAdd("GET", "/api/panduan-ukur", (e) => {
  const q = e.requestInfo().query || {};
  let usia = null;
  if (q.usia_bulan !== undefined && q.usia_bulan !== "") {
    usia = Number(q.usia_bulan);
    if (!Number.isInteger(usia) || usia < 0 || usia > 228) {
      throw new BadRequestError("Parameter usia_bulan harus bilangan bulat 0 sampai 228.");
    }
  }
  return e.json(200, require(`${__hooks}/panduan_ukur.js`).panduanUntukUsia(usia));
});

// ---- Jadwal pemeriksaan wajib otomatis ----
// Sekali sehari pukul 18:00 UTC (01:00 WIB): setiap anak yang terhubung (diterima) ke faskes dan
// belum punya jadwal wajib di bulan ini (kalau masih ada slot) atau bulan berikutnya mendapat jadwal
// wajib di slot tersedia pertama pada layanan rutin faskes itu. Frekuensinya di jadwal_wajib.js.
cronAdd("jadwal_wajib_bulanan", "0 18 * * *", () => {
  require(`${__hooks}/jadwal_wajib_db.js`).jalankanAman(new Date());
});

// Jadwal wajib berikutnya untuk satu anak, dengan pilihan aksi orang tua.
// Lewat gateway: GET /api/next-checkup?child=ID
routerAdd("GET", "/api/next-checkup", (e) => {
  return require(`${__hooks}/jadwal_wajib_db.js`).jadwalBerikutnya(e);
});

// Pemicu cron untuk pengujian, HANYA aktif kalau variabel lingkungan JEJAK_UJI_CRON=1 (diisi saat
// deploy staging untuk uji, tidak pernah di production) dan hanya untuk superuser. Route ini tidak
// dibuka di gateway, jadi hanya bisa dipanggil langsung ke port PocketBase (jaringan lokal).
// POST /api/uji/jadwal-wajib?sekarang=2027-01-01T00:00:00Z (opsional, tidak boleh di masa lalu)
if ($os.getenv("JEJAK_UJI_CRON") === "1") {
  routerAdd("POST", "/api/uji/jadwal-wajib", (e) => {
    return require(`${__hooks}/jadwal_wajib_db.js`).pemicuUji(e);
  }, $apis.requireSuperuserAuth());
}
