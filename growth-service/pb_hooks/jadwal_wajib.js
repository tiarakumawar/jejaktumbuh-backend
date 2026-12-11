// Jadwal pemeriksaan wajib otomatis (dipakai cron di main.pb.js).
// File ini murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan
// node --test (growth-service/tests/jadwal_wajib.test.js). Bagian yang membaca dan menulis
// database ada di jadwal_wajib_db.js.
//
// KEPUTUSAN TIM (bukan aturan resmi): semua anak yang terhubung ke faskes mendapat satu jadwal
// pemeriksaan wajib setiap FREKUENSI_BULAN bulan. Ubah angka ini kalau keputusan tim berubah.
const FREKUENSI_BULAN = 1;

// Jadwal wajib otomatis paling cepat dibuat untuk besok (WIB), supaya orang tua sempat bersiap.
const JEDA_HARI_MINIMAL = 1;

const WIB_MS = 7 * 3600000;

// Bulan WIB "YYYY-MM" dari sebuah Date.
function bulanWib(d) {
  return new Date(d.getTime() + WIB_MS).toISOString().slice(0, 7);
}

function geserBulan(bulan, n) {
  const [y, m] = bulan.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

const indeksBulan = (bulan) => Number(bulan.slice(0, 4)) * 12 + Number(bulan.slice(5, 7)) - 1;

// Rentang tanggal (WIB) satu bulan: { from: "YYYY-MM-01", to: "YYYY-MM-<akhir>" }.
function rentangBulan(bulan) {
  const akhir = new Date(Date.UTC(Number(bulan.slice(0, 4)), Number(bulan.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return { from: `${bulan}-01`, to: akhir };
}

// Bulan yang dipastikan punya jadwal wajib pada setiap run: bulan ini dan bulan jadwal berikutnya.
function bulanTarget(sekarang) {
  const ini = bulanWib(sekarang);
  return [ini, geserBulan(ini, FREKUENSI_BULAN)];
}

// Apakah bulan target sudah tercakup jadwal wajib yang ada. Jadwal di bulan b mencakup bulan
// b sampai b + FREKUENSI_BULAN - 1. Jadwal dengan status apa pun dihitung, termasuk yang dibatalkan
// petugas (keputusan tim: pembatalan petugas tidak langsung dibuat ulang oleh cron).
function sudahTercakup(target, daftarBulanWajib) {
  const t = indeksBulan(target);
  return daftarBulanWajib.some((b) => {
    const i = indeksBulan(b);
    return i <= t && t < i + FREKUENSI_BULAN;
  });
}

// Bulan target yang belum punya jadwal wajib untuk satu anak.
function bulanPerluJadwal(sekarang, daftarBulanWajib) {
  return bulanTarget(sekarang).filter((b) => !sudahTercakup(b, daftarBulanWajib));
}

// Rentang pencarian slot untuk bulan target: dari awal bulan atau besok (WIB), mana yang lebih akhir.
// null kalau bulan itu sudah habis.
function rentangCari(bulan, sekarang) {
  const r = rentangBulan(bulan);
  const besok = new Date(sekarang.getTime() + WIB_MS + JEDA_HARI_MINIMAL * 86400000).toISOString().slice(0, 10);
  const from = r.from > besok ? r.from : besok;
  if (from > r.to) return null;
  return { from, to: r.to };
}

// Pilih slot tersedia paling awal dari beberapa layanan rutin.
// kandidat: [{ service, slots: [{ ms, ... }] }] (slots sudah berurutan). Kalau sama waktunya,
// layanan yang lebih dulu di daftar dipilih. Mengembalikan { service, slot } atau null.
function slotPertama(kandidat) {
  let pilih = null;
  for (const k of kandidat) {
    const s = k.slots[0];
    if (s && (!pilih || s.ms < pilih.slot.ms)) pilih = { service: k.service, slot: s };
  }
  return pilih;
}

// Pilihan aksi orang tua untuk jadwal wajib yang masih berjalan.
//   konfirmasi_hadir  status dikonfirmasi, waktunya belum lewat, dan belum dikonfirmasi hadir
//   pindah            status menunggu atau dikonfirmasi (ke slot lain yang tersedia)
//   ukur_mandiri      status menunggu atau dikonfirmasi (mengirim pengukuran sendiri)
// Jadwal tambahan tidak punya pilihan ini (orang tua bisa membatalkan atau memindahkannya).
const tanggalWibDari = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);

function aksiJadwalWajib(jadwal, sekarang) {
  if (jadwal.jenis !== "wajib" || !["menunggu", "dikonfirmasi"].includes(jadwal.status)) return [];
  const aksi = [];
  const ms = new Date(String(jadwal.scheduled_at).replace(" ", "T")).getTime();
  if (jadwal.status === "dikonfirmasi" && jadwal.konfirmasi_orang_tua !== "hadir" && ms > sekarang.getTime()) {
    aksi.push("konfirmasi_hadir");
  }
  aksi.push("pindah");
  // Ukur sendiri hanya pada hari pemeriksaan (tanggal WIB hari ini = tanggal WIB jadwal).
  if (tanggalWibDari(ms) === tanggalWibDari(sekarang.getTime())) aksi.push("ukur_mandiri");
  return aksi;
}

module.exports = {
  FREKUENSI_BULAN, JEDA_HARI_MINIMAL,
  bulanWib, geserBulan, rentangBulan, bulanTarget, sudahTercakup, bulanPerluJadwal, rentangCari, slotPertama,
  aksiJadwalWajib,
};
