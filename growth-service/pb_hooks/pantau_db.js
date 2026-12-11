// Route pemantauan aktivitas oleh admin tanpa data kesehatan (kontrak 1.6.0). Semua hanya baca.
// Dipanggil dari main.pb.js. Aturan, penyamaran nama, dan daftar kunci yang diizinkan ada di
// pantau.js (dites tanpa PocketBase). Query di sini SENGAJA hanya memilih kolom yang diizinkan:
// berat, tinggi, IMT, z-score, status gizi, topik, pertanyaan, isi pesan, keluhan, alamat lengkap,
// dan catatan tidak pernah dibaca dari database untuk admin.
// Variabel global PocketBase ($app, $http, $os, DynamicModel, arrayOf, BadRequestError,
// NotFoundError, ApiError, __hooks) tersedia karena file ini di-require dari handler.

const p = () => require(`${__hooks}/pantau.js`);

function wajibAdmin(e) {
  // Pemeriksaan yang sama dengan /api/admin/akun: login, akun users aktif, role admin (selain itu 401/403).
  if (!e.auth) throw new UnauthorizedError("Login diperlukan.");
  if (e.auth.collection().name !== "users") throw new ForbiddenError("Endpoint ini untuk akun pengguna JejakTumbuh.");
  require(`${__hooks}/akses.js`).wajibAktif(e);
  if (e.auth.getString("role") !== "admin") throw new ForbiddenError("Hanya akun admin yang bisa memakai endpoint ini.");
}

function hitung(sql, params) {
  const m = new DynamicModel({ n: 0 });
  $app.db().newQuery(sql).bind(params || {}).one(m);
  return m.n;
}

// Definisi query per jenis. kolom = template DynamicModel (semua kolom memakai COALESCE supaya tidak NULL).
const QUERY = {
  konsultasi: {
    dari: `consultations c LEFT JOIN users d ON d.id = c.doctor LEFT JOIN users u ON u.id = c.parent
      LEFT JOIN children ch ON ch.id = c.child`,
    pilih: `c.id AS id, c.created AS created, c.status AS status, COALESCE(c.payment_status, '') AS payment_status,
      COALESCE(NULLIF(d.name, ''), c.doctor_name, '') AS nama_dokter, COALESCE(u.name, '') AS nama_orang_tua,
      COALESCE(ch.name, c.child_name, '') AS nama_anak, COALESCE(ch.birth_date, '') AS lahir_anak,
      (SELECT COUNT(*) FROM consultation_messages m WHERE m.consultation = c.id) AS jumlah_pesan,
      COALESCE((SELECT MAX(m.created) FROM consultation_messages m WHERE m.consultation = c.id AND m.sender_role = 'dokter'), '') AS waktu_balasan_terakhir`,
    kolom: { id: "", created: "", status: "", payment_status: "", nama_dokter: "", nama_orang_tua: "", nama_anak: "", lahir_anak: "", jumlah_pesan: 0, waktu_balasan_terakhir: "" },
    waktu: "c.created", status: "c.status", dokter: "c.doctor", urut: "c.created DESC, c.id DESC",
  },
  kunjungan: {
    dari: `home_visits h LEFT JOIN users d ON d.id = h.assigned_doctor LEFT JOIN users u ON u.id = h.parent
      LEFT JOIN children ch ON ch.id = h.child`,
    pilih: `h.id AS id, h.scheduled_at AS scheduled_at, h.status AS status, COALESCE(h.payment_status, '') AS payment_status,
      COALESCE(NULLIF(d.name, ''), h.doctor_name, '') AS nama_dokter, COALESCE(u.name, '') AS nama_orang_tua,
      COALESCE(ch.name, h.child_name, '') AS nama_anak, COALESCE(h.area, '') AS area`,
    kolom: { id: "", scheduled_at: "", status: "", payment_status: "", nama_dokter: "", nama_orang_tua: "", nama_anak: "", area: "" },
    waktu: "h.scheduled_at", status: "h.status", dokter: "h.assigned_doctor", urut: "h.scheduled_at DESC, h.id DESC",
  },
  jadwal: {
    dari: "appointments a LEFT JOIN children ch ON ch.id = a.child",
    pilih: `a.id AS id, a.scheduled_at AS scheduled_at, COALESCE(a.jenis, '') AS jenis, a.status AS status,
      COALESCE(a.konfirmasi_orang_tua, '') AS konfirmasi_orang_tua, a.facility_id AS facility_id,
      COALESCE(a.facility_name, '') AS facility_name, COALESCE(a.service_name, '') AS service_name,
      COALESCE(ch.name, a.child_name, '') AS nama_anak`,
    kolom: { id: "", scheduled_at: "", jenis: "", status: "", konfirmasi_orang_tua: "", facility_id: "", facility_name: "", service_name: "", nama_anak: "" },
    waktu: "a.scheduled_at", status: "a.status", faskes: "a.facility_id", urut: "a.scheduled_at DESC, a.id DESC",
  },
  pengukuran: {
    dari: "measurements m LEFT JOIN appointments a ON a.id = m.appointment LEFT JOIN children ch ON ch.id = m.child",
    pilih: `m.id AS id, m.measured_at AS measured_at, COALESCE(m.sumber, '') AS sumber,
      COALESCE(a.facility_id, '') AS facility_id, COALESCE(a.facility_name, '') AS facility_name,
      COALESCE(ch.name, '') AS nama_anak, COALESCE(ch.birth_date, '') AS lahir_anak`,
    kolom: { id: "", measured_at: "", sumber: "", facility_id: "", facility_name: "", nama_anak: "", lahir_anak: "" },
    waktu: "m.measured_at", sumber: "m.sumber", faskes: "a.facility_id", urut: "m.measured_at DESC, m.id DESC",
  },
};

// GET /api/admin/pantau/{jenis}?page=&perPage=&status=&dokter=&faskes=&sumber=&dari=&sampai=
function daftarPantau(e, jenis) {
  wajibAdmin(e);
  const P = p();
  const q = e.requestInfo().query || {};
  const s = P.saringan(jenis, q);
  if (s.error) throw new BadRequestError(s.error);
  const h = P.halaman(q);
  const def = QUERY[jenis];
  const syarat = [];
  const params = {};
  if (s.status) { syarat.push(`${def.status} = {:status}`); params.status = s.status; }
  if (s.dokter) { syarat.push(`${def.dokter} = {:dokter}`); params.dokter = s.dokter; }
  if (s.faskes) { syarat.push(`${def.faskes} = {:faskes}`); params.faskes = s.faskes; }
  if (s.sumber) { syarat.push(`${def.sumber} = {:sumber}`); params.sumber = s.sumber; }
  if (s.awal) { syarat.push(`${def.waktu} >= {:awal}`); params.awal = s.awal; }
  if (s.akhir) { syarat.push(`${def.waktu} < {:akhir}`); params.akhir = s.akhir; }
  const where = syarat.length ? `WHERE ${syarat.join(" AND ")}` : "";
  const total = hitung(`SELECT COUNT(*) AS n FROM ${def.dari} ${where}`, params);
  const baris = arrayOf(new DynamicModel(def.kolom));
  $app.db().newQuery(`SELECT ${def.pilih} FROM ${def.dari} ${where} ORDER BY ${def.urut} LIMIT ${h.perPage} OFFSET ${h.offset}`)
    .bind(params).all(baris);
  const sekarang = new Date();
  const items = baris.map((b) => {
    const mentah = {};
    for (const k of Object.keys(def.kolom)) mentah[k] = b[k];
    return P.bentukBaris(jenis, mentah, sekarang);
  });
  const saringanDipakai = {};
  for (const k of ["status", "dokter", "faskes", "sumber"]) if (s[k]) saringanDipakai[k] = s[k];
  if (q.dari) saringanDipakai.dari = String(q.dari);
  if (q.sampai) saringanDipakai.sampai = String(q.sampai);
  return e.json(200, {
    page: h.page, perPage: h.perPage, totalItems: total, totalPages: Math.ceil(total / h.perPage),
    saringan: saringanDipakai, items,
  });
}

// ---- Faskes ----

function urlRekomendasi() {
  return $os.getenv("REKOMENDASI_URL") || "http://recommendation-service:8090";
}

// Data publik fasilitas dari recommendation-service (nama, jenis, kota). 503 kalau tidak bisa dihubungi.
function ambilFaskes(id) {
  let res;
  const url = id
    ? `${urlRekomendasi()}/api/collections/facilities/records/${id}`
    : `${urlRekomendasi()}/api/collections/facilities/records?perPage=500&sort=name`;
  try {
    res = $http.send({ url, method: "GET", timeout: 5 });
  } catch (_) {
    throw new ApiError(503, "Data fasilitas sedang tidak bisa diambil. Coba lagi sebentar.");
  }
  if (id && res.statusCode === 404) throw new NotFoundError("Fasilitas tidak ditemukan.");
  if (res.statusCode !== 200) throw new ApiError(503, "Data fasilitas sedang tidak bisa diambil. Coba lagi sebentar.");
  const ringkas = (f) => ({ id: f.id, name: f.name, type: f.type, city: f.city });
  return id ? ringkas(res.json) : (res.json.items || []).map(ringkas);
}

function isiFaskes(f, bulan, denganPetugas) {
  const P = p();
  const layanan = $app.findRecordsByFilter("facility_services", "facility_id = {:f}", "name", 0, 0, { f: f.id }).map((r) => ({
    id: r.id, name: r.getString("name"), layanan_rutin: r.getBool("layanan_rutin"),
  }));
  const jam = $app.findRecordsByFilter("service_hours", "facility_id = {:f} && service != ''", "hari,jam_mulai", 0, 0, { f: f.id }).map((r) => ({
    service: r.getString("service"), hari: r.getInt("hari"), jam_mulai: r.getString("jam_mulai"), jam_selesai: r.getString("jam_selesai"),
    durasi_slot_menit: r.getInt("durasi_slot_menit"), kuota: r.getInt("kuota"),
  }));
  const hasil = {
    id: f.id, nama: f.name, jenis: f.type, kota: f.city,
    ...P.susunLayanan(layanan, jam),
    jumlah_petugas_aktif: hitung("SELECT COUNT(*) AS n FROM users WHERE role = 'petugas' AND status_akun = 'aktif' AND facility_id = {:f}", { f: f.id }),
    jumlah_anak_terhubung: hitung("SELECT COUNT(*) AS n FROM children WHERE facility_id = {:f}", { f: f.id }),
    jadwal_bulan_ini: {
      bulan: bulan.bulan,
      jumlah: hitung("SELECT COUNT(*) AS n FROM appointments WHERE facility_id = {:f} AND scheduled_at >= {:a} AND scheduled_at < {:b}",
        { f: f.id, a: bulan.awal, b: bulan.akhir }),
    },
  };
  if (denganPetugas) {
    // Nama dan status akun petugas saja; email ada di /api/admin/akun untuk verifikasi.
    hasil.petugas = $app.findRecordsByFilter("users", "role = 'petugas' && facility_id = {:f}", "name,id", 0, 0, { f: f.id })
      .map((u) => ({ id: u.id, nama: u.getString("name"), status_akun: u.getString("status_akun") }));
  }
  return hasil;
}

// GET /api/admin/faskes?type=puskesmas&q=dago&page=&perPage=
function daftarFaskes(e) {
  wajibAdmin(e);
  const P = p();
  const q = e.requestInfo().query || {};
  const h = P.halaman(q);
  const semua = P.saringFaskes(ambilFaskes(""), q);
  const bulan = require(`${__hooks}/ringkasan.js`).rentangBulanIniWib(new Date());
  const items = semua.slice(h.offset, h.offset + h.perPage).map((f) => isiFaskes(f, bulan, false));
  return e.json(200, {
    page: h.page, perPage: h.perPage, totalItems: semua.length, totalPages: Math.ceil(semua.length / h.perPage),
    bulan: bulan.bulan, items,
  });
}

// GET /api/admin/faskes/{id}
function detailFaskes(e) {
  wajibAdmin(e);
  const id = e.request.pathValue("id");
  if (!/^[a-z0-9]{15}$/.test(id)) throw new NotFoundError("Fasilitas tidak ditemukan.");
  const bulan = require(`${__hooks}/ringkasan.js`).rentangBulanIniWib(new Date());
  return e.json(200, isiFaskes(ambilFaskes(id), bulan, true));
}

module.exports = { daftarPantau, daftarFaskes, detailFaskes };
