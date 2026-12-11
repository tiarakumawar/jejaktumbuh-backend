// Hook peran pengguna dan fitur layanan (dipanggil dari main.pb.js).
// Aturan bisnisnya ada di aturan.js (bisa dites tanpa PocketBase); file ini hanya membaca
// request, memanggil aturan, lalu melempar error PocketBase yang sesuai.
// Variabel global PocketBase ($app, $http, $os, BadRequestError, ForbiddenError, ApiError,
// __hooks) tersedia karena file ini di-require dari dalam handler.

const aturan = () => require(`${__hooks}/aturan.js`);

// Field sistem yang tidak dihitung sebagai "diubah pengguna".
const BIDANG_SISTEM = ["id", "created", "updated", "password", "tokenKey", "emailVisibility", "verified"];

// Daftar nama field yang nilainya berbeda dari data sebelum request ini.
function bidangBerubah(rec) {
  const asli = rec.original();
  const hasil = [];
  for (const f of rec.collection().fields) {
    const n = f.name;
    if (BIDANG_SISTEM.includes(n) || f.type === "autodate") continue;
    if (JSON.stringify(rec.get(n)) !== JSON.stringify(asli.get(n))) hasil.push(n);
  }
  return hasil;
}

// Peran akun yang sedang login ("" kalau tidak login atau superuser).
function peranAuth(e) {
  if (!e.auth || e.auth.collection().name !== "users") return "";
  return e.auth.getString("role");
}

// Tolak dengan 403 kalau akun yang login belum aktif (menunggu verifikasi atau ditolak admin).
// Akun yang belum aktif tetap bisa login dan membaca serta mengubah profilnya sendiri,
// tetapi semua aksi peran (anak, jadwal, layanan, pesanan, konsultasi) ditolak.
function wajibAktif(e) {
  if (!e.auth || e.auth.collection().name !== "users") return;
  const pesan = aturan().pesanAkunBelumAktif(e.auth.getString("status_akun"), e.auth.getString("alasan_penolakan"));
  if (pesan) throw new ForbiddenError(pesan);
}

// Tolak dengan 403 kalau akun yang login bukan salah satu peran yang diizinkan atau belum aktif.
// Superuser selalu boleh. Rule collection tetap menjadi penjaga utama; ini memberi pesan yang jelas.
function wajibPeran(e, daftarPeran, tindakan) {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth) throw new UnauthorizedError("Login diperlukan.");
  wajibAktif(e);
  if (!daftarPeran.includes(peranAuth(e))) {
    const nama = daftarPeran.map((p) => p.replace("_", " ")).join(" atau ");
    throw new ForbiddenError(`Hanya akun ${nama} yang bisa ${tindakan}.`);
  }
}

// Field profil dokter dibaca dari record users.
function profilDokter(rec) {
  return {
    spesialisasi: rec.getString("spesialisasi"),
    keterangan: rec.getString("keterangan"),
    area_layanan: rec.getString("area_layanan"),
    biaya_home_service: rec.getFloat("biaya_home_service"),
    terima_konsultasi: rec.getBool("terima_konsultasi"),
    terima_home_service: rec.getBool("terima_home_service"),
    tempat_praktik: rec.getString("tempat_praktik"),
    biaya_konsultasi: rec.getFloat("biaya_konsultasi"),
  };
}

function kosongkanProfilDokter(rec) {
  for (const b of ["spesialisasi", "keterangan", "area_layanan", "tempat_praktik"]) rec.set(b, "");
  rec.set("biaya_home_service", 0);
  rec.set("biaya_konsultasi", 0);
  rec.set("terima_konsultasi", false);
  rec.set("terima_home_service", false);
}

// Akun yang dibuat atau diubah superuser PocketBase (dashboard, tidak dibuka di gateway). Superuser
// juga satu-satunya yang membuat akun role admin (kontrak 1.5.0); admin memverifikasi akun dokter
// dan petugas lewat /api/admin (ringkasan_db.js). Untuk akun dari superuser: dokter, orang tua, dan
// admin tidak punya facility_id (dikosongkan), petugas wajib terhubung ke fasilitas yang benar-benar
// ada, menolak akun wajib menulis alasan_penolakan.
function aturAkunDariAdmin(e, isUpdate) {
  const rec = e.record;
  const hasil = aturan().aturAkunAdmin(
    rec.getString("role"), rec.getString("facility_id"), rec.getString("status_akun"), rec.getString("alasan_penolakan")
  );
  if (hasil.error) throw new BadRequestError(hasil.error);
  rec.set("facility_id", hasil.facility_id);
  rec.set("status_akun", hasil.status_akun);
  rec.set("alasan_penolakan", hasil.alasan_penolakan);
  if (rec.getString("role") !== "dokter") kosongkanProfilDokter(rec);
  const berubah = !isUpdate || rec.original().getString("facility_id") !== hasil.facility_id;
  if (hasil.facility_id && berubah) ambilFasilitas(hasil.facility_id);
}

// Pendaftaran lewat aplikasi: pengguna memilih role (orang_tua, dokter, petugas).
// Orang tua langsung aktif; dokter dan petugas menunggu verifikasi admin.
// status_akun dan alasan_penolakan kiriman pengguna selalu ditimpa.
function siapkanAkunBaru(e) {
  if (e.hasSuperuserAuth()) return aturAkunDariAdmin(e, false);
  const rec = e.record;
  const hasil = aturan().aturPendaftaran({
    role: rec.getString("role"),
    facility_id: rec.getString("facility_id"),
    ...profilDokter(rec),
  });
  if (hasil.error) throw new BadRequestError(hasil.error);
  rec.set("role", hasil.role);
  rec.set("status_akun", hasil.status_akun);
  rec.set("alasan_penolakan", "");
  rec.set("facility_id", hasil.facility_id);
  if (hasil.facility_id) ambilFasilitas(hasil.facility_id);
  if (hasil.profilDikosongkan) kosongkanProfilDokter(rec);
}

// Pemilik akun boleh mengubah nama, telepon, alamat, kata sandi, dan (khusus dokter) profil dokter,
// tetapi tidak boleh mengubah role, facility_id, status_akun, dan alasan_penolakan (403).
function cekUbahAkun(e) {
  if (e.hasSuperuserAuth()) return aturAkunDariAdmin(e, true);
  const peran = e.record.original().getString("role");
  const a = aturan();
  const berubah = bidangBerubah(e.record);
  const err = a.cekUbahAkun(berubah, peran);
  if (err) throw new ForbiddenError(err);
  if (peran === "dokter" && berubah.some((b) => a.BIDANG_PROFIL_DOKTER.includes(b))) {
    const errProfil = a.cekProfilDokter(profilDokter(e.record));
    if (errProfil) throw new BadRequestError(errProfil);
  }
}

// ---- Data fasilitas dari recommendation-service ----
// Fasilitas ada di database service lain, jadi ID-nya dicek lewat HTTP di jaringan Docker
// (tidak lewat gateway, sehingga tidak terkena cache dan pembatas request).
// Kalau recommendation-service tidak bisa dihubungi, penyimpanan ditolak 503 supaya tidak ada
// ID fasilitas yang belum terverifikasi.
function urlRekomendasi() {
  return $os.getenv("REKOMENDASI_URL") || "http://recommendation-service:8090";
}

function ambilFasilitas(id) {
  if (!/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("ID fasilitas tidak valid.");
  let res;
  try {
    res = $http.send({ url: `${urlRekomendasi()}/api/collections/facilities/records/${id}`, method: "GET", timeout: 3 });
  } catch (_) {
    throw new ApiError(503, "Data fasilitas sedang tidak bisa dicek. Coba lagi sebentar.");
  }
  if (res.statusCode === 404) throw new BadRequestError("Fasilitas tidak ditemukan.");
  if (res.statusCode !== 200) throw new ApiError(503, "Data fasilitas sedang tidak bisa dicek. Coba lagi sebentar.");
  return res.json;
}

// Fasilitas tempat anak terdaftar (children.facility_id dan facility_name) hanya diisi hook saat
// petugas menerima pengajuan penghubungan (facility_links). Lewat POST/PATCH /api/children
// nilainya tidak bisa diisi atau diganti (403); nilai yang sama dengan sebelumnya dibiarkan,
// supaya aplikasi yang mengirim ulang seluruh profil tetap bisa menyimpan.
function tolakFasilitasAnak(e, isUpdate) {
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const asli = isUpdate ? rec.original() : null;
  for (const f of ["facility_id", "facility_name"]) {
    const lama = asli ? asli.getString(f) : "";
    if (rec.getString(f) !== lama) {
      throw new ForbiddenError("Fasilitas anak (facility_id) tidak bisa diisi langsung. Ajukan penghubungan ke fasilitas lewat /api/facility-links; facility_id terisi setelah petugas fasilitas menerima.");
    }
  }
}

// ---- Penghubungan anak ke faskes (facility_links) ----
function daftarPengajuan(idAnak) {
  return $app.findRecordsByFilter("facility_links", "child = {:c}", "", 0, 0, { c: idAnak });
}
const ringkasPengajuan = (r) => ({ id: r.id, facility_id: r.getString("facility_id"), status: r.getString("status") });

function ubahStatusPengajuan(id, status, alasan) {
  const r = $app.findRecordById("facility_links", id);
  r.set("status", status);
  if (alasan) r.set("alasan", alasan);
  r.set("decided_at", sekarang());
  $app.save(r);
}

// Orang tua mengajukan penghubungan anaknya ke satu fasilitas. Status awal menunggu.
function siapkanPengajuan(e) {
  wajibPeran(e, ["orang_tua"], "mengajukan penghubungan anak ke fasilitas");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const anak = anakMilikSendiri(e);
  const fasilitas = ambilFasilitas(rec.getString("facility_id"));
  const rencana = aturan().rencanaPengajuan(daftarPengajuan(anak.id).map(ringkasPengajuan), fasilitas.id);
  if (rencana.error) throw new BadRequestError(rencana.error);
  rec.set("parent", e.auth.id);
  rec.set("child_name", anak.getString("name"));
  rec.set("child_sex", anak.getString("sex"));
  rec.set("facility_name", fasilitas.name);
  rec.set("status", "menunggu");
  rec.set("alasan", "");
  rec.set("handled_by", "");
  rec.set("decided_at", "");
  rec.set("dilihat_orang_tua_at", "");
}

// Setelah pengajuan baru tersimpan: pengajuan menunggu sebelumnya untuk anak yang sama dibatalkan.
function setelahPengajuan(e) {
  if (e.hasSuperuserAuth()) return;
  const daftar = daftarPengajuan(e.record.getString("child")).map(ringkasPengajuan).filter((l) => l.id !== e.record.id);
  for (const id of aturan().rencanaPengajuan(daftar, "").batalkan) {
    ubahStatusPengajuan(id, "dibatalkan", "Dibatalkan otomatis karena ada pengajuan baru.");
  }
}

// Petugas fasilitas itu menerima atau menolak (wajib alasan); orang tua membatalkan atau melepas.
// Mengembalikan { dari, ke } untuk setelahUbahPengajuan (dibaca sebelum disimpan).
function cekUbahPengajuan(e) {
  const info = { dari: e.record.original().getString("status"), ke: e.record.getString("status") };
  if (e.hasSuperuserAuth()) return info;
  const peran = cekUbahStatus(e, "facility_links");
  const rec = e.record;
  const dari = rec.original().getString("status");
  const ke = rec.getString("status");
  if (peran === "petugas") {
    tolakJika(aturan().cekAlasanTolak("facility_links", dari, ke, rec.getString("alasan")));
    rec.set("handled_by", e.auth.id);
  }
  if (dari !== ke) rec.set("decided_at", sekarang());
  return info;
}

// Setelah status berubah: diterima mengisi children.facility_id dan melepas hubungan lain;
// dilepas mengosongkan children.facility_id (kalau masih menunjuk fasilitas ini).
function setelahUbahPengajuan(e, info) {
  const rec = e.record;
  const { dari, ke } = info;
  if (dari === ke) return;
  const anak = $app.findRecordById("children", rec.getString("child"));
  if (ke === "diterima") {
    const akibat = aturan().akibatDiterima(daftarPengajuan(anak.id).map(ringkasPengajuan), rec.id);
    for (const id of akibat.dilepas) ubahStatusPengajuan(id, "dilepas", "Dilepas otomatis karena anak terhubung ke fasilitas lain.");
    for (const id of akibat.dibatalkan) ubahStatusPengajuan(id, "dibatalkan", "Dibatalkan otomatis karena pengajuan lain diterima.");
    anak.set("facility_id", rec.getString("facility_id"));
    anak.set("facility_name", rec.getString("facility_name"));
    $app.save(anak);
    for (const id of akibat.dilepas) batalkanJadwalWajibMendatang(anak.id, $app.findRecordById("facility_links", id).getString("facility_id"));
  } else if (ke === "dilepas") {
    if (anak.getString("facility_id") === rec.getString("facility_id")) {
      anak.set("facility_id", "");
      anak.set("facility_name", "");
      $app.save(anak);
    }
    batalkanJadwalWajibMendatang(anak.id, rec.getString("facility_id"));
  }
}

// Anak yang tidak lagi terhubung ke fasilitas: jadwal wajib yang belum lewat di fasilitas itu
// dibatalkan sistem. Jadwal wajib dihitung per fasilitas, jadi fasilitas baru tetap mendapat jadwal.
function batalkanJadwalWajibMendatang(idAnak, idFasilitas) {
  const daftar = $app.findRecordsByFilter("appointments",
    "child = {:c} && facility_id = {:f} && jenis = 'wajib' && (status = 'menunggu' || status = 'dikonfirmasi') && scheduled_at > {:t}",
    "", 0, 0, { c: idAnak, f: idFasilitas, t: sekarang() });
  for (const j of daftar) {
    j.set("status", "dibatalkan");
    j.set("status_note", "Dibatalkan sistem: anak tidak lagi terhubung ke fasilitas ini.");
    $app.save(j);
  }
}

// ---- Bantuan umum untuk collection layanan ----
function sekarang() {
  return new Date().toISOString().replace("T", " ");
}
const keTanggal = (s) => new Date(String(s).replace(" ", "T"));

// Lempar 403 kalau aturan.js mengembalikan pesan error.
function tolakJika(pesan) {
  if (pesan) throw new ForbiddenError(pesan);
}

// Ambil profil anak dan pastikan milik akun yang login (403 kalau bukan).
function anakMilikSendiri(e) {
  let anak;
  try {
    anak = $app.findRecordById("children", e.record.getString("child"));
  } catch (_) {
    throw new BadRequestError("Data anak tidak ditemukan.");
  }
  if (anak.getString("parent") !== e.auth.id) throw new ForbiddenError("Anak ini bukan milik akun Anda.");
  return anak;
}

// Cek field yang diubah dan perpindahan status untuk PATCH dari orang tua, petugas, atau dokter.
function cekUbahStatus(e, jenis) {
  wajibAktif(e);
  const peran = peranAuth(e);
  const a = aturan();
  tolakJika(a.cekBidangUbah(jenis, peran, bidangBerubah(e.record)));
  tolakJika(a.cekTransisi(jenis, peran, e.record.original().getString("status"), e.record.getString("status")));
  return peran;
}

// ---- Data anak, pengukuran, dan riwayat jajan: hanya orang tua pemilik yang boleh mengubah ----
// Rule collection sudah mengizinkan petugas dan dokter tertentu MELIHAT data anak (sesuai matriks
// akses), jadi ubah/hapus oleh mereka dijaga di sini dengan 403.
function wajibPemilikAnak(e, tindakan) {
  wajibPeran(e, ["orang_tua"], tindakan);
}

// Pengukuran dan riwayat jajan: anak yang dipilih harus milik akun yang login.
// Saat update, dicek lagi hanya kalau field child diganti.
function cekAnakCatatan(e, isUpdate, tindakan) {
  wajibPemilikAnak(e, tindakan);
  if (e.hasSuperuserAuth()) return null;
  if (isUpdate && e.record.getString("child") === e.record.original().getString("child")) return null;
  return anakMilikSendiri(e);
}

// ---- Riwayat jajan (snack_logs) dari CekJajan (MandaBita) ----
const jajan = () => require(`${__hooks}/jajan.js`);

// Hanya orang tua pemilik anak yang mencatat atau mengubah jajanan. Angka gizi per takaran saji
// divalidasi (tidak negatif, porsi > 0). Field ringkas diisi dari respons CekJajan kalau kosong.
function siapkanJajan(e, isUpdate) {
  cekAnakCatatan(e, isUpdate, isUpdate ? "mengubah riwayat jajan" : "mencatat jajanan");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const j = jajan();

  let hasil = null;
  try {
    hasil = JSON.parse(rec.getString("cekjajan_result") || "null");
  } catch (_) {
    hasil = null;
  }
  if (!hasil || typeof hasil !== "object" || Array.isArray(hasil)) {
    throw new BadRequestError("Hasil penilaian CekJajan (cekjajan_result) wajib diisi dengan respons CekJajan berupa objek JSON.");
  }
  if (!rec.getString("nutri_level") && typeof hasil.nutri_level === "string") rec.set("nutri_level", hasil.nutri_level.slice(0, 20));
  if (!rec.getString("ringkasan") && typeof hasil.ringkasan === "string") rec.set("ringkasan", hasil.ringkasan.slice(0, 1000));

  const err = j.cekCatatanJajan({
    name: rec.getString("name"),
    tanggal: rec.getString("eaten_at").slice(0, 10),
    serving_unit: rec.getString("serving_unit"),
    serving_size: rec.getFloat("serving_size"),
    portions: rec.getFloat("portions"),
    gula_g: rec.getFloat("gula_g"),
    natrium_mg: rec.getFloat("natrium_mg"),
    lemak_g: rec.getFloat("lemak_g"),
  }, j.tanggalWib(new Date()));
  if (err) throw new BadRequestError(err);

  rec.set("parent", e.auth.id);
  rec.set("source", j.SUMBER_DATA);
}

// Apakah dokter ini terkait dengan anak: pesanan home service yang ia terima atau konsultasi
// yang ia tangani. Dipakai endpoint ringkasan (sama dengan rule collection snack_logs).
function dokterTerkaitAnak(idDokter, idAnak) {
  for (const koleksi of ["home_visits", "consultations"]) {
    try {
      $app.findFirstRecordByFilter(koleksi, "child = {:c} && doctor = {:d}", { c: idAnak, d: idDokter });
      return true;
    } catch (_) {}
  }
  return false;
}

// GET /api/snack-summary?child=ID&from=YYYY-MM-DD&to=YYYY-MM-DD (bawaan 7 hari terakhir).
// Boleh untuk orang tua pemilik dan dokter terkait; selain itu 404 seperti data milik orang lain.
function ringkasanJajan(e) {
  const j = jajan();
  const info = e.requestInfo();
  const auth = e.auth;
  if (!auth) throw new UnauthorizedError("Login diperlukan.");
  const q = info.query || {};
  const idAnak = String(q.child || "");
  if (!idAnak) throw new BadRequestError("Parameter child wajib diisi.");

  let anak;
  try {
    anak = $app.findRecordById("children", idAnak);
  } catch (_) {
    throw new NotFoundError("Data anak tidak ditemukan.");
  }
  const superuser = auth.collection().name === "_superusers";
  if (!superuser) wajibAktif(e);
  const peran = superuser ? "" : auth.getString("role");
  const boleh = superuser ||
    (peran === "orang_tua" && anak.getString("parent") === auth.id) ||
    (peran === "dokter" && dokterTerkaitAnak(auth.id, idAnak));
  if (!boleh) throw new NotFoundError("Data anak tidak ditemukan.");

  const rentang = j.rentangTanggal(String(q.from || ""), String(q.to || ""), new Date());
  if (rentang.error) throw new BadRequestError(rentang.error);

  const catatan = $app.findRecordsByFilter(
    "snack_logs",
    "child = {:c} && eaten_at >= {:a} && eaten_at <= {:b}",
    "eaten_at", 0, 0,
    { c: idAnak, a: `${rentang.from} 00:00:00.000Z`, b: `${rentang.to} 23:59:59.999Z` }
  ).map((r) => ({
    name: r.getString("name"),
    portions: r.getFloat("portions"),
    gula_g: r.getFloat("gula_g"),
    natrium_mg: r.getFloat("natrium_mg"),
    lemak_g: r.getFloat("lemak_g"),
  }));

  const growth = require(`${__hooks}/growth.js`);
  const usia = growth.ageInMonths(keTanggal(anak.getString("birth_date")), new Date(`${rentang.to}T00:00:00Z`));
  const hasil = j.ringkasJajan(catatan, rentang, { usia_bulan: usia, sex: anak.getString("sex") });
  return e.json(200, { child: { id: anak.id, name: anak.getString("name"), sex: anak.getString("sex") }, ...hasil });
}

// ---- Menyembunyikan field per peran (hook onRecordEnrich) ----
// Petugas: data dasar anak saja, ditambah usia (bulan) dan pengukuran terakhir.
// Dokter: alamat lengkap home service baru terlihat setelah ia menerima pesanan.
function sembunyikanBidang(e, jenis) {
  const auth = e.requestInfo && e.requestInfo.auth;
  if (!auth || auth.collection().name !== "users") return;
  const peran = auth.getString("role");
  const rec = e.record;
  const sembunyi = aturan().bidangTersembunyi(jenis, peran, { authId: auth.id, doctor: rec.getString("doctor") });
  if (!sembunyi.length) return;
  if (jenis === "children" && peran === "petugas") {
    const growth = require(`${__hooks}/growth.js`);
    rec.withCustomData(true);
    const lahir = rec.getString("birth_date");
    rec.set("usia_bulan", lahir ? growth.ageInMonths(keTanggal(lahir), new Date()) : null);
    let terakhir = null;
    try {
      const m = $app.findRecordsByFilter("measurements", "child = {:c}", "-measured_at", 1, 0, { c: rec.id });
      if (m.length) {
        terakhir = {
          measured_at: m[0].getString("measured_at"),
          weight_kg: m[0].getFloat("weight_kg"),
          height_cm: m[0].getFloat("height_cm"),
        };
      }
    } catch (_) {}
    rec.set("pengukuran_terakhir", terakhir);
  }
  if (jenis === "facility_links" && peran === "petugas") {
    const growth = require(`${__hooks}/growth.js`);
    rec.withCustomData(true);
    let usia = null;
    try {
      const lahir = $app.findRecordById("children", rec.getString("child")).getString("birth_date");
      if (lahir) usia = growth.ageInMonths(keTanggal(lahir), new Date());
    } catch (_) {}
    rec.set("usia_bulan", usia);
  }
  rec.hide(...sembunyi);
}

// ---- Layanan fasilitas (facility_services) ----
// Hanya petugas yang bisa menambah layanan, dan selalu untuk fasilitasnya sendiri.
// layanan_rutin = true menandai layanan untuk pemeriksaan wajib bulanan.
function siapkanLayanan(e) {
  wajibPeran(e, ["petugas"], "menambah layanan fasilitas");
  if (e.hasSuperuserAuth()) return;
  const milik = e.auth.getString("facility_id");
  if (!milik) throw new ForbiddenError("Akun petugas ini belum terhubung ke fasilitas.");
  const dikirim = e.record.getString("facility_id");
  if (dikirim && dikirim !== milik) {
    throw new ForbiddenError("Petugas hanya bisa menambah layanan untuk fasilitasnya sendiri.");
  }
  e.record.set("facility_id", milik);
  e.record.set("created_by", e.auth.id);
}

function cekUbahLayanan(e) {
  if (e.hasSuperuserAuth()) return;
  wajibAktif(e);
  tolakJika(aturan().cekBidangUbah("facility_services", peranAuth(e), bidangBerubah(e.record)));
}

// Biaya 0 berarti biaya belum dicantumkan (BUKAN gratis). Respons diberi keterangan supaya jelas.
function keteranganBiayaLayanan(e) {
  const rec = e.record;
  rec.withCustomData(true);
  rec.set("fee_keterangan", rec.getFloat("fee") > 0 ? "" : "Biaya belum dicantumkan");
}

// ---- Jam layanan dan slot (service_hours) ----
// Satu baris = satu hari dalam seminggu untuk satu layanan fasilitas (petugas) atau satu dokter
// (jadwal praktik home service). Logika slot ada di slot.js.
const slotLib = () => require(`${__hooks}/slot.js`);

// Status pemesanan yang memakai kuota slot.
const STATUS_ISI = {
  appointments: ["menunggu", "dikonfirmasi", "selesai"],
  home_visits: ["menunggu", "diterima", "selesai"],
};

function bacaJam(r) {
  return {
    id: r.id,
    hari: r.getInt("hari"),
    jam_mulai: r.getString("jam_mulai"),
    jam_selesai: r.getString("jam_selesai"),
    durasi_slot_menit: r.getInt("durasi_slot_menit"),
    kuota: r.getInt("kuota"),
    keperluan: r.getString("keperluan"),
  };
}

// Jam milik satu layanan fasilitas atau satu dokter. pemilik: { service } atau { doctor, keperluan }.
// Untuk dokter, keperluan home_service (bawaan: jadwal praktik dengan slot) atau konsultasi
// (jam membalas konsultasi). Keduanya memakai collection service_hours yang sama.
function jamMilik(pemilik) {
  if (pemilik.service) {
    return $app.findRecordsByFilter("service_hours", "service = {:id}", "hari,jam_mulai", 0, 0, { id: pemilik.service }).map(bacaJam);
  }
  return $app.findRecordsByFilter(
    "service_hours", "doctor = {:id} && keperluan = {:k}", "hari,jam_mulai", 0, 0,
    { id: pemilik.doctor, k: pemilik.keperluan || "home_service" }
  ).map(bacaJam);
}

// Jumlah pemesanan aktif per waktu slot { ms: jumlah } untuk satu pemilik dalam rentang UTC [awal, akhir).
// koleksi appointments memakai field service; home_visits memakai assigned_doctor.
function hitungTerisi(koleksi, pemilik, awalMs, akhirMs, kecualiId) {
  const field = koleksi === "appointments" ? "service" : "assigned_doctor";
  const status = STATUS_ISI[koleksi].map((x) => `status = '${x}'`).join(" || ");
  const sl = slotLib();
  const daftar = $app.findRecordsByFilter(
    koleksi,
    `${field} = {:id} && scheduled_at >= {:a} && scheduled_at < {:b} && (${status})`,
    "", 0, 0,
    { id: pemilik.service || pemilik.doctor, a: sl.formatPb(awalMs), b: sl.formatPb(akhirMs) }
  );
  const terisi = {};
  for (const r of daftar) {
    if (kecualiId && r.id === kecualiId) continue;
    const ms = sl.bacaWaktu(r.getString("scheduled_at"));
    terisi[ms] = (terisi[ms] || 0) + 1;
  }
  return terisi;
}

// Cek waktu yang dipilih (scheduled_at) tepat di slot tersedia milik pemilik. Lempar 400 kalau tidak.
function wajibSlotTersedia(koleksi, pemilik, waktu, kecualiId) {
  const sl = slotLib();
  const ms = sl.bacaWaktu(waktu);
  const terisi = isNaN(ms) ? 0 : (hitungTerisi(koleksi, pemilik, ms, ms + 1, kecualiId)[ms] || 0);
  const hasil = sl.cekPilihSlot(jamMilik(pemilik), waktu, terisi, new Date());
  if (hasil.error) throw new BadRequestError(hasil.error);
  return hasil.slot;
}

// Setelah pemesanan tersimpan: hitung ulang isi slot. Kalau dua pemesanan masuk bersamaan dan
// melewati kuota, pemesanan ini dihapus lagi dan dibalas 409.
function cekKuotaSetelahSimpan(koleksi, pemilik, rec, kuota) {
  const sl = slotLib();
  const ms = sl.bacaWaktu(rec.getString("scheduled_at"));
  const daftar = $app.findRecordsByFilter(
    koleksi,
    `${koleksi === "appointments" ? "service" : "assigned_doctor"} = {:id} && scheduled_at = {:t} && (${STATUS_ISI[koleksi].map((x) => `status = '${x}'`).join(" || ")})`,
    "created,id", 0, 0,
    { id: pemilik.service || pemilik.doctor, t: sl.formatPb(ms) }
  );
  const urutan = daftar.findIndex((r) => r.id === rec.id);
  if (urutan >= kuota) {
    $app.delete($app.findRecordById(koleksi, rec.id));
    throw new ApiError(409, "Slot yang dipilih baru saja penuh. Pilih slot lain.");
  }
}

function dataJam(rec) {
  return {
    id: rec.id,
    hari: rec.getInt("hari"),
    jam_mulai: rec.getString("jam_mulai"),
    jam_selesai: rec.getString("jam_selesai"),
    durasi_slot_menit: rec.getInt("durasi_slot_menit"),
    kuota: rec.getInt("kuota"),
  };
}

// Jam konsultasi hanya berisi hari dan jam (tanpa slot dan kuota). Tumpang tindih hanya dicek
// terhadap jam dengan keperluan yang sama (dokter boleh membalas konsultasi saat jam praktik).
function validasiJam(rec, pemilik) {
  const sl = slotLib();
  const j = dataJam(rec);
  const err = pemilik.keperluan === "konsultasi"
    ? sl.cekJamKonsultasi(j) || sl.cekTumpangTindih(j, jamMilik(pemilik))
    : sl.cekJamLayanan(j) || sl.cekTumpangTindih(j, jamMilik(pemilik));
  if (err) throw new BadRequestError(err);
}

// Petugas menambah jam untuk layanan di fasilitasnya. Dokter menambah jadwal praktik home service
// (keperluan home_service, bawaan) atau jam konsultasi (keperluan konsultasi) untuk dirinya.
function siapkanJamLayanan(e) {
  wajibPeran(e, ["petugas", "dokter"], "menambah jam layanan");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  if (peranAuth(e) === "dokter") {
    if (rec.getString("service")) throw new ForbiddenError("Dokter hanya bisa menambah jadwal praktiknya sendiri (tanpa service).");
    const keperluan = rec.getString("keperluan") || "home_service";
    if (!["home_service", "konsultasi"].includes(keperluan)) throw new BadRequestError("Keperluan harus home_service atau konsultasi.");
    rec.set("keperluan", keperluan);
    rec.set("doctor", e.auth.id);
    rec.set("facility_id", "");
    if (keperluan === "konsultasi") {
      rec.set("durasi_slot_menit", 0);
      rec.set("kuota", 0);
    }
    validasiJam(rec, { doctor: e.auth.id, keperluan });
    return;
  }
  if (rec.getString("keperluan")) throw new ForbiddenError("Field keperluan hanya untuk jadwal dokter.");
  let layanan;
  try {
    layanan = $app.findRecordById("facility_services", rec.getString("service"));
  } catch (_) {
    throw new BadRequestError("Pilih layanan fasilitas (service) yang valid.");
  }
  if (layanan.getString("facility_id") !== e.auth.getString("facility_id")) {
    throw new ForbiddenError("Petugas hanya bisa mengatur jam layanan fasilitasnya sendiri.");
  }
  rec.set("doctor", "");
  rec.set("facility_id", layanan.getString("facility_id"));
  validasiJam(rec, { service: layanan.id });
}

function cekUbahJamLayanan(e) {
  if (e.hasSuperuserAuth()) return;
  wajibAktif(e);
  tolakJika(aturan().cekBidangUbah("service_hours", peranAuth(e), bidangBerubah(e.record)));
  const rec = e.record;
  if (rec.getString("keperluan") === "konsultasi") {
    rec.set("durasi_slot_menit", 0);
    rec.set("kuota", 0);
  }
  validasiJam(rec, rec.getString("service")
    ? { service: rec.getString("service") }
    : { doctor: rec.getString("doctor"), keperluan: rec.getString("keperluan") || "home_service" });
}

function hapusJamLayanan(e) {
  wajibPeran(e, ["petugas", "dokter"], "menghapus jam layanan");
}

// GET /api/service-slots?service=ID&from=YYYY-MM-DD&to=YYYY-MM-DD (publik)
// Slot yang sudah lewat, di luar jam layanan, atau penuh tidak dikembalikan.
function daftarSlotLayanan(e) {
  const q = e.requestInfo().query || {};
  const id = String(q.service || "");
  if (!id) throw new BadRequestError("Parameter service wajib diisi.");
  let layanan;
  try {
    layanan = $app.findRecordById("facility_services", id);
  } catch (_) {
    throw new NotFoundError("Layanan tidak ditemukan.");
  }
  return e.json(200, {
    service: {
      id: layanan.id, name: layanan.getString("name"), facility_id: layanan.getString("facility_id"),
      layanan_rutin: layanan.getBool("layanan_rutin"), fee: layanan.getFloat("fee"),
      fee_keterangan: layanan.getFloat("fee") > 0 ? "" : "Biaya belum dicantumkan",
    },
    ...hitungDaftarSlot("appointments", { service: layanan.id }, q),
  });
}

// Bagian bersama daftar slot layanan dan slot dokter.
function hitungDaftarSlot(koleksi, pemilik, q) {
  const sl = slotLib();
  const rentang = sl.rentangSlot(String(q.from || ""), String(q.to || ""), new Date());
  if (rentang.error) throw new BadRequestError(rentang.error);
  const batas = sl.batasRentang(rentang);
  const terisi = hitungTerisi(koleksi, pemilik, batas.awal, batas.akhir);
  const items = sl.slotTersedia(jamMilik(pemilik), rentang, terisi, new Date()).map((x) => ({
    mulai: x.mulai, selesai: x.selesai, tanggal: x.tanggal, hari: x.hari, jam: x.jam,
    kuota: x.kuota, sisa_kuota: x.sisa_kuota,
  }));
  return { from: rentang.from, to: rentang.to, zona_waktu: "Jam ditulis dalam WIB (UTC+7); mulai dan selesai dalam UTC.", totalItems: items.length, items };
}

// ---- Daftar dokter dan slot home service (publik) ----
// Hanya field profil publik: tanpa email, telepon, alamat, atau data akun lain.
// tersedia_sekarang / tersedia_berikutnya dihitung dari jam konsultasi (WIB) pada saat request,
// hanya untuk dokter yang menerima konsultasi. Ini informasi saja: konsultasi ke dokter yang sedang
// tidak tersedia tetap diterima (dibalas saat jam konsultasinya).
function profilPublikDokter(u, denganJadwal) {
  const sl = slotLib();
  const biaya = u.getFloat("biaya_home_service");
  const biayaKonsultasi = u.getFloat("biaya_konsultasi");
  const jamKonsultasi = jamMilik({ doctor: u.id, keperluan: "konsultasi" });
  const tersedia = u.getBool("terima_konsultasi")
    ? sl.ketersediaan(jamKonsultasi, new Date())
    : { tersedia_sekarang: false, tersedia_berikutnya: "" };
  const hasil = {
    id: u.id,
    name: u.getString("name"),
    spesialisasi: u.getString("spesialisasi"),
    keterangan: u.getString("keterangan"),
    area_layanan: u.getString("area_layanan"),
    biaya_home_service: biaya,
    biaya_keterangan: biaya > 0 ? "" : "Biaya belum dicantumkan",
    terima_konsultasi: u.getBool("terima_konsultasi"),
    terima_home_service: u.getBool("terima_home_service"),
    tempat_praktik: u.getString("tempat_praktik"),
    biaya_konsultasi: biayaKonsultasi,
    biaya_konsultasi_keterangan: biayaKonsultasi > 0 ? "" : "Biaya belum dicantumkan",
    jadwal_konsultasi: jamKonsultasi.map((j) => ({
      hari: j.hari, nama_hari: sl.NAMA_HARI[j.hari], jam_mulai: j.jam_mulai, jam_selesai: j.jam_selesai,
    })),
    tersedia_sekarang: tersedia.tersedia_sekarang,
    tersedia_berikutnya: tersedia.tersedia_berikutnya,
  };
  if (denganJadwal) {
    hasil.jadwal_praktik = jamMilik({ doctor: u.id }).map((j) => ({
      hari: j.hari, nama_hari: slotLib().NAMA_HARI[j.hari], jam_mulai: j.jam_mulai, jam_selesai: j.jam_selesai,
      durasi_slot_menit: j.durasi_slot_menit, kuota: j.kuota,
    }));
  }
  return hasil;
}

const yaTidak = (v) => ["1", "true", "ya"].includes(String(v || "").toLowerCase());

// GET /api/doctors?konsultasi=1&home_service=1&page=1&perPage=30 (publik)
// Hanya dokter dengan status_akun aktif. Filter konsultasi/home_service opsional.
function daftarDokter(e) {
  const q = e.requestInfo().query || {};
  let filter = "role = 'dokter' && status_akun = 'aktif'";
  if (yaTidak(q.konsultasi)) filter += " && terima_konsultasi = true";
  if (yaTidak(q.home_service)) filter += " && terima_home_service = true";
  const perPage = Math.min(100, Math.max(1, parseInt(q.perPage, 10) || 30));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const total = $app.countRecords("users", $dbx.exp(
    "role = 'dokter' AND status_akun = 'aktif'" +
    (yaTidak(q.konsultasi) ? " AND terima_konsultasi = TRUE" : "") +
    (yaTidak(q.home_service) ? " AND terima_home_service = TRUE" : "")
  ));
  const items = $app.findRecordsByFilter("users", filter, "name,id", perPage, (page - 1) * perPage)
    .map((u) => profilPublikDokter(u, true));
  return e.json(200, { page, perPage, totalItems: total, totalPages: Math.ceil(total / perPage), items });
}

// Dokter aktif dengan ID tertentu; 404 kalau tidak ada, bukan dokter, atau belum aktif.
function dokterAktif(id) {
  let u;
  try {
    u = $app.findRecordById("users", id);
  } catch (_) {
    throw new NotFoundError("Dokter tidak ditemukan.");
  }
  if (u.getString("role") !== "dokter" || u.getString("status_akun") !== "aktif") throw new NotFoundError("Dokter tidak ditemukan.");
  return u;
}

// GET /api/doctors/{id} (publik): profil publik satu dokter aktif.
function detailDokter(e) {
  return e.json(200, profilPublikDokter(dokterAktif(e.request.pathValue("id")), true));
}

// GET /api/doctors/{id}/slots?from=YYYY-MM-DD&to=YYYY-MM-DD (publik)
// Slot home service tersedia dari jadwal praktik dokter (yang lewat atau penuh tidak dikembalikan).
function daftarSlotDokter(e) {
  const u = dokterAktif(e.request.pathValue("id"));
  if (!u.getBool("terima_home_service")) throw new BadRequestError("Dokter ini tidak menerima home service.");
  return e.json(200, {
    doctor: profilPublikDokter(u, false),
    ...hitungDaftarSlot("home_visits", { doctor: u.id }, e.requestInfo().query || {}),
  });
}

// ---- Jadwal pemeriksaan (appointments) ----
function ambilLayananFasilitas(idLayanan, idFasilitas) {
  if (!idLayanan) throw new BadRequestError("Pilih layanan (service) untuk jadwal pemeriksaan.");
  let layanan;
  try {
    layanan = $app.findRecordById("facility_services", idLayanan);
  } catch (_) {
    throw new BadRequestError("Layanan tidak ditemukan.");
  }
  if (layanan.getString("facility_id") !== idFasilitas) {
    throw new BadRequestError("Layanan ini bukan milik fasilitas yang dipilih.");
  }
  return layanan;
}

const alamatFasilitas = (f) => [f.address, f.city].filter(Boolean).join(", ");

// Membuat jadwal pemeriksaan. Layanan wajib dipilih, dan waktunya harus tepat di slot tersedia
// (belum lewat, sesuai jam layanan, kuota belum penuh).
//   orang tua  jadwal tambahan untuk anaknya sendiri, status awal menunggu.
//   petugas    jadwal wajib untuk anak yang terhubung (diterima) ke fasilitasnya, status
//              dikonfirmasi; satu jadwal wajib per anak per bulan di fasilitas itu.
// Jadwal wajib otomatis tiap bulan dibuat cron (jadwal_wajib_db.js), bukan lewat request.
// Mengembalikan info untuk cekKuotaSetelahSimpan.
function siapkanJadwal(e) {
  wajibPeran(e, ["orang_tua", "petugas"], "membuat jadwal pemeriksaan");
  if (e.hasSuperuserAuth()) return null;
  const rec = e.record;
  const peran = peranAuth(e);
  let anak;
  let idFasilitas;
  if (peran === "orang_tua") {
    anak = anakMilikSendiri(e);
    idFasilitas = rec.getString("facility_id");
  } else {
    idFasilitas = e.auth.getString("facility_id");
    try {
      anak = $app.findRecordById("children", rec.getString("child"));
    } catch (_) {
      throw new BadRequestError("Data anak tidak ditemukan.");
    }
    if (anak.getString("facility_id") !== idFasilitas) {
      throw new ForbiddenError("Petugas hanya bisa membuat jadwal wajib untuk anak yang terhubung ke fasilitasnya.");
    }
  }
  const fasilitas = ambilFasilitas(idFasilitas);
  const layanan = ambilLayananFasilitas(rec.getString("service"), fasilitas.id);
  const slot = wajibSlotTersedia("appointments", { service: layanan.id }, rec.getString("scheduled_at"));

  rec.set("scheduled_at", slot.mulai);
  rec.set("facility_id", fasilitas.id);
  rec.set("parent", anak.getString("parent"));
  rec.set("child_name", anak.getString("name"));
  rec.set("facility_name", fasilitas.name);
  rec.set("facility_address", alamatFasilitas(fasilitas));
  rec.set("service_name", layanan.getString("name"));
  rec.set("status_note", "");
  if (peran === "orang_tua") {
    rec.set("jenis", "tambahan");
    rec.set("dibuat_oleh", "orang_tua");
    rec.set("bulan_wajib", "");
    rec.set("konfirmasi_orang_tua", "");
    rec.set("status", "menunggu");
    rec.set("handled_by", "");
  } else {
    const bulan = require(`${__hooks}/jadwal_wajib.js`).bulanWib(new Date(slot.ms));
    try {
      $app.findFirstRecordByFilter("appointments", "child = {:c} && facility_id = {:f} && jenis = 'wajib' && bulan_wajib = {:b}",
        { c: anak.id, f: fasilitas.id, b: bulan });
      throw new BadRequestError(`Anak ini sudah punya jadwal wajib di bulan ${bulan}. Pindahkan jadwal yang ada.`);
    } catch (err) {
      if (err instanceof BadRequestError) throw err;
    }
    rec.set("jenis", "wajib");
    rec.set("dibuat_oleh", "petugas");
    rec.set("bulan_wajib", bulan);
    rec.set("konfirmasi_orang_tua", "belum");
    rec.set("status", "dikonfirmasi");
    rec.set("handled_by", e.auth.id);
  }
  return { pemilik: { service: layanan.id }, kuota: slot.kuota };
}

// Orang tua: batalkan atau pindah jadwal tambahan; konfirmasi hadir atau pindah jadwal wajib.
// Petugas: ubah status (wajib: juga membatalkan), catatan status, atau pindah jadwal.
// Memindahkan (scheduled_at) hanya selama menunggu atau dikonfirmasi, ke slot tersedia layanan yang sama.
function cekUbahJadwal(e) {
  if (e.hasSuperuserAuth()) return;
  wajibAktif(e);
  const peran = peranAuth(e);
  const rec = e.record;
  const asli = rec.original();
  const a = aturan();
  tolakJika(a.cekBidangUbah("appointments", peran, bidangBerubah(rec)));
  const jenis = asli.getString("jenis");
  tolakJika(a.cekUbahJadwalJenis(peran, jenis,
    { status: asli.getString("status"), konfirmasi_orang_tua: asli.getString("konfirmasi_orang_tua") },
    { status: rec.getString("status"), konfirmasi_orang_tua: rec.getString("konfirmasi_orang_tua") }));
  if (rec.getString("scheduled_at") !== asli.getString("scheduled_at")) {
    tolakJika(a.cekPindahJadwal(asli.getString("status"), rec.getString("status"), asli.getString("service")));
    const slot = wajibSlotTersedia("appointments", { service: asli.getString("service") }, rec.getString("scheduled_at"), rec.id);
    rec.set("scheduled_at", slot.mulai);
    if (jenis === "wajib") {
      // Jadwal wajib yang dipindah petugas perlu dikonfirmasi hadir ulang oleh orang tua.
      if (peran === "petugas") rec.set("konfirmasi_orang_tua", "belum");
    } else if (peran === "orang_tua" && asli.getString("status") === "dikonfirmasi") {
      // Jadwal tambahan yang dipindah orang tua perlu dikonfirmasi ulang petugas.
      rec.set("status", "menunggu");
    }
  }
  if (peran === "petugas") {
    tolakJika(a.cekAlasanTolak("appointments", asli.getString("status"), rec.getString("status"), rec.getString("status_note")));
    rec.set("handled_by", e.auth.id);
  }
}

// ---- Pengukuran (measurements): sumber dan jadwal yang terhubung ----
// sumber: mandiri (orang tua, kapan saja; appointment opsional, kalau diisi harus jadwal wajib anak
// itu), faskes (petugas, wajib lewat jadwal di fasilitasnya). catatan_orang_tua hanya data lama.
// Satu jadwal satu pengukuran.
// Mengembalikan info untuk setelahPengukuran.
function siapkanPengukuran(e) {
  wajibPeran(e, ["orang_tua", "petugas"], "menambah pengukuran");
  if (e.hasSuperuserAuth()) return null;
  const rec = e.record;
  const peran = peranAuth(e);
  if (peran === "orang_tua") anakMilikSendiri(e);
  let jadwal = null;
  const idJadwal = rec.getString("appointment");
  if (idJadwal) {
    try {
      jadwal = $app.findRecordById("appointments", idJadwal);
    } catch (_) {
      throw new BadRequestError("Jadwal pemeriksaan (appointment) tidak ditemukan.");
    }
    try {
      $app.findFirstRecordByFilter("measurements", "appointment = {:a}", { a: idJadwal });
      throw new BadRequestError("Jadwal ini sudah punya hasil pengukuran.");
    } catch (err) {
      if (err instanceof BadRequestError) throw err;
    }
  }
  const sl = slotLib();
  const tanggal = rec.getString("measured_at") || new Date().toISOString();
  const hasil = aturan().tentukanSumberUkur(
    {
      peran, child: rec.getString("child"), facility_auth: e.auth.getString("facility_id"),
      tanggal_ukur: sl.tanggalWib(keTanggal(tanggal)), hari_ini: sl.tanggalWib(new Date()),
    },
    jadwal ? {
      child: jadwal.getString("child"), jenis: jadwal.getString("jenis"), status: jadwal.getString("status"),
      facility_id: jadwal.getString("facility_id"), bulan_wajib: jadwal.getString("bulan_wajib"),
      tanggal_jadwal: sl.tanggalWib(keTanggal(jadwal.getString("scheduled_at"))),
    } : null
  );
  if (hasil.error) throw new BadRequestError(hasil.error);
  rec.set("sumber", hasil.sumber);
  return { sumber: hasil.sumber, idJadwal, petugas: peran === "petugas" ? e.auth.id : "" };
}

// Setelah pengukuran tersimpan: jadwal yang terhubung ditandai selesai_mandiri (ukur mandiri)
// atau selesai (pengukuran faskes).
function setelahPengukuran(info) {
  if (!info || !info.idJadwal) return;
  const j = $app.findRecordById("appointments", info.idJadwal);
  j.set("status", info.sumber === "mandiri" ? "selesai_mandiri" : "selesai");
  if (info.petugas) j.set("handled_by", info.petugas);
  $app.save(j);
}

// Hanya orang tua pemilik yang mengubah pengukuran; pengukuran dari faskes tidak bisa diubah
// orang tua. sumber dan appointment tidak bisa diganti.
function cekUbahPengukuran(e) {
  cekAnakCatatan(e, true, "mengubah pengukuran");
  if (e.hasSuperuserAuth()) return;
  const asli = e.record.original();
  if (asli.getString("sumber") === "faskes") throw new ForbiddenError("Pengukuran dari faskes tidak bisa diubah orang tua.");
  if (e.record.getString("sumber") !== asli.getString("sumber") || e.record.getString("appointment") !== asli.getString("appointment")) {
    throw new ForbiddenError("Field sumber dan appointment pengukuran tidak bisa diubah.");
  }
  // Hasil ukur sendiri untuk jadwal wajib: measured_at tetap harus di tanggal pemeriksaan (WIB).
  const idJadwal = asli.getString("appointment");
  if (idJadwal && asli.getString("sumber") === "mandiri" && e.record.getString("measured_at") !== asli.getString("measured_at")) {
    const sl = slotLib();
    let tanggalJadwal = "";
    try {
      tanggalJadwal = sl.tanggalWib(keTanggal($app.findRecordById("appointments", idJadwal).getString("scheduled_at")));
    } catch (_) {}
    if (sl.tanggalWib(keTanggal(e.record.getString("measured_at"))) !== tanggalJadwal) throw new BadRequestError(aturan().PESAN_HARI_H);
  }
}

// Menghapus pengukuran: hanya orang tua, bukan pengukuran faskes. Menghapus hasil ukur mandiri
// mengembalikan jadwal wajibnya ke dikonfirmasi supaya bisa diukur lagi atau dihadiri.
function hapusPengukuran(e) {
  wajibPemilikAnak(e, "menghapus pengukuran");
  if (e.hasSuperuserAuth()) return;
  const sumber = e.record.getString("sumber");
  if (sumber === "faskes") throw new ForbiddenError("Pengukuran dari faskes tidak bisa dihapus orang tua.");
  const idJadwal = e.record.getString("appointment");
  if (sumber === "mandiri" && idJadwal) {
    try {
      const j = $app.findRecordById("appointments", idJadwal);
      if (j.getString("status") === "selesai_mandiri") {
        j.set("status", "dikonfirmasi");
        $app.save(j);
      }
    } catch (_) {}
  }
}

// ---- Home service (home_visits) ----
// Dokter yang dipilih (assigned_doctor): harus dokter aktif yang menerima layanan itu.
function ambilDokterDipilih(id, layanan) {
  let u = null;
  try {
    u = $app.findRecordById("users", id);
  } catch (_) {}
  const err = aturan().cekDokterDipilih(u ? {
    role: u.getString("role"), status_akun: u.getString("status_akun"),
    terima_home_service: u.getBool("terima_home_service"), terima_konsultasi: u.getBool("terima_konsultasi"),
    biaya_home_service: u.getFloat("biaya_home_service"),
  } : null, layanan);
  if (err) throw new BadRequestError(err);
  return u;
}

// Orang tua memesan untuk anaknya sendiri dengan memilih dokter (assigned_doctor) dan slot dari
// jadwal praktik dokter itu. Biaya diambil dari profil dokter saat pesanan dibuat.
// Alamat kosong diisi dari alamat profil akun. Alamat kasar (area) wajib: hanya ini yang terlihat
// dokter sebelum ia menerima pesanan. Mengembalikan info untuk cekKuotaSetelahSimpan.
function siapkanKunjungan(e) {
  wajibPeran(e, ["orang_tua"], "memesan home service");
  if (e.hasSuperuserAuth()) return null;
  const rec = e.record;
  const anak = anakMilikSendiri(e);

  if (!rec.getString("assigned_doctor")) throw new BadRequestError("Pilih dokter (assigned_doctor) untuk home service.");
  const dokter = ambilDokterDipilih(rec.getString("assigned_doctor"), "home_service");
  if (!rec.getString("address").trim()) rec.set("address", e.auth.getString("address"));
  if (!rec.getString("address").trim()) throw new BadRequestError("Alamat kunjungan wajib diisi.");
  if (rec.getString("area").trim().length < 3) {
    throw new BadRequestError("Isi alamat kasar (area), misalnya kelurahan atau kecamatan dan kota, minimal 3 karakter.");
  }
  const slot = wajibSlotTersedia("home_visits", { doctor: dokter.id }, rec.getString("scheduled_at"));

  rec.set("scheduled_at", slot.mulai);
  rec.set("parent", e.auth.id);
  rec.set("child_name", anak.getString("name"));
  rec.set("doctor", "");
  rec.set("doctor_name", dokter.getString("name"));
  rec.set("rejected_by", "");
  rec.set("status", "menunggu");
  rec.set("status_note", "");
  rec.set("fee", dokter.getFloat("biaya_home_service"));
  rec.set("payment_method", "");
  rec.set("payment_status", "belum_bayar");
  rec.set("paid_at", "");
  rec.set("status_diubah_at", "");
  rec.set("dilihat_orang_tua_at", "");
  return { pemilik: { doctor: dokter.id }, kuota: slot.kuota };
}

function dataBayar(r) {
  return {
    status: r.getString("status"),
    fee: r.getFloat("fee"),
    payment_method: r.getString("payment_method"),
    payment_status: r.getString("payment_status"),
  };
}

// Dokter yang dipilih menerima, menolak, atau menandai selesai (rule: hanya assigned_doctor yang
// melihat pesanan). Orang tua membatalkan atau membayar (simulasi). Saat diterima, doctor diisi
// dokter itu (memberi akses ke data anak); saat ditolak, dicatat di rejected_by.
// Perubahan status oleh selain orang tua mengisi status_diubah_at, supaya terhitung di
// /api/ringkasan-saya orang tua sampai ia menandai dilihat (POST /api/home-visits/{id}/dibaca).
function cekUbahKunjungan(e) {
  const rec = e.record;
  const ubahStatus = (peran) => {
    if (require(`${__hooks}/ringkasan.js`).perluTandaiStatusDiubah(peran, rec.original().getString("status"), rec.getString("status"))) {
      rec.set("status_diubah_at", sekarang());
    }
  };
  if (e.hasSuperuserAuth()) return ubahStatus("superuser");
  const peran = cekUbahStatus(e, "home_visits");
  const lama = dataBayar(rec.original());
  const baru = dataBayar(rec);
  tolakJika(aturan().cekPembayaran(peran, lama, baru));
  if (peran === "dokter") {
    if (rec.getString("assigned_doctor") !== e.auth.id) throw new ForbiddenError("Pesanan ini untuk dokter lain.");
    if (lama.status === "menunggu" && baru.status === "diterima") {
      rec.set("doctor", e.auth.id);
      rec.set("doctor_name", e.auth.getString("name"));
    }
    if (lama.status === "menunggu" && baru.status === "ditolak") rec.set("rejected_by", e.auth.id);
  }
  if (lama.payment_status !== "lunas" && baru.payment_status === "lunas") {
    rec.set("paid_at", new Date().toISOString().replace("T", " "));
  }
  ubahStatus(peran);
}

// ---- Konsultasi asinkron (consultations dan consultation_messages) ----

// Orang tua membuka konsultasi untuk anaknya sendiri dengan memilih dokter (doctor) yang menerima
// konsultasi. Hanya dokter itu yang melihat dan membalas. Status awal terbuka.
// Pembayaran simulasi (kontrak 1.5.1): fee diambil dari biaya_konsultasi dokter. Biaya > 0 membuat
// konsultasi menunggu_bayar (payment_status belum_bayar) dan dokter belum melihatnya; biaya 0 (belum
// dicantumkan) langsung terbuka dengan payment_status kosong. Field pembayaran kiriman klien ditolak 403.
function siapkanKonsultasi(e) {
  wajibPeran(e, ["orang_tua"], "membuka konsultasi");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const a = aturan();
  tolakJika(a.cekBidangBayarSaatBuat(Object.keys(e.requestInfo().body || {})));
  const anak = anakMilikSendiri(e);
  if (!rec.getString("doctor")) throw new BadRequestError("Pilih dokter (doctor) untuk konsultasi.");
  const dokter = ambilDokterDipilih(rec.getString("doctor"), "konsultasi");
  const awal = a.awalKonsultasi(dokter.getFloat("biaya_konsultasi"));
  rec.set("parent", e.auth.id);
  rec.set("child_name", anak.getString("name"));
  rec.set("doctor", dokter.id);
  rec.set("doctor_name", dokter.getString("name"));
  rec.set("status", awal.status);
  rec.set("fee", awal.fee);
  rec.set("payment_status", awal.payment_status);
  rec.set("payment_method", "");
  rec.set("paid_at", "");
  rec.set("closed_at", "");
  rec.set("catatan_sistem", "");
  // Pertanyaan awal ditulis orang tua sendiri, jadi baginya konsultasi ini sudah dibaca.
  rec.set("dibaca_orang_tua_at", sekarang());
  rec.set("dibaca_dokter_at", "");
}

// Update konsultasi: menutup (orang tua pemilik atau dokter yang dipilih), membatalkan selama
// menunggu_bayar (orang tua), atau membayar (orang tua: payment_method dan payment_status lunas).
// Saat lunas, server mengisi paid_at dan membuka konsultasi (status terbuka) untuk dokter.
// fee dan paid_at tidak bisa diubah siapa pun (cekBidangUbah); dokter tidak bisa mengubah pembayaran.
function cekUbahKonsultasi(e) {
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const asli = rec.original();
  const peran = cekUbahStatus(e, "consultations");
  const data = (r) => ({
    status: r.getString("status"), fee: r.getFloat("fee"),
    payment_method: r.getString("payment_method"), payment_status: r.getString("payment_status"),
  });
  const lama = data(asli);
  const baru = data(rec);
  tolakJika(aturan().cekPembayaranKonsultasi(peran, lama, baru));
  if (lama.payment_status !== "lunas" && baru.payment_status === "lunas") {
    // Dokter yang berhenti menerima konsultasi atau dinonaktifkan sejak konsultasi dibuat tidak bisa dibayar.
    ambilDokterDipilih(rec.getString("doctor"), "konsultasi");
    rec.set("paid_at", sekarang());
    rec.set("status", "terbuka");
  }
  if (rec.getString("status") === "ditutup" && asli.getString("status") !== "ditutup") {
    rec.set("closed_at", sekarang());
  }
}

// Pesan baru: pengirim diisi akun yang login. Balasan pertama dokter yang dipilih mengubah status
// konsultasi menjadi ditangani. Pengirim dianggap sudah membaca utas sampai saat itu
// (dibaca_orang_tua_at atau dibaca_dokter_at diisi waktu sekarang).
function siapkanPesan(e) {
  wajibPeran(e, ["orang_tua", "dokter"], "mengirim pesan konsultasi");
  if (e.hasSuperuserAuth()) return null;
  const rec = e.record;
  const peran = peranAuth(e);
  const idKonsultasi = rec.getString("consultation");
  let k;
  try {
    k = $app.findRecordById("consultations", idKonsultasi);
  } catch (_) {
    throw new BadRequestError("Konsultasi tidak ditemukan.");
  }
  const hasil = aturan().cekPesanKonsultasi(peran, e.auth.id, {
    status: k.getString("status"), parent: k.getString("parent"), doctor: k.getString("doctor"),
  });
  if (hasil.error) throw hasil.kode === 404 ? new NotFoundError(hasil.error) : new ForbiddenError(hasil.error);
  rec.set("sender", e.auth.id);
  rec.set("sender_role", peran);
  return { idKonsultasi, peran, ditangani: Boolean(hasil.ditangani) };
}

// Setelah pesan tersimpan: status ditangani (balasan pertama dokter) dan penanda dibaca pengirim.
function setelahPesan(info) {
  if (!info) return;
  const k = $app.findRecordById("consultations", info.idKonsultasi);
  if (info.ditangani) k.set("status", "ditangani");
  k.set(info.peran === "dokter" ? "dibaca_dokter_at" : "dibaca_orang_tua_at", sekarang());
  $app.save(k);
}

module.exports = {
  siapkanJajan, ringkasanJajan,
  bidangBerubah, peranAuth, wajibAktif, wajibPeran, profilDokter, wajibPemilikAnak, cekAnakCatatan, sembunyikanBidang, anakMilikSendiri, keTanggal, siapkanAkunBaru, cekUbahAkun, ambilFasilitas, tolakFasilitasAnak,
  siapkanPengajuan, setelahPengajuan, cekUbahPengajuan, setelahUbahPengajuan,
  siapkanPengukuran, setelahPengukuran, cekUbahPengukuran, hapusPengukuran, alamatFasilitas,
  siapkanLayanan, cekUbahLayanan, keteranganBiayaLayanan, siapkanJadwal, cekUbahJadwal,
  siapkanJamLayanan, cekUbahJamLayanan, hapusJamLayanan, daftarSlotLayanan, hitungDaftarSlot, daftarDokter, detailDokter, daftarSlotDokter, dokterAktif, profilPublikDokter, wajibSlotTersedia, cekKuotaSetelahSimpan, jamMilik, hitungTerisi, siapkanKunjungan, cekUbahKunjungan,
  siapkanKonsultasi, cekUbahKonsultasi, siapkanPesan, setelahPesan,
};
