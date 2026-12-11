// Tes aturan peran dan status (aturan.js) tanpa PocketBase.
// Jalankan dari folder jejaktumbuh-backend:  node --test growth-service/tests/aturan.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const a = require("../pb_hooks/aturan.js");

// ---------- Peran dan edit profil ----------

const PROFIL_DOKTER = {
  spesialisasi: "Dokter umum", keterangan: "", area_layanan: "Coblong, Kota Bandung",
  biaya_home_service: 150000, terima_konsultasi: true, terima_home_service: true,
};

test("daftar orang tua: langsung aktif, tanpa fasilitas; role kosong dianggap orang tua", () => {
  assert.deepEqual(a.aturPendaftaran({ role: "orang_tua", facility_id: "fspkmdago000001" }),
    { role: "orang_tua", status_akun: "aktif", facility_id: "", profilDikosongkan: true });
  assert.equal(a.aturPendaftaran({}).role, "orang_tua");
  assert.equal(a.aturPendaftaran({}).status_akun, "aktif");
});

test("daftar petugas: wajib memilih fasilitas, status menunggu verifikasi", () => {
  const h = a.aturPendaftaran({ role: "petugas", facility_id: "fspkmdago000001" });
  assert.equal(h.status_akun, "menunggu_verifikasi");
  assert.equal(h.facility_id, "fspkmdago000001");
  assert.match(a.aturPendaftaran({ role: "petugas" }).error, /wajib memilih fasilitas/);
});

test("daftar dokter: wajib profil, status menunggu verifikasi, tanpa fasilitas", () => {
  const h = a.aturPendaftaran({ role: "dokter", facility_id: "fspkmdago000001", ...PROFIL_DOKTER });
  assert.deepEqual(h, { role: "dokter", status_akun: "menunggu_verifikasi", facility_id: "", profilDikosongkan: false });
  assert.match(a.aturPendaftaran({ role: "dokter" }).error, /spesialisasi/);
  assert.match(a.aturPendaftaran({ role: "dokter", ...PROFIL_DOKTER, area_layanan: "" }).error, /area layanan/);
  assert.match(a.aturPendaftaran({ role: "dokter", ...PROFIL_DOKTER, biaya_home_service: 0 }).error, /biaya home service/);
  // Dokter yang hanya menerima konsultasi tidak wajib area dan biaya
  assert.equal(a.aturPendaftaran({ role: "dokter", spesialisasi: "Dokter umum", terima_konsultasi: true }).error, undefined);
});

test("daftar dengan role admin ditolak dengan pesan ramah; role tidak dikenal ditolak", () => {
  const h = a.aturPendaftaran({ role: "admin" });
  assert.equal(h.error, a.PESAN_DAFTAR_ADMIN);
  assert.match(h.error, /tidak bisa dibuat lewat pendaftaran/);
  assert.match(h.error, /daftar sebagai orang tua, dokter, atau petugas/);
  assert.equal(h.role, undefined);
  assert.match(a.aturPendaftaran({ role: "superadmin" }).error, /Role harus salah satu dari: orang_tua, petugas, dokter\./);
});

test("akun dari superuser boleh role admin, tanpa fasilitas", () => {
  assert.deepEqual(a.aturAkunAdmin("admin", "fspkmdago000001", "", ""),
    { status_akun: "aktif", alasan_penolakan: "", facility_id: "" });
  assert.match(a.aturAkunAdmin("superadmin", "", "", "").error, /Role harus salah satu/);
});

test("spesialisasi dokter wajib minimal 3 huruf, teks bebas tanpa daftar tetap", () => {
  const dasar = { terima_konsultasi: true };
  assert.equal(a.cekProfilDokter({ ...dasar, spesialisasi: "THT" }), null);
  assert.equal(a.cekProfilDokter({ ...dasar, spesialisasi: "Sp.A" }), null);
  assert.equal(a.cekProfilDokter({ ...dasar, spesialisasi: "Dokter gigi anak" }), null);
  assert.equal(a.cekProfilDokter({ ...dasar, spesialisasi: "Ahli tumbuh kembang (bebas ditulis)" }), null);
  for (const salah of ["", "   ", "Sp", "123", "1.2-3", "A 1 B"]) {
    assert.match(a.cekProfilDokter({ ...dasar, spesialisasi: salah }), /minimal 3 huruf/, salah);
  }
  assert.equal(a.jumlahHuruf("Sp.A 2"), 3);
  assert.equal(a.jumlahHuruf("Dokter umum (uji)"), 13);
  assert.equal(a.jumlahHuruf("Pédiatre"), 8);
  // Tidak boleh bergantung pada regex \p{L} (tidak didukung goja di PocketBase)
  assert.doesNotMatch(a.jumlahHuruf.toString(), /\\p\{/);
});

test("akun belum aktif: pesan menunggu verifikasi atau alasan penolakan", () => {
  assert.equal(a.pesanAkunBelumAktif("aktif", ""), null);
  assert.equal(a.pesanAkunBelumAktif("menunggu_verifikasi", ""), "Akunmu masih menunggu verifikasi admin.");
  assert.equal(a.pesanAkunBelumAktif("", ""), "Akunmu masih menunggu verifikasi admin.");
  assert.match(a.pesanAkunBelumAktif("ditolak", "STR tidak terbaca"), /ditolak admin\. Alasan: STR tidak terbaca/);
});

test("pemilik akun boleh mengubah nama, telepon, dan alamat", () => {
  assert.equal(a.cekUbahAkun(["name", "phone", "address"], "orang_tua"), null);
  assert.equal(a.cekUbahAkun([], "dokter"), null);
});

test("pemilik akun tidak boleh mengubah role, facility_id, status_akun, atau alasan_penolakan", () => {
  assert.match(a.cekUbahAkun(["role"], "orang_tua"), /role hanya bisa diubah admin/);
  assert.match(a.cekUbahAkun(["name", "facility_id"], "petugas"), /facility_id/);
  assert.match(a.cekUbahAkun(["role", "facility_id"], "dokter"), /role dan facility_id/);
  assert.match(a.cekUbahAkun(["status_akun"], "dokter"), /status_akun hanya bisa diubah admin/);
  assert.match(a.cekUbahAkun(["alasan_penolakan"], "petugas"), /alasan_penolakan/);
});

test("profil dokter hanya boleh diubah akun dokter", () => {
  assert.equal(a.cekUbahAkun(["spesialisasi", "biaya_home_service"], "dokter"), null);
  assert.match(a.cekUbahAkun(["spesialisasi"], "orang_tua"), /hanya untuk akun dokter/);
  assert.match(a.cekUbahAkun(["terima_konsultasi"], "petugas"), /hanya untuk akun dokter/);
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
  // Memindahkan jadwal (scheduled_at) boleh, divalidasi slot di hook; anak dan fasilitas tidak boleh diganti
  assert.equal(a.cekBidangUbah("appointments", "orang_tua", ["scheduled_at"]), null);
  assert.match(a.cekBidangUbah("appointments", "orang_tua", ["child"]), /child/);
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

const DOKTER_HS = { role: "dokter", status_akun: "aktif", terima_home_service: true, terima_konsultasi: false, biaya_home_service: 150000 };

test("pilih dokter home service: harus dokter aktif yang menerima home service dan punya biaya", () => {
  assert.equal(a.cekDokterDipilih(DOKTER_HS, "home_service"), null);
  assert.match(a.cekDokterDipilih(null, "home_service"), /tidak ditemukan/);
  assert.match(a.cekDokterDipilih({ ...DOKTER_HS, role: "orang_tua" }, "home_service"), /tidak ditemukan/);
  assert.match(a.cekDokterDipilih({ ...DOKTER_HS, status_akun: "menunggu_verifikasi" }, "home_service"), /tidak ditemukan/);
  assert.match(a.cekDokterDipilih({ ...DOKTER_HS, terima_home_service: false }, "home_service"), /tidak menerima home service/);
  assert.match(a.cekDokterDipilih({ ...DOKTER_HS, biaya_home_service: 0 }, "home_service"), /belum mencantumkan biaya/);
});

test("home service: biaya tidak bisa diubah dokter maupun orang tua (diambil dari profil dokter)", () => {
  assert.match(a.cekBidangUbah("home_visits", "dokter", ["status", "fee"]), /fee/);
  assert.match(a.cekBidangUbah("home_visits", "orang_tua", ["fee"]), /fee/);
  assert.match(a.cekBidangUbah("home_visits", "orang_tua", ["assigned_doctor"]), /assigned_doctor/);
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
  assert.equal(a.cekBidangUbah("home_visits", "dokter", ["status", "status_note"]), null);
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

test("pesan konsultasi: balasan pertama dokter yang dipilih menandai ditangani", () => {
  const k = { status: "terbuka", parent: "ortu1", doctor: "dok1" };
  assert.deepEqual(a.cekPesanKonsultasi("dokter", "dok1", k), { ditangani: true });
  assert.deepEqual(a.cekPesanKonsultasi("orang_tua", "ortu1", k), {});
});

test("pesan konsultasi: tidak ada lagi konsultasi terbuka yang bisa diambil dokter lain", () => {
  const k = { status: "terbuka", parent: "ortu1", doctor: "dok1" };
  assert.match(a.cekPesanKonsultasi("dokter", "dok2", k).error, /dokter lain/);
  // Konsultasi tanpa dokter (data lama) tidak bisa dibalas dokter mana pun
  assert.match(a.cekPesanKonsultasi("dokter", "dok2", { ...k, doctor: "" }).error, /dokter lain/);
});

test("pilih dokter konsultasi: harus dokter aktif yang menerima konsultasi", () => {
  const d = { role: "dokter", status_akun: "aktif", terima_konsultasi: true, terima_home_service: false, biaya_home_service: 0 };
  assert.equal(a.cekDokterDipilih(d, "konsultasi"), null);
  assert.match(a.cekDokterDipilih({ ...d, terima_konsultasi: false }, "konsultasi"), /tidak menerima konsultasi/);
  assert.match(a.cekDokterDipilih({ ...d, status_akun: "ditolak" }, "konsultasi"), /tidak ditemukan/);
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
  assert.equal(a.aturAkunAdmin("dokter", "fspkmdago000001", "aktif").facility_id, "");
  assert.equal(a.aturAkunAdmin("orang_tua", "fspkmdago000001", "aktif").facility_id, "");
  assert.equal(a.aturAkunAdmin("dokter", "", "aktif").facility_id, "");
});

test("akun dari admin: petugas wajib terhubung ke fasilitas", () => {
  assert.equal(a.aturAkunAdmin("petugas", "fspkmdago000001", "aktif").facility_id, "fspkmdago000001");
  assert.match(a.aturAkunAdmin("petugas", "", "aktif").error, /wajib dihubungkan/);
});

test("verifikasi admin: status kosong menjadi aktif, menolak wajib alasan", () => {
  assert.deepEqual(a.aturAkunAdmin("dokter", "", ""), { status_akun: "aktif", alasan_penolakan: "", facility_id: "" });
  assert.match(a.aturAkunAdmin("dokter", "", "ditolak", " ").error, /alasan_penolakan/);
  assert.equal(a.aturAkunAdmin("dokter", "", "ditolak", "STR tidak terbaca").alasan_penolakan, "STR tidak terbaca");
  // Alasan lama dikosongkan saat akun diaktifkan kembali
  assert.equal(a.aturAkunAdmin("dokter", "", "aktif", "STR tidak terbaca").alasan_penolakan, "");
  assert.match(a.aturAkunAdmin("dokter", "", "diblokir").error, /status_akun harus/);
});

test("admin adalah role di users (kontrak 1.5.0), tetapi tidak bisa dipilih saat daftar", () => {
  assert.ok(!a.PERAN.includes("admin"));
  assert.ok(a.SEMUA_PERAN.includes("admin"));
  assert.equal(a.aturAkunAdmin("admin", "").error, undefined);
  assert.equal(a.aturPendaftaran({ role: "admin" }).error, a.PESAN_DAFTAR_ADMIN);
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
  assert.match(a.cekPembayaran("orang_tua", tanpaBiaya, { ...tanpaBiaya, payment_method: "tunai", payment_status: "lunas" }), /Biaya kunjungan belum dicantumkan/);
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

// ---------- Penghubungan anak ke faskes ----------

test("pengajuan faskes: pengajuan menunggu sebelumnya dibatalkan, hubungan diterima tetap", () => {
  const daftar = [
    { id: "a", facility_id: "fspkmdago000001", status: "diterima" },
    { id: "b", facility_id: "fspkmsekeloa001", status: "menunggu" },
    { id: "c", facility_id: "fspkmsekeloa001", status: "ditolak" },
  ];
  assert.deepEqual(a.rencanaPengajuan(daftar, "fspkmtamansari1"), { batalkan: ["b"] });
});

test("pengajuan faskes: anak yang sudah diterima di fasilitas yang sama tidak bisa mengajukan lagi", () => {
  const daftar = [{ id: "a", facility_id: "fspkmdago000001", status: "diterima" }];
  assert.match(a.rencanaPengajuan(daftar, "fspkmdago000001").error, /sudah terhubung/);
  // Setelah dilepas boleh mengajukan lagi
  assert.deepEqual(a.rencanaPengajuan([{ id: "a", facility_id: "fspkmdago000001", status: "dilepas" }], "fspkmdago000001"), { batalkan: [] });
});

test("pengajuan faskes diterima: hubungan lain dilepas, pengajuan lain dibatalkan", () => {
  const daftar = [
    { id: "lama", facility_id: "x", status: "diterima" },
    { id: "baru", facility_id: "y", status: "menunggu" },
    { id: "lain", facility_id: "z", status: "menunggu" },
  ];
  assert.deepEqual(a.akibatDiterima(daftar, "baru"), { dilepas: ["lama"], dibatalkan: ["lain"] });
});

test("pengajuan faskes: alur status petugas dan orang tua", () => {
  assert.equal(a.cekTransisi("facility_links", "petugas", "menunggu", "diterima"), null);
  assert.equal(a.cekTransisi("facility_links", "petugas", "menunggu", "ditolak"), null);
  assert.ok(a.cekTransisi("facility_links", "petugas", "diterima", "dilepas"));
  assert.equal(a.cekTransisi("facility_links", "orang_tua", "menunggu", "dibatalkan"), null);
  assert.equal(a.cekTransisi("facility_links", "orang_tua", "diterima", "dilepas"), null);
  assert.ok(a.cekTransisi("facility_links", "orang_tua", "menunggu", "diterima"));
  assert.ok(a.cekTransisi("facility_links", "dokter", "menunggu", "diterima"));
});

test("pengajuan faskes: petugas wajib alasan saat menolak; orang tua hanya boleh mengubah status", () => {
  assert.match(a.cekAlasanTolak("facility_links", "menunggu", "ditolak", ""), /alasan/);
  assert.equal(a.cekAlasanTolak("facility_links", "menunggu", "ditolak", "Bukan wilayah kerja"), null);
  assert.ok(a.cekBidangUbah("facility_links", "orang_tua", ["facility_id"]));
  assert.equal(a.cekBidangUbah("facility_links", "petugas", ["status", "alasan"]), null);
  assert.deepEqual(a.bidangTersembunyi("facility_links", "petugas", {}), ["parent"]);
});

// ---------- Memindahkan jadwal ----------

test("pindah jadwal: hanya selama menunggu atau dikonfirmasi, tanpa perubahan status, harus punya layanan", () => {
  assert.equal(a.cekPindahJadwal("menunggu", "menunggu", "lyn"), null);
  assert.equal(a.cekPindahJadwal("dikonfirmasi", "dikonfirmasi", "lyn"), null);
  assert.match(a.cekPindahJadwal("selesai", "selesai", "lyn"), /menunggu atau dikonfirmasi/);
  assert.match(a.cekPindahJadwal("menunggu", "dibatalkan", "lyn"), /digabung/);
  assert.match(a.cekPindahJadwal("menunggu", "menunggu", ""), /tanpa layanan/);
});

test("layanan rutin dan jam layanan bisa diubah petugas; dokter mengubah jadwal praktiknya", () => {
  assert.equal(a.cekBidangUbah("facility_services", "petugas", ["layanan_rutin"]), null);
  assert.equal(a.cekBidangUbah("service_hours", "petugas", ["jam_mulai", "kuota"]), null);
  assert.ok(a.cekBidangUbah("service_hours", "petugas", ["service"]));
  assert.ok(a.cekBidangUbah("service_hours", "dokter", ["doctor"]));
  assert.ok(a.cekBidangUbah("service_hours", "orang_tua", ["kuota"]));
});

// ---------- Jadwal wajib dan ukur mandiri ----------

const st = (status, konfirmasi_orang_tua = "belum") => ({ status, konfirmasi_orang_tua });

test("jadwal wajib: orang tua tidak bisa membatalkan, hanya konfirmasi hadir", () => {
  assert.match(a.cekUbahJadwalJenis("orang_tua", "wajib", st("dikonfirmasi"), st("dibatalkan")), /tidak bisa dibatalkan orang tua/);
  assert.equal(a.cekUbahJadwalJenis("orang_tua", "wajib", st("dikonfirmasi"), st("dikonfirmasi", "hadir")), null);
  assert.match(a.cekUbahJadwalJenis("orang_tua", "wajib", st("dikonfirmasi", "hadir"), st("dikonfirmasi", "belum")), /tidak bisa ditarik/);
  assert.match(a.cekUbahJadwalJenis("orang_tua", "wajib", st("menunggu"), st("menunggu", "hadir")), /dikonfirmasi/);
  // Tanpa perubahan status (misalnya hanya pindah slot) boleh
  assert.equal(a.cekUbahJadwalJenis("orang_tua", "wajib", st("dikonfirmasi"), st("dikonfirmasi")), null);
});

test("jadwal wajib: petugas bisa membatalkan atau menyelesaikan, tidak mengisi konfirmasi hadir", () => {
  assert.equal(a.cekUbahJadwalJenis("petugas", "wajib", st("dikonfirmasi"), st("dibatalkan")), null);
  assert.equal(a.cekUbahJadwalJenis("petugas", "wajib", st("dikonfirmasi"), st("selesai")), null);
  assert.ok(a.cekUbahJadwalJenis("petugas", "wajib", st("selesai"), st("dikonfirmasi")));
  assert.ok(a.cekUbahJadwalJenis("petugas", "wajib", st("dikonfirmasi"), st("selesai_mandiri")));
  assert.match(a.cekUbahJadwalJenis("petugas", "wajib", st("dikonfirmasi"), st("dikonfirmasi", "hadir")), /orang tua/);
});

test("jadwal tambahan: aturan lama berlaku, tanpa konfirmasi hadir; petugas tidak membatalkan", () => {
  assert.equal(a.cekUbahJadwalJenis("orang_tua", "tambahan", st("menunggu", ""), st("dibatalkan", "")), null);
  assert.match(a.cekUbahJadwalJenis("orang_tua", "tambahan", st("dikonfirmasi", ""), st("dikonfirmasi", "hadir")), /hanya untuk jadwal wajib/);
  assert.ok(a.cekUbahJadwalJenis("petugas", "tambahan", st("dikonfirmasi", ""), st("dibatalkan", "")));
  assert.ok(a.cekUbahJadwalJenis("dokter", "wajib", st("dikonfirmasi"), st("selesai")));
});

const JW = { child: "anak1", jenis: "wajib", status: "dikonfirmasi", facility_id: "fspkmdago000001", bulan_wajib: "2026-12", tanggal_jadwal: "2026-12-12" };
const infoOT = { peran: "orang_tua", child: "anak1", facility_auth: "", tanggal_ukur: "2026-12-12", hari_ini: "2026-12-12" };

test("sumber pengukuran orang tua: pencatatan bebas tanpa jadwal tetap mandiri, jadwal wajib juga mandiri", () => {
  assert.deepEqual(a.tentukanSumberUkur(infoOT, null), { sumber: "mandiri" });
  assert.deepEqual(a.tentukanSumberUkur({ ...infoOT, tanggal_ukur: "2020-01-01" }, null), { sumber: "mandiri" });
  assert.deepEqual(a.tentukanSumberUkur(infoOT, JW), { sumber: "mandiri" });
  assert.match(a.tentukanSumberUkur(infoOT, { ...JW, jenis: "tambahan" }).error, /hanya untuk jadwal pemeriksaan wajib/);
  assert.match(a.tentukanSumberUkur(infoOT, { ...JW, child: "anak2" }).error, /bukan untuk anak/);
  assert.match(a.tentukanSumberUkur(infoOT, { ...JW, status: "selesai_mandiri" }).error, /sudah selesai/);
});

// ---- Aturan hari H: ukur sendiri untuk jadwal wajib hanya pada hari pemeriksaan (WIB) ----
const sl = require("../pb_hooks/slot.js");
const wib = (iso) => sl.tanggalWib(new Date(iso));
const PESAN_H = /^Ukur sendiri untuk jadwal wajib hanya bisa dilakukan pada hari pemeriksaan\.$/;

test("hari H: sehari sebelum ditolak, hari H diterima, sehari sesudah ditolak", () => {
  const sebelum = { ...infoOT, hari_ini: "2026-12-11", tanggal_ukur: "2026-12-11" };
  const sesudah = { ...infoOT, hari_ini: "2026-12-13", tanggal_ukur: "2026-12-13" };
  assert.match(a.tentukanSumberUkur(sebelum, JW).error, PESAN_H);
  assert.deepEqual(a.tentukanSumberUkur(infoOT, JW), { sumber: "mandiri" });
  assert.match(a.tentukanSumberUkur(sesudah, JW).error, PESAN_H);
});

test("hari H: measured_at juga harus di tanggal pemeriksaan walaupun dikirim pada hari H", () => {
  assert.match(a.tentukanSumberUkur({ ...infoOT, tanggal_ukur: "2026-12-11" }, JW).error, PESAN_H);
  assert.match(a.tentukanSumberUkur({ ...infoOT, tanggal_ukur: "2026-12-13" }, JW).error, PESAN_H);
  // hari ini salah, tanggal ukur benar (misalnya mengisi mundur sehari sesudahnya): tetap ditolak
  assert.match(a.tentukanSumberUkur({ ...infoOT, hari_ini: "2026-12-13" }, JW).error, PESAN_H);
});

test("hari H: batas tengah malam WIB (UTC+7)", () => {
  // Jadwal Sabtu 12 Des 2026 07:30 WIB = 00:30 UTC
  const jadwal = { ...JW, tanggal_jadwal: wib("2026-12-12T00:30:00Z") };
  assert.equal(jadwal.tanggal_jadwal, "2026-12-12");
  const pada = (iso) => a.tentukanSumberUkur({ ...infoOT, hari_ini: wib(iso), tanggal_ukur: wib(iso) }, jadwal);
  assert.match(pada("2026-12-11T16:59:59Z").error, PESAN_H);        // 11 Des 23:59:59 WIB
  assert.deepEqual(pada("2026-12-11T17:00:00Z"), { sumber: "mandiri" }); // 12 Des 00:00:00 WIB
  assert.deepEqual(pada("2026-12-12T16:59:59Z"), { sumber: "mandiri" }); // 12 Des 23:59:59 WIB
  assert.match(pada("2026-12-12T17:00:00Z").error, PESAN_H);        // 13 Des 00:00:00 WIB
  // Jadwal larut malam: 23:30 WIB tanggal 12 tersimpan 16:30 UTC tanggal 12, tetap tanggal 12
  assert.equal(wib("2026-12-12T16:30:00Z"), "2026-12-12");
});

test("hari H tidak berlaku untuk pencatatan bebas tanpa appointment", () => {
  for (const t of ["2026-12-11", "2026-12-12", "2026-12-13", "2025-06-01"]) {
    assert.deepEqual(a.tentukanSumberUkur({ ...infoOT, hari_ini: t, tanggal_ukur: t }, null), { sumber: "mandiri" });
  }
});

test("sumber pengukuran petugas: faskes, hanya lewat jadwal dikonfirmasi di fasilitasnya", () => {
  const infoP = { peran: "petugas", child: "anak1", facility_auth: "fspkmdago000001", tanggal_ukur: "2026-12-14" };
  assert.deepEqual(a.tentukanSumberUkur(infoP, JW), { sumber: "faskes" });
  assert.deepEqual(a.tentukanSumberUkur(infoP, { ...JW, jenis: "tambahan" }), { sumber: "faskes" });
  assert.match(a.tentukanSumberUkur(infoP, null).error, /lewat jadwal/);
  assert.match(a.tentukanSumberUkur({ ...infoP, facility_auth: "fspkmsekeloa001" }, JW).error, /bukan di fasilitas/);
  assert.match(a.tentukanSumberUkur(infoP, { ...JW, status: "menunggu" }).error, /dikonfirmasi/);
  assert.match(a.tentukanSumberUkur({ ...infoP, peran: "dokter" }, JW).error, /tidak bisa menambah/);
});

test("profil dokter: tempat_praktik dan biaya_konsultasi hanya untuk dokter, biaya bilangan bulat >= 0", () => {
  assert.ok(a.BIDANG_PROFIL_DOKTER.includes("tempat_praktik") && a.BIDANG_PROFIL_DOKTER.includes("biaya_konsultasi"));
  assert.match(a.cekUbahAkun(["biaya_konsultasi"], "orang_tua"), /hanya untuk akun dokter/);
  assert.equal(a.cekUbahAkun(["tempat_praktik", "biaya_konsultasi"], "dokter"), null);
  const dasar = { spesialisasi: "Dokter umum" };
  assert.equal(a.cekProfilDokter({ ...dasar, biaya_konsultasi: 0 }), null);
  assert.equal(a.cekProfilDokter({ ...dasar, biaya_konsultasi: 50000 }), null);
  assert.match(a.cekProfilDokter({ ...dasar, biaya_konsultasi: -1 }), /Biaya konsultasi/);
  assert.match(a.cekProfilDokter({ ...dasar, biaya_konsultasi: 1.5 }), /Biaya konsultasi/);
});

// ---------- Pembayaran simulasi konsultasi (kontrak 1.5.1) ----------

const BELUM = { status: "menunggu_bayar", fee: 50000, payment_method: "", payment_status: "belum_bayar" };
const bayar = (perubahan, peran = "orang_tua", lama = BELUM) => a.cekPembayaranKonsultasi(peran, lama, { ...lama, ...perubahan });

test("konsultasi berbiaya dibuat menunggu_bayar; biaya 0 langsung terbuka tanpa status bayar", () => {
  assert.deepEqual(a.awalKonsultasi(50000), { fee: 50000, status: "menunggu_bayar", payment_status: "belum_bayar" });
  for (const nol of [0, "", null, undefined, -5]) {
    assert.deepEqual(a.awalKonsultasi(nol), { fee: 0, status: "terbuka", payment_status: "" }, String(nol));
  }
});

test("klien tidak boleh mengirim fee atau field pembayaran saat membuka konsultasi", () => {
  assert.equal(a.cekBidangBayarSaatBuat(["child", "doctor", "topic", "question"]), null);
  for (const f of ["fee", "payment_status", "payment_method", "paid_at"]) {
    assert.match(a.cekBidangBayarSaatBuat(["child", f]), new RegExp(`${f} diisi server`), f);
  }
});

test("bayar konsultasi: orang tua dengan metode dan lunas", () => {
  for (const m of ["transfer_bank", "e_wallet", "tunai"]) {
    assert.equal(bayar({ payment_method: m, payment_status: "lunas" }), null, m);
  }
  assert.equal(bayar({}), null); // tidak menyentuh pembayaran
});

test("bayar konsultasi ditolak: tanpa metode, status selain lunas, hanya ganti metode", () => {
  assert.match(bayar({ payment_status: "lunas" }), /Pilih metode pembayaran/);
  assert.match(bayar({ payment_method: "tunai", payment_status: "belum_bayar" }), /hanya bisa diubah menjadi lunas/);
  assert.match(bayar({ payment_method: "tunai" }), /hanya bisa diubah menjadi lunas/);
  assert.match(bayar({ payment_method: "tunai", payment_status: "" }), /hanya bisa diubah menjadi lunas/);
});

test("bayar konsultasi ditolak: dokter, petugas, dan admin tidak boleh mengubah pembayaran", () => {
  for (const peran of ["dokter", "petugas", "admin"]) {
    assert.match(bayar({ payment_method: "tunai", payment_status: "lunas" }, peran), /Hanya orang tua/, peran);
  }
  assert.match(a.cekBidangUbah("consultations", "dokter", ["payment_status"]), /payment_status/);
  assert.match(a.cekBidangUbah("consultations", "dokter", ["payment_method"]), /payment_method/);
  assert.match(a.cekBidangUbah("consultations", "petugas", ["payment_status"]), /tidak boleh mengubah data ini/);
});

test("fee dan paid_at tidak bisa diubah siapa pun lewat PATCH", () => {
  for (const peran of ["orang_tua", "dokter"]) {
    assert.match(a.cekBidangUbah("consultations", peran, ["fee"]), /fee/, peran);
    assert.match(a.cekBidangUbah("consultations", peran, ["paid_at"]), /paid_at/, peran);
  }
  assert.equal(a.cekBidangUbah("consultations", "orang_tua", ["payment_method", "payment_status"]), null);
});

test("pembayaran lunas tidak bisa diubah lagi", () => {
  const lunas = { status: "terbuka", fee: 50000, payment_method: "tunai", payment_status: "lunas" };
  assert.match(bayar({ payment_method: "e_wallet" }, "orang_tua", lunas), /sudah lunas tidak bisa diubah/);
  assert.match(bayar({ payment_status: "belum_bayar" }, "orang_tua", lunas), /sudah lunas tidak bisa diubah/);
  assert.match(bayar({ payment_status: "" }, "dokter", lunas), /sudah lunas tidak bisa diubah/);
  assert.equal(bayar({ status: "ditutup" }, "orang_tua", lunas), null); // menutup tetap boleh
});

test("bayar konsultasi ditolak: tanpa biaya, sudah terbuka, dibatalkan, atau digabung perubahan status", () => {
  const gratis = { status: "terbuka", fee: 0, payment_method: "", payment_status: "" };
  assert.match(bayar({ payment_method: "tunai", payment_status: "lunas" }, "orang_tua", gratis), /tidak memerlukan pembayaran/);
  const batal = { ...BELUM, status: "dibatalkan" };
  assert.match(bayar({ payment_method: "tunai", payment_status: "lunas" }, "orang_tua", batal), /dibatalkan tidak bisa dibayar/);
  assert.match(bayar({ payment_method: "tunai", payment_status: "lunas", status: "terbuka" }), /tidak bisa digabung/);
  assert.match(bayar({ payment_method: "tunai", payment_status: "lunas", status: "dibatalkan" }), /tidak bisa digabung/);
  assert.match(bayar({ payment_method: "tunai", payment_status: "lunas" }, "orang_tua", { ...BELUM, fee: 0 }), /belum dicantumkan/);
});

test("status menunggu_bayar: orang tua boleh membatalkan, tidak bisa membuka sendiri", () => {
  assert.equal(a.cekTransisi("consultations", "orang_tua", "menunggu_bayar", "dibatalkan"), null);
  assert.ok(a.cekTransisi("consultations", "orang_tua", "menunggu_bayar", "terbuka"), "terbuka hanya lewat bayar");
  assert.ok(a.cekTransisi("consultations", "orang_tua", "menunggu_bayar", "ditutup"));
  assert.ok(a.cekTransisi("consultations", "orang_tua", "terbuka", "dibatalkan"), "yang sudah terbuka ditutup, bukan dibatalkan");
  assert.ok(a.cekTransisi("consultations", "orang_tua", "dibatalkan", "menunggu_bayar"), "dibatalkan status akhir");
  assert.ok(a.cekTransisi("consultations", "dokter", "menunggu_bayar", "dibatalkan"));
  assert.ok(a.cekTransisi("consultations", "dokter", "menunggu_bayar", "terbuka"));
});

test("pesan konsultasi: menunggu_bayar dan dibatalkan ditolak; dokter mendapat 404", () => {
  const k = (status) => ({ status, parent: "ot1", doctor: "dk1" });
  assert.match(a.cekPesanKonsultasi("orang_tua", "ot1", k("menunggu_bayar")).error, /Selesaikan pembayaran/);
  assert.match(a.cekPesanKonsultasi("orang_tua", "ot1", k("dibatalkan")).error, /dibatalkan/);
  for (const s of ["menunggu_bayar", "dibatalkan"]) {
    assert.deepEqual(a.cekPesanKonsultasi("dokter", "dk1", k(s)), { error: "Konsultasi tidak ditemukan.", kode: 404 }, s);
  }
  // Orang tua lain tetap ditolak sebagai bukan pemilik
  assert.match(a.cekPesanKonsultasi("orang_tua", "ot2", k("menunggu_bayar")).error, /bukan milik akun Anda/);
  // Setelah dibayar (terbuka) alur lama berlaku
  assert.deepEqual(a.cekPesanKonsultasi("orang_tua", "ot1", k("terbuka")), {});
  assert.deepEqual(a.cekPesanKonsultasi("dokter", "dk1", k("terbuka")), { ditangani: true });
});
