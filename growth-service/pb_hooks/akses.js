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

// Tolak dengan 403 kalau akun yang login bukan salah satu peran yang diizinkan.
// Superuser selalu boleh. Rule collection tetap menjadi penjaga utama; ini memberi pesan yang jelas.
function wajibPeran(e, daftarPeran, tindakan) {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth) throw new UnauthorizedError("Login diperlukan.");
  if (!daftarPeran.includes(peranAuth(e))) {
    const nama = daftarPeran.map((p) => p.replace("_", " ")).join(" atau ");
    throw new ForbiddenError(`Hanya akun ${nama} yang bisa ${tindakan}.`);
  }
}

// Admin adalah superuser PocketBase (dashboard, tidak dibuka di gateway), bukan role di users.
// Hanya admin yang membuat akun petugas dan dokter. Untuk akun dari admin: dokter dan orang tua
// tidak punya facility_id (dikosongkan), petugas wajib terhubung ke fasilitas yang benar-benar ada.
function aturAkunDariAdmin(e, isUpdate) {
  const rec = e.record;
  const hasil = aturan().aturAkunAdmin(rec.getString("role"), rec.getString("facility_id"));
  if (hasil.error) throw new BadRequestError(hasil.error);
  rec.set("facility_id", hasil.facility_id);
  const berubah = !isUpdate || rec.original().getString("facility_id") !== hasil.facility_id;
  if (hasil.facility_id && berubah) ambilFasilitas(hasil.facility_id);
}

// Akun baru dari aplikasi selalu orang_tua; role dan facility_id kiriman pengguna ditimpa.
function siapkanAkunBaru(e) {
  if (e.hasSuperuserAuth()) return aturAkunDariAdmin(e, false);
  e.record.set("role", aturan().peranAkunBaru());
  e.record.set("facility_id", "");
}

// Pemilik akun boleh mengubah nama, telepon, alamat, dan kata sandi,
// tetapi tidak boleh mengubah role dan facility_id (403).
function cekUbahAkun(e) {
  if (e.hasSuperuserAuth()) return aturAkunDariAdmin(e, true);
  const err = aturan().cekUbahAkun(bidangBerubah(e.record));
  if (err) throw new ForbiddenError(err);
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

// Fasilitas tempat anak terdaftar: kalau facility_id diisi atau diganti, ID dicek ke
// recommendation-service dan nama fasilitas disalin ke facility_name.
// facility_name tidak bisa diisi langsung oleh pengguna.
function isiFasilitasAnak(e, isUpdate) {
  const rec = e.record;
  const id = rec.getString("facility_id");
  const idLama = isUpdate ? rec.original().getString("facility_id") : "";
  if (isUpdate && id === idLama) {
    rec.set("facility_name", rec.original().getString("facility_name"));
    return;
  }
  rec.set("facility_name", id ? ambilFasilitas(id).name : "");
}

// ---- Bantuan umum untuk collection layanan ----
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
  rec.hide(...sembunyi);
}

// ---- Layanan fasilitas (facility_services) ----
// Hanya petugas yang bisa menambah layanan, dan selalu untuk fasilitasnya sendiri.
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
  tolakJika(aturan().cekBidangUbah("facility_services", peranAuth(e), bidangBerubah(e.record)));
}

// ---- Jadwal pemeriksaan (appointments) ----
// Orang tua membuat jadwal untuk anaknya sendiri. Status awal selalu menunggu.
function siapkanJadwal(e) {
  wajibPeran(e, ["orang_tua"], "membuat jadwal pemeriksaan");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const anak = anakMilikSendiri(e);

  const err = aturan().cekWaktuMendatang(keTanggal(rec.getString("scheduled_at")), new Date());
  if (err) throw new BadRequestError(err);

  const fasilitas = ambilFasilitas(rec.getString("facility_id"));
  let namaLayanan = "";
  const idLayanan = rec.getString("service");
  if (idLayanan) {
    let layanan;
    try {
      layanan = $app.findRecordById("facility_services", idLayanan);
    } catch (_) {
      throw new BadRequestError("Layanan tidak ditemukan.");
    }
    if (layanan.getString("facility_id") !== fasilitas.id) {
      throw new BadRequestError("Layanan ini bukan milik fasilitas yang dipilih.");
    }
    namaLayanan = layanan.getString("name");
  }

  rec.set("parent", e.auth.id);
  rec.set("child_name", anak.getString("name"));
  rec.set("facility_name", fasilitas.name);
  rec.set("service_name", namaLayanan);
  rec.set("status", "menunggu");
  rec.set("status_note", "");
  rec.set("handled_by", "");
}

// Orang tua hanya bisa membatalkan; petugas mengubah status dan catatan status.
function cekUbahJadwal(e) {
  if (e.hasSuperuserAuth()) return;
  const peran = cekUbahStatus(e, "appointments");
  const rec = e.record;
  if (peran === "petugas") {
    tolakJika(aturan().cekAlasanTolak("appointments", rec.original().getString("status"), rec.getString("status"), rec.getString("status_note")));
    rec.set("handled_by", e.auth.id);
  }
}

// ---- Home service (home_visits) ----
// Orang tua memesan untuk anaknya sendiri. Alamat kosong diisi dari alamat profil akun.
// Alamat kasar (area, misalnya "Coblong, Kota Bandung") wajib diisi: hanya ini yang terlihat dokter
// sebelum ia menerima pesanan, supaya ia bisa menilai jaraknya.
function siapkanKunjungan(e) {
  wajibPeran(e, ["orang_tua"], "memesan home service");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const anak = anakMilikSendiri(e);

  if (!rec.getString("address").trim()) rec.set("address", e.auth.getString("address"));
  if (!rec.getString("address").trim()) throw new BadRequestError("Alamat kunjungan wajib diisi.");
  if (rec.getString("area").trim().length < 3) {
    throw new BadRequestError("Isi alamat kasar (area), misalnya kelurahan atau kecamatan dan kota, minimal 3 karakter.");
  }
  const err = aturan().cekWaktuMendatang(keTanggal(rec.getString("scheduled_at")), new Date());
  if (err) throw new BadRequestError(err);

  rec.set("parent", e.auth.id);
  rec.set("child_name", anak.getString("name"));
  rec.set("doctor", "");
  rec.set("doctor_name", "");
  rec.set("rejected_by", "");
  rec.set("status", "menunggu");
  rec.set("status_note", "");
  rec.set("fee", 0);
  rec.set("payment_method", "");
  rec.set("payment_status", "belum_bayar");
  rec.set("paid_at", "");
}

function dataBayar(r) {
  return {
    status: r.getString("status"),
    fee: r.getFloat("fee"),
    payment_method: r.getString("payment_method"),
    payment_status: r.getString("payment_status"),
  };
}

// Dokter menerima (dengan biaya), menolak, atau menandai selesai. Orang tua membatalkan atau
// membayar (simulasi). Pesanan yang diterima menjadi milik dokter tersebut (doctor). Dokter yang
// menolak dicatat di rejected_by, bukan di doctor, sehingga ia tidak mendapat akses ke data anak.
function cekUbahKunjungan(e) {
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const peran = cekUbahStatus(e, "home_visits");
  const lama = dataBayar(rec.original());
  const baru = dataBayar(rec);
  const a = aturan();
  tolakJika(a.cekPembayaran(peran, lama, baru));
  if (peran === "dokter") {
    tolakJika(a.cekBiayaKunjungan(lama, baru));
    if (lama.status === "menunggu" && baru.status === "diterima") {
      rec.set("doctor", e.auth.id);
      rec.set("doctor_name", e.auth.getString("name"));
    }
    if (lama.status === "menunggu" && baru.status === "ditolak") rec.set("rejected_by", e.auth.id);
  }
  if (lama.payment_status !== "lunas" && baru.payment_status === "lunas") {
    rec.set("paid_at", new Date().toISOString().replace("T", " "));
  }
}

// ---- Konsultasi asinkron (consultations dan consultation_messages) ----
const sekarang = () => new Date().toISOString().replace("T", " ");

// Orang tua membuka konsultasi untuk anaknya sendiri. Status awal terbuka, belum ada dokter.
function siapkanKonsultasi(e) {
  wajibPeran(e, ["orang_tua"], "membuka konsultasi");
  if (e.hasSuperuserAuth()) return;
  const rec = e.record;
  const anak = anakMilikSendiri(e);
  rec.set("parent", e.auth.id);
  rec.set("child_name", anak.getString("name"));
  rec.set("doctor", "");
  rec.set("doctor_name", "");
  rec.set("status", "terbuka");
  rec.set("closed_at", "");
}

// Update konsultasi hanya untuk menutupnya (orang tua pemilik atau dokter penangan).
function cekUbahKonsultasi(e) {
  if (e.hasSuperuserAuth()) return;
  cekUbahStatus(e, "consultations");
  if (e.record.getString("status") === "ditutup" && e.record.original().getString("status") !== "ditutup") {
    e.record.set("closed_at", sekarang());
  }
}

// Pesan baru: pengirim diisi akun yang login. Balasan pertama dokter mengambil konsultasi
// (dalam transaksi, supaya dua dokter yang membalas bersamaan tidak sama-sama menjadi penangan).
function siapkanPesan(e) {
  wajibPeran(e, ["orang_tua", "dokter"], "mengirim pesan konsultasi");
  if (e.hasSuperuserAuth()) return;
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
  if (hasil.error) throw new ForbiddenError(hasil.error);

  if (hasil.ambil) {
    $app.runInTransaction((tx) => {
      const terbaru = tx.findRecordById("consultations", idKonsultasi);
      const penangan = terbaru.getString("doctor");
      if (penangan && penangan !== e.auth.id) {
        throw new ApiError(409, "Konsultasi ini baru saja ditangani dokter lain.");
      }
      terbaru.set("doctor", e.auth.id);
      terbaru.set("doctor_name", e.auth.getString("name"));
      terbaru.set("status", "ditangani");
      tx.save(terbaru);
    });
  }
  rec.set("sender", e.auth.id);
  rec.set("sender_role", peran);
}

module.exports = {
  siapkanJajan, ringkasanJajan,
  bidangBerubah, peranAuth, wajibPeran, wajibPemilikAnak, cekAnakCatatan, sembunyikanBidang, anakMilikSendiri, keTanggal, siapkanAkunBaru, cekUbahAkun, ambilFasilitas, isiFasilitasAnak,
  siapkanLayanan, cekUbahLayanan, siapkanJadwal, cekUbahJadwal, siapkanKunjungan, cekUbahKunjungan,
  siapkanKonsultasi, cekUbahKonsultasi, siapkanPesan,
};
