// Slot jam layanan (layanan fasilitas dan jadwal praktik dokter).
// File ini murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan
// node --test (growth-service/tests/slot.test.js). Hook di akses.js membaca jam layanan dan
// jumlah pemesanan dari database lalu memanggil fungsi di sini.
//
// Semua jam layanan ditulis dalam WIB (UTC+7, tanpa musim panas). Waktu slot disimpan dan
// dikembalikan dalam UTC dengan format PocketBase "YYYY-MM-DD HH:MM:SS.000Z".

const WIB_MS = 7 * 3600000;
const HARI_MS = 86400000;
const MAKS_HARI_RENTANG = 31;   // rentang tanggal terpanjang untuk daftar slot
const BAWAAN_HARI_RENTANG = 14; // rentang bawaan kalau "to" tidak diisi
const NAMA_HARI = ["", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const POLA_JAM = /^([01]\d|2[0-3]):[0-5]\d$/;
const POLA_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

const menitDari = (jam) => Number(jam.slice(0, 2)) * 60 + Number(jam.slice(3, 5));

// Tanggal WIB (YYYY-MM-DD) dari sebuah Date.
function tanggalWib(d) {
  return new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);
}

// Hari dalam seminggu (1 = Senin ... 7 = Minggu) untuk tanggal WIB YYYY-MM-DD.
function hariDari(tanggal) {
  const h = new Date(`${tanggal}T00:00:00Z`).getUTCDay();
  return h === 0 ? 7 : h;
}

function geserTanggal(tanggal, hari) {
  return new Date(new Date(`${tanggal}T00:00:00Z`).getTime() + hari * HARI_MS).toISOString().slice(0, 10);
}

// Waktu UTC (ms) untuk tanggal WIB dan menit sejak tengah malam WIB.
function msDari(tanggal, menit) {
  return new Date(`${tanggal}T00:00:00Z`).getTime() - WIB_MS + menit * 60000;
}

// Format waktu PocketBase dari ms.
function formatPb(ms) {
  return new Date(ms).toISOString().replace("T", " ");
}

// Baca teks waktu (format PocketBase atau ISO) menjadi ms; NaN kalau tidak valid.
function bacaWaktu(s) {
  return new Date(String(s || "").trim().replace(" ", "T")).getTime();
}

function tanggalValid(s) {
  if (!POLA_TANGGAL.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Validasi satu baris jam layanan { hari, jam_mulai, jam_selesai, durasi_slot_menit, kuota }.
// Mengembalikan pesan error atau null.
function cekJamLayanan(j) {
  if (!Number.isInteger(j.hari) || j.hari < 1 || j.hari > 7) return "Hari harus angka 1 (Senin) sampai 7 (Minggu).";
  if (!POLA_JAM.test(j.jam_mulai || "") || !POLA_JAM.test(j.jam_selesai || "")) {
    return "Jam mulai dan jam selesai wajib diisi dengan format HH:MM (WIB), misalnya 07:30.";
  }
  const mulai = menitDari(j.jam_mulai);
  const selesai = menitDari(j.jam_selesai);
  if (selesai <= mulai) return "Jam selesai harus setelah jam mulai.";
  if (!Number.isInteger(j.durasi_slot_menit) || j.durasi_slot_menit < 5 || j.durasi_slot_menit > 480) {
    return "Durasi slot harus bilangan bulat 5 sampai 480 menit.";
  }
  if (j.durasi_slot_menit > selesai - mulai) return "Durasi slot lebih panjang dari jam layanan.";
  if (!Number.isInteger(j.kuota) || j.kuota < 1 || j.kuota > 500) return "Kuota per slot harus bilangan bulat 1 sampai 500.";
  return null;
}

// Jam layanan baru tidak boleh tumpang tindih dengan jam lain milik layanan/dokter yang sama
// di hari yang sama (supaya satu waktu tidak punya dua slot).
function cekTumpangTindih(baru, daftar) {
  const a1 = menitDari(baru.jam_mulai);
  const a2 = menitDari(baru.jam_selesai);
  for (const j of daftar) {
    if (j.id && j.id === baru.id) continue;
    if (j.hari !== baru.hari) continue;
    if (a1 < menitDari(j.jam_selesai) && menitDari(j.jam_mulai) < a2) {
      return `Jam layanan bertabrakan dengan ${NAMA_HARI[j.hari]} ${j.jam_mulai}-${j.jam_selesai} yang sudah ada.`;
    }
  }
  return null;
}

// Rentang tanggal (WIB) untuk daftar slot. from bawaan hari ini; to bawaan from + 13 hari.
// Mengembalikan { from, to } atau { error }.
function rentangSlot(from, to, sekarang) {
  const awal = from || tanggalWib(sekarang);
  if (!tanggalValid(awal)) return { error: "Parameter from harus berformat YYYY-MM-DD." };
  const akhir = to || geserTanggal(awal, BAWAAN_HARI_RENTANG - 1);
  if (!tanggalValid(akhir)) return { error: "Parameter to harus berformat YYYY-MM-DD." };
  if (akhir < awal) return { error: "Parameter to tidak boleh sebelum from." };
  const panjang = Math.round((new Date(`${akhir}T00:00:00Z`) - new Date(`${awal}T00:00:00Z`)) / HARI_MS) + 1;
  if (panjang > MAKS_HARI_RENTANG) return { error: `Rentang tanggal paling panjang ${MAKS_HARI_RENTANG} hari.` };
  return { from: awal, to: akhir };
}

// Batas UTC (ms) rentang tanggal WIB: [awal, akhir) untuk query pemesanan.
function batasRentang(rentang) {
  return { awal: msDari(rentang.from, 0), akhir: msDari(geserTanggal(rentang.to, 1), 0) };
}

// Semua slot dalam rentang, termasuk yang penuh dan yang sudah lewat (dipakai untuk validasi).
// terisi: objek { ms: jumlah pemesanan aktif }.
function semuaSlot(jamList, rentang, terisi) {
  const hasil = [];
  for (let t = rentang.from; t <= rentang.to; t = geserTanggal(t, 1)) {
    const hari = hariDari(t);
    for (const j of jamList) {
      if (j.hari !== hari) continue;
      const selesai = menitDari(j.jam_selesai);
      for (let m = menitDari(j.jam_mulai); m + j.durasi_slot_menit <= selesai; m += j.durasi_slot_menit) {
        const ms = msDari(t, m);
        const isi = (terisi && terisi[ms]) || 0;
        hasil.push({
          ms,
          mulai: formatPb(ms),
          selesai: formatPb(ms + j.durasi_slot_menit * 60000),
          tanggal: t,
          hari: NAMA_HARI[hari],
          jam: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
          kuota: j.kuota,
          terisi: isi,
          sisa_kuota: Math.max(0, j.kuota - isi),
        });
      }
    }
  }
  return hasil.sort((a, b) => a.ms - b.ms);
}

// Slot yang masih tersedia: belum lewat (dan tidak lebih awal dari minimalMs bila diisi) dan belum penuh.
function slotTersedia(jamList, rentang, terisi, sekarang, minimalMs) {
  const batas = Math.max(sekarang.getTime(), minimalMs || 0);
  return semuaSlot(jamList, rentang, terisi).filter((s) => s.ms > batas && s.sisa_kuota > 0);
}

// Cek waktu yang dipilih untuk jadwal/kunjungan: harus tepat di awal slot, belum lewat, dan belum penuh.
// terisi = jumlah pemesanan aktif lain pada waktu itu (tidak termasuk jadwal yang sedang dipindah).
// Mengembalikan { error } atau { slot }.
function cekPilihSlot(jamList, waktu, terisi, sekarang) {
  const ms = bacaWaktu(waktu);
  if (isNaN(ms)) return { error: "Waktu jadwal wajib diisi dengan format tanggal yang benar." };
  if (!jamList.length) return { error: "Belum ada jam layanan yang bisa dipilih." };
  const tanggal = tanggalWib(new Date(ms));
  const slot = semuaSlot(jamList, { from: tanggal, to: tanggal }, { [ms]: terisi }).find((s) => s.ms === ms);
  if (!slot) return { error: "Waktu yang dipilih tidak sesuai slot jam layanan. Pilih dari daftar slot tersedia." };
  if (ms <= sekarang.getTime()) return { error: "Slot yang dipilih sudah lewat." };
  if (slot.sisa_kuota <= 0) return { error: "Slot yang dipilih sudah penuh. Pilih slot lain." };
  return { slot };
}

// Validasi satu baris jam konsultasi dokter { hari, jam_mulai, jam_selesai } (tanpa slot dan kuota).
function cekJamKonsultasi(j) {
  if (!Number.isInteger(j.hari) || j.hari < 1 || j.hari > 7) return "Hari harus angka 1 (Senin) sampai 7 (Minggu).";
  if (!POLA_JAM.test(j.jam_mulai || "") || !POLA_JAM.test(j.jam_selesai || "")) {
    return "Jam mulai dan jam selesai wajib diisi dengan format HH:MM (WIB), misalnya 19:00.";
  }
  if (menitDari(j.jam_selesai) <= menitDari(j.jam_mulai)) return "Jam selesai harus setelah jam mulai.";
  return null;
}

// Ketersediaan dokter menurut jam konsultasinya. jamList: [{ hari, jam_mulai, jam_selesai }] dalam
// WIB; satu baris berlaku [jam_mulai, jam_selesai) di hari itu (tidak melewati tengah malam).
// Hari dihitung dari tanggal WIB, bukan UTC. Mengembalikan
//   { tersedia_sekarang: boolean, tersedia_berikutnya: "YYYY-MM-DD HH:MM:SS.000Z" (UTC) atau "" }.
// tersedia_berikutnya kosong kalau sedang tersedia atau tidak punya jadwal.
function ketersediaan(jamList, sekarang) {
  const kosong = { tersedia_sekarang: false, tersedia_berikutnya: "" };
  if (!jamList || !jamList.length) return kosong;
  const kini = sekarang.getTime();
  const hariIni = tanggalWib(sekarang);
  // 8 hari (hari ini sampai hari yang sama minggu depan) cukup untuk jadwal mingguan.
  for (let i = 0; i <= 7; i++) {
    const tanggal = geserTanggal(hariIni, i);
    const hari = hariDari(tanggal);
    const urut = jamList.filter((j) => j.hari === hari).sort((a, b) => menitDari(a.jam_mulai) - menitDari(b.jam_mulai));
    for (const j of urut) {
      const mulai = msDari(tanggal, menitDari(j.jam_mulai));
      const selesai = msDari(tanggal, menitDari(j.jam_selesai));
      if (mulai <= kini && kini < selesai) return { tersedia_sekarang: true, tersedia_berikutnya: "" };
      if (mulai > kini) return { tersedia_sekarang: false, tersedia_berikutnya: formatPb(mulai) };
    }
  }
  return kosong;
}

module.exports = {
  WIB_MS, MAKS_HARI_RENTANG, NAMA_HARI,
  tanggalWib, hariDari, geserTanggal, msDari, formatPb, bacaWaktu, menitDari,
  cekJamLayanan, cekTumpangTindih, rentangSlot, batasRentang, semuaSlot, slotTersedia, cekPilihSlot,
  cekJamKonsultasi, ketersediaan,
};
