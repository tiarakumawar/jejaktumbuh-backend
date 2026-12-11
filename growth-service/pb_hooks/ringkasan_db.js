// Route peran admin, ringkasan angka per peran, dan penanda sudah dibaca (kontrak 1.5.0).
// Dipanggil dari main.pb.js. Aturannya ada di ringkasan.js (dites tanpa PocketBase); file ini
// membaca database dan melempar error PocketBase yang sesuai.
// Variabel global PocketBase ($app, $dbx, $http, DynamicModel, BadRequestError, ForbiddenError,
// NotFoundError, UnauthorizedError, ApiError, __hooks) tersedia karena file ini di-require dari handler.

const r = () => require(`${__hooks}/ringkasan.js`);
const akses = () => require(`${__hooks}/akses.js`);

// Akun users yang login dan aktif. Superuser tidak memakai route ini (ia punya dashboard).
function wajibAkunAktif(e) {
  if (!e.auth) throw new UnauthorizedError("Login diperlukan.");
  if (e.auth.collection().name !== "users") throw new ForbiddenError("Endpoint ini untuk akun pengguna JejakTumbuh.");
  akses().wajibAktif(e);
  return e.auth;
}

function wajibAdmin(e) {
  const auth = wajibAkunAktif(e);
  if (auth.getString("role") !== "admin") throw new ForbiddenError("Hanya akun admin yang bisa memakai endpoint ini.");
  return auth;
}

// Jumlah baris dari query SQL "SELECT COUNT(*) AS n ...".
function hitung(sql, params) {
  const m = new DynamicModel({ n: 0 });
  $app.db().newQuery(sql).bind(params || {}).one(m);
  return m.n;
}

// Jumlah per nilai status untuk satu collection, ditambah total.
function hitungPerStatus(koleksi, daftarStatus) {
  const hasil = {};
  let total = 0;
  for (const s of daftarStatus) {
    hasil[s] = hitung(`SELECT COUNT(*) AS n FROM ${koleksi} WHERE status = {:s}`, { s });
    total += hasil[s];
  }
  hasil.total = hitung(`SELECT COUNT(*) AS n FROM ${koleksi}`);
  hasil.lainnya = hasil.total - total;
  if (!hasil.lainnya) delete hasil.lainnya;
  return hasil;
}

// ---- Admin: daftar akun dokter dan petugas ----

// Nama fasilitas dari recommendation-service. Gagal dihubungi tidak menggagalkan daftar akun.
function namaFasilitas(id, cache) {
  if (!id) return "";
  if (cache[id] !== undefined) return cache[id];
  let nama = "";
  try {
    const url = ($os.getenv("REKOMENDASI_URL") || "http://recommendation-service:8090") + `/api/collections/facilities/records/${id}`;
    const res = $http.send({ url, method: "GET", timeout: 3 });
    if (res.statusCode === 200 && res.json) nama = res.json.name || "";
  } catch (_) {}
  cache[id] = nama;
  return nama;
}

// Field yang dilihat admin: tanpa telepon, alamat, biaya, area layanan, atau field privat lain.
function dataAkunUntukAdmin(u, cache) {
  const role = u.getString("role");
  const hasil = {
    id: u.id,
    name: u.getString("name"),
    email: u.email(),
    role,
    status_akun: u.getString("status_akun"),
    alasan_penolakan: u.getString("alasan_penolakan"),
    tanggal_daftar: u.getString("created"),
  };
  if (role === "petugas") {
    hasil.facility_id = u.getString("facility_id");
    hasil.facility_name = namaFasilitas(hasil.facility_id, cache);
  }
  if (role === "dokter") {
    hasil.spesialisasi = u.getString("spesialisasi");
    hasil.tempat_praktik = u.getString("tempat_praktik");
  }
  return hasil;
}

// GET /api/admin/akun?status_akun=menunggu_verifikasi&role=dokter&page=1&perPage=30
function daftarAkun(e) {
  wajibAdmin(e);
  const q = e.requestInfo().query || {};
  const saring = r().saringDaftarAkun(q);
  if (saring.error) throw new BadRequestError(saring.error);
  const params = {};
  const syaratFilter = [`(${saring.role.map((x) => `role = '${x}'`).join(" || ")})`];
  const syaratSql = [`role IN (${saring.role.map((x) => `'${x}'`).join(", ")})`];
  if (saring.status_akun) {
    params.s = saring.status_akun;
    syaratFilter.push("status_akun = {:s}");
    syaratSql.push("status_akun = {:s}");
  }
  const perPage = Math.min(100, Math.max(1, parseInt(q.perPage, 10) || 30));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const total = hitung(`SELECT COUNT(*) AS n FROM users WHERE ${syaratSql.join(" AND ")}`, params);
  const cache = {};
  const items = $app.findRecordsByFilter("users", syaratFilter.join(" && "), "created,id", perPage, (page - 1) * perPage, params)
    .map((u) => dataAkunUntukAdmin(u, cache));
  return e.json(200, { page, perPage, totalItems: total, totalPages: Math.ceil(total / perPage), items });
}

// PATCH /api/admin/akun/{id}  { status_akun: "aktif" | "ditolak", alasan_penolakan }
function ubahStatusAkun(e) {
  const admin = wajibAdmin(e);
  let u;
  try {
    u = $app.findRecordById("users", e.request.pathValue("id"));
  } catch (_) {
    throw new NotFoundError("Akun tidak ditemukan.");
  }
  const hasil = r().cekUbahStatusOlehAdmin({
    adminId: admin.id,
    target: { id: u.id, role: u.getString("role") },
    body: e.requestInfo().body,
  });
  if (hasil.error) throw hasil.kode === 400 ? new BadRequestError(hasil.error) : new ForbiddenError(hasil.error);
  u.set("status_akun", hasil.status_akun);
  u.set("alasan_penolakan", hasil.alasan_penolakan);
  $app.save(u);
  return e.json(200, dataAkunUntukAdmin(u, {}));
}

// Angka untuk admin: tanpa data pribadi, nama, atau ID.
function angkaAdmin(sekarang) {
  const pengguna = {};
  for (const role of ["orang_tua", "dokter", "petugas", "admin"]) {
    pengguna[role] = {};
    let total = 0;
    for (const s of ["aktif", "menunggu_verifikasi", "ditolak"]) {
      pengguna[role][s] = hitung("SELECT COUNT(*) AS n FROM users WHERE role = {:r} AND status_akun = {:s}", { r: role, s });
      total += pengguna[role][s];
    }
    pengguna[role].total = total;
  }
  const bulan = r().rentangBulanIniWib(sekarang);
  return {
    pengguna,
    anak: hitung("SELECT COUNT(*) AS n FROM children"),
    pengukuran: hitung("SELECT COUNT(*) AS n FROM measurements"),
    jadwal_bulan_ini: {
      bulan: bulan.bulan,
      total: hitung("SELECT COUNT(*) AS n FROM appointments WHERE scheduled_at >= {:a} AND scheduled_at < {:b}", { a: bulan.awal, b: bulan.akhir }),
      wajib: hitung("SELECT COUNT(*) AS n FROM appointments WHERE jenis = 'wajib' AND scheduled_at >= {:a} AND scheduled_at < {:b}", { a: bulan.awal, b: bulan.akhir }),
    },
    konsultasi: hitungPerStatus("consultations", ["menunggu_bayar", "terbuka", "ditangani", "ditutup", "dibatalkan"]),
    pesanan_home_service: hitungPerStatus("home_visits", ["menunggu", "diterima", "ditolak", "selesai", "dibatalkan"]),
  };
}

// GET /api/admin/ringkasan
function ringkasanAdmin(e) {
  wajibAdmin(e);
  const sekarang = new Date();
  return e.json(200, { waktu: sekarang.toISOString(), ...angkaAdmin(sekarang) });
}

// ---- Ringkasan per peran untuk badge notifikasi dan dashboard ----

// Konsultasi milik satu pihak yang punya pesan dari pihak lain lebih baru dari waktu dibacanya.
// Untuk dokter, pertanyaan awal (created konsultasi) dihitung pesan orang tua, dan konsultasi yang
// belum dibayar (menunggu_bayar) atau dibatalkan tidak dihitung karena dokter belum melihatnya.
const SQL_KONSULTASI_BELUM_DIBACA = {
  orang_tua: `SELECT COUNT(*) AS n FROM consultations c WHERE c.parent = {:u} AND EXISTS (
      SELECT 1 FROM consultation_messages m WHERE m.consultation = c.id AND m.sender_role = 'dokter' AND m.created > c.dibaca_orang_tua_at)`,
  dokter: `SELECT COUNT(*) AS n FROM consultations c WHERE c.doctor = {:u}
      AND c.status NOT IN ('menunggu_bayar', 'dibatalkan') AND (c.created > c.dibaca_dokter_at OR EXISTS (
      SELECT 1 FROM consultation_messages m WHERE m.consultation = c.id AND m.sender_role = 'orang_tua' AND m.created > c.dibaca_dokter_at))`,
};

function angkaOrangTua(u, sekarang) {
  const p = { u: u.id };
  const tujuhHari = r().rentangKeDepan(sekarang, 7);
  return {
    konsultasi_belum_dibaca: hitung(SQL_KONSULTASI_BELUM_DIBACA.orang_tua, p),
    jadwal_wajib_belum_dikonfirmasi_7_hari: hitung(`SELECT COUNT(*) AS n FROM appointments WHERE parent = {:u}
      AND jenis = 'wajib' AND status = 'dikonfirmasi' AND konfirmasi_orang_tua = 'belum'
      AND scheduled_at >= {:a} AND scheduled_at < {:b}`, { ...p, a: tujuhHari.awal, b: tujuhHari.akhir }),
    pengajuan_faskes_ditolak_belum_dilihat: hitung(`SELECT COUNT(*) AS n FROM facility_links WHERE parent = {:u}
      AND status = 'ditolak' AND dilihat_orang_tua_at < decided_at`, p),
    home_service_status_berubah_belum_dilihat: hitung(`SELECT COUNT(*) AS n FROM home_visits WHERE parent = {:u}
      AND status_diubah_at != '' AND dilihat_orang_tua_at < status_diubah_at`, p),
  };
}

function angkaDokter(u, sekarang) {
  const p = { u: u.id };
  const hari = r().rentangHariIniWib(sekarang);
  const tersedia = u.getBool("terima_konsultasi")
    ? require(`${__hooks}/slot.js`).ketersediaan(akses().jamMilik({ doctor: u.id, keperluan: "konsultasi" }), sekarang)
    : { tersedia_sekarang: false };
  return {
    // Konsultasi yang belum ditutup dan pesan terakhirnya (atau pertanyaan awalnya) dari orang tua.
    konsultasi_belum_dibalas: hitung(`SELECT COUNT(*) AS n FROM consultations c WHERE c.doctor = {:u} AND c.status IN ('terbuka', 'ditangani')
      AND COALESCE((SELECT m.sender_role FROM consultation_messages m WHERE m.consultation = c.id
        ORDER BY m.created DESC, m.id DESC LIMIT 1), 'orang_tua') = 'orang_tua'`, p),
    konsultasi_belum_dibaca: hitung(SQL_KONSULTASI_BELUM_DIBACA.dokter, p),
    home_service_menunggu: hitung("SELECT COUNT(*) AS n FROM home_visits WHERE assigned_doctor = {:u} AND status = 'menunggu'", p),
    kunjungan_hari_ini: hitung(`SELECT COUNT(*) AS n FROM home_visits WHERE doctor = {:u} AND status IN ('diterima', 'selesai')
      AND scheduled_at >= {:a} AND scheduled_at < {:b}`, { ...p, a: hari.awal, b: hari.akhir }),
    tersedia_sekarang: Boolean(tersedia.tersedia_sekarang),
  };
}

function angkaPetugas(u, sekarang) {
  const f = u.getString("facility_id");
  const hari = r().rentangHariIniWib(sekarang);
  const p = { f, a: hari.awal, b: hari.akhir, t: r().formatPb(sekarang.getTime()) };
  if (!f) {
    return { pengajuan_menunggu: 0, jadwal_hari_ini: 0, jadwal_mendatang_belum_dikonfirmasi_orang_tua: 0, jadwal_hari_ini_belum_diukur: 0 };
  }
  return {
    pengajuan_menunggu: hitung("SELECT COUNT(*) AS n FROM facility_links WHERE facility_id = {:f} AND status = 'menunggu'", p),
    jadwal_hari_ini: hitung(`SELECT COUNT(*) AS n FROM appointments WHERE facility_id = {:f}
      AND scheduled_at >= {:a} AND scheduled_at < {:b} AND status NOT IN ('dibatalkan', 'ditolak')`, p),
    jadwal_mendatang_belum_dikonfirmasi_orang_tua: hitung(`SELECT COUNT(*) AS n FROM appointments WHERE facility_id = {:f}
      AND jenis = 'wajib' AND status = 'dikonfirmasi' AND konfirmasi_orang_tua = 'belum' AND scheduled_at > {:t}`, p),
    jadwal_hari_ini_belum_diukur: hitung(`SELECT COUNT(*) AS n FROM appointments a WHERE a.facility_id = {:f}
      AND a.scheduled_at >= {:a} AND a.scheduled_at < {:b} AND a.status = 'dikonfirmasi'
      AND NOT EXISTS (SELECT 1 FROM measurements m WHERE m.appointment = a.id)`, p),
  };
}

function angkaAdminSaya(sekarang) {
  return {
    akun_menunggu_verifikasi: hitung("SELECT COUNT(*) AS n FROM users WHERE role IN ('dokter', 'petugas') AND status_akun = 'menunggu_verifikasi'"),
    ...angkaAdmin(sekarang),
  };
}

// GET /api/ringkasan-saya: angka sesuai peran akun yang login.
function ringkasanSaya(e) {
  const u = wajibAkunAktif(e);
  const peran = u.getString("role");
  const sekarang = new Date();
  const fungsi = { orang_tua: angkaOrangTua, dokter: angkaDokter, petugas: angkaPetugas, admin: (_, s) => angkaAdminSaya(s) }[peran];
  if (!fungsi) throw new ForbiddenError("Peran akun ini tidak dikenal.");
  return e.json(200, { peran, waktu: sekarang.toISOString(), angka: fungsi(u, sekarang) });
}

// ---- Penanda sudah dibaca ----
// POST /api/consultations/{id}/dibaca, /api/facility-links/{id}/dibaca, /api/home-visits/{id}/dibaca
// Hanya pihak yang terlibat; selain itu 404 seperti data milik orang lain.
function tandaiDibaca(e, koleksi) {
  const u = wajibAkunAktif(e);
  let rec;
  try {
    rec = $app.findRecordById(koleksi, e.request.pathValue("id"));
  } catch (_) {
    throw new NotFoundError("Data tidak ditemukan.");
  }
  const bidang = r().bidangPenandaDibaca(koleksi, u.getString("role"), u.id, {
    parent: rec.getString("parent"), doctor: rec.getString("doctor"), status: rec.getString("status"),
  });
  if (!bidang) throw new NotFoundError("Data tidak ditemukan.");
  const waktu = r().formatPb(Date.now());
  rec.set(bidang, waktu);
  $app.save(rec);
  return e.json(200, { id: rec.id, [bidang]: waktu });
}

// Untuk onRecordEnrich consultations: belum_dibaca bagi orang tua pemilik atau dokter yang dipilih.
function tandaBelumDibaca(e) {
  const auth = e.requestInfo && e.requestInfo.auth;
  if (!auth || auth.collection().name !== "users") return;
  const rec = e.record;
  const peran = auth.getString("role");
  const pihak = peran === "orang_tua" && rec.getString("parent") === auth.id ? "orang_tua"
    : peran === "dokter" && rec.getString("doctor") === auth.id ? "dokter" : "";
  if (!pihak) return;
  const pesan = $app.findRecordsByFilter("consultation_messages", "consultation = {:c}", "", 0, 0, { c: rec.id })
    .map((m) => ({ sender_role: m.getString("sender_role"), created: m.getString("created") }));
  rec.withCustomData(true);
  rec.set("belum_dibaca", r().konsultasiBelumDibaca(pihak, {
    created: rec.getString("created"),
    dibaca_orang_tua_at: rec.getString("dibaca_orang_tua_at"),
    dibaca_dokter_at: rec.getString("dibaca_dokter_at"),
  }, pesan));
}

module.exports = { daftarAkun, ubahStatusAkun, ringkasanAdmin, ringkasanSaya, tandaiDibaca, tandaBelumDibaca };
