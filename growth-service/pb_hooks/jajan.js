// Riwayat jajan dari CekJajan (Kelompok MandaBita): validasi catatan dan ringkasan per anak.
// Murni JavaScript tanpa variabel global PocketBase, supaya bisa dites dengan node --test
// (growth-service/tests/jajan.test.js). Batas anjuran ada di batas_anjuran.js beserta sumbernya.

const B = typeof __hooks !== "undefined" ? require(`${__hooks}/batas_anjuran.js`) : require("./batas_anjuran.js");

const SUMBER_DATA = "CekJajan (MandaBita)";
const SATUAN_TAKARAN = ["g", "ml"];
const MAKS_HARI_RINGKASAN = 366;
const LABEL_PERKIRAAN =
  "Perkiraan dari jajanan yang dicatat saja, bukan seluruh asupan anak. " +
  "Untuk penilaian gizi lengkap, konsultasikan dengan tenaga kesehatan.";

const ZAT = [
  { kunci: "gula", field: "gula_g", satuan: "g", nama: "gula" },
  { kunci: "natrium", field: "natrium_mg", satuan: "mg", nama: "garam (natrium)" },
  { kunci: "lemak", field: "lemak_g", satuan: "g", nama: "lemak" },
];

const bulat = (x) => Math.round(x * 10) / 10;
const RE_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

// Tanggal hari ini di WIB (UTC+7) dalam format YYYY-MM-DD.
function tanggalWib(sekarang) {
  return new Date(sekarang.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

function tanggalValid(s) {
  if (!RE_TANGGAL.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function geserHari(s, n) {
  return new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
}

function selisihHari(dari, sampai) {
  return Math.round((new Date(`${sampai}T00:00:00Z`) - new Date(`${dari}T00:00:00Z`)) / 86400000);
}

// Validasi satu catatan jajan. Angka gizi per takaran saji (sama dengan yang dikirim ke CekJajan).
// tanggal: YYYY-MM-DD tanggal makan; hariIni: YYYY-MM-DD (WIB). Mengembalikan pesan error atau null.
function cekCatatanJajan(d, hariIni) {
  if (!String(d.name || "").trim()) return "Nama jajanan wajib diisi.";
  if (!d.tanggal || !tanggalValid(d.tanggal)) return "Tanggal makan (eaten_at) wajib diisi dengan format tanggal yang benar.";
  if (d.tanggal > hariIni) return "Tanggal makan tidak boleh di masa depan.";
  if (!SATUAN_TAKARAN.includes(d.serving_unit)) return `Satuan takaran saji harus salah satu dari: ${SATUAN_TAKARAN.join(", ")}.`;
  if (!(Number.isFinite(d.serving_size) && d.serving_size > 0)) return "Takaran saji harus lebih dari 0.";
  if (!(Number.isFinite(d.portions) && d.portions > 0)) return "Jumlah porsi yang dimakan harus lebih dari 0.";
  for (const z of ZAT) {
    const v = d[z.field];
    if (!(Number.isFinite(v) && v >= 0)) return `Nilai ${z.field} tidak boleh negatif.`;
  }
  return null;
}

// Rentang tanggal ringkasan. Bawaan: 7 hari terakhir sampai hari ini (WIB).
// Mengembalikan { from, to, jumlah_hari } atau { error }.
function rentangTanggal(from, to, sekarang) {
  const akhir = to || (from && tanggalValid(from) ? geserHari(from, 6) : tanggalWib(sekarang));
  const awal = from || geserHari(akhir, -6);
  if (!tanggalValid(awal) || !tanggalValid(akhir)) return { error: "Format tanggal from dan to harus YYYY-MM-DD." };
  if (awal > akhir) return { error: "Tanggal from tidak boleh setelah tanggal to." };
  const jumlahHari = selisihHari(awal, akhir) + 1;
  if (jumlahHari > MAKS_HARI_RINGKASAN) return { error: `Rentang tanggal maksimal ${MAKS_HARI_RINGKASAN} hari.` };
  return { from: awal, to: akhir, jumlah_hari: jumlahHari };
}

// Batas anjuran harian untuk usia (bulan) dan jenis kelamin ("L"/"P"). Nilai null kalau tidak
// ada sumber yang jelas.
function batasHarian(usiaBulan, sex) {
  const baris = B.AKG_2019.find(
    (r) => usiaBulan >= r.usia_min && usiaBulan < r.usia_maks && (r.sex === null || r.sex === sex)
  );
  const kosong = { nilai: null, jenis: null, sumber: null };
  if (!baris) {
    return { kelompok_usia: null, gula: { ...kosong }, natrium: { ...kosong }, lemak: { ...kosong } };
  }
  const gulaAda = usiaBulan >= B.USIA_MIN_BATAS_GULA;
  return {
    kelompok_usia: baris.kelompok,
    gula: gulaAda
      ? {
          nilai: bulat((baris.energi_kkal * B.WHO_GULA_PERSEN_ENERGI) / 100 / B.KKAL_PER_GRAM_GULA),
          jenis: "batas_atas",
          sumber: B.SUMBER.WHO2015,
          catatan: `Kurang dari ${B.WHO_GULA_PERSEN_ENERGI}% energi (${baris.energi_kkal} kkal menurut AKG 2019). ` +
            "Label gizi mencantumkan gula total, sedangkan pedoman WHO tentang gula bebas, jadi ini perkiraan kasar.",
        }
      : { ...kosong, catatan: "Batas gula untuk usia di bawah 2 tahun tidak dihitung karena tidak ada angka resmi yang dipakai." },
    natrium: {
      nilai: baris.natrium_mg, jenis: "angka_kecukupan", sumber: B.SUMBER.AKG2019,
      catatan: "AKG adalah angka kecukupan harian, bukan batas maksimum.",
    },
    lemak: {
      nilai: baris.lemak_g, jenis: "angka_kecukupan", sumber: B.SUMBER.AKG2019,
      catatan: "AKG adalah angka kecukupan harian, bukan batas maksimum.",
    },
  };
}

// Rekomendasi berbasis aturan dari persentase rata-rata harian terhadap batas:
//   >= 100%  sudah setara atau melewati;  >= 50%  lebih dari separuh;  < 50%  masih di bawah separuh.
// Ambang 50% dan 100% adalah aturan aplikasi untuk memilih kalimat, bukan angka kesehatan.
function buatRekomendasi(zat, jumlahCatatan) {
  if (!jumlahCatatan) return ["Belum ada jajanan yang dicatat pada rentang tanggal ini."];
  const hasil = [];
  for (const z of ZAT) {
    const r = zat[z.kunci];
    const top = r.penyumbang_terbesar ? ` Penyumbang terbesar: ${r.penyumbang_terbesar.name}.` : "";
    const acuan = z.kunci === "gula" ? "batas gula harian WHO" : "AKG harian";
    if (r.persen_batas === null) {
      if (z.kunci === "gula") hasil.push("Batas gula untuk usia anak ini tidak tersedia, jadi gula dari jajanan tidak dibandingkan. Tetap batasi jajanan manis.");
      continue;
    }
    if (r.persen_batas >= 100) {
      hasil.push(`Rata-rata ${z.nama} dari jajanan saja sudah setara atau melebihi ${acuan} (${r.persen_batas}%). Kurangi jajanan ini.${top}`);
    } else if (r.persen_batas >= 50) {
      hasil.push(`Rata-rata ${z.nama} dari jajanan saja sudah lebih dari separuh ${acuan} (${r.persen_batas}%), padahal anak juga makan makanan lain. Pertimbangkan mengurangi jajanan.${top}`);
    } else if (r.total > 0) {
      hasil.push(`Rata-rata ${z.nama} dari jajanan masih di bawah separuh ${acuan} (${r.persen_batas}%).`);
    }
  }
  return hasil;
}

// Ringkasan riwayat jajan satu anak. catatan: [{ name, portions, gula_g, natrium_mg, lemak_g }]
// yang sudah difilter ke rentang tanggal. Semua angka gizi dikali jumlah porsi.
function ringkasJajan(catatan, rentang, anak) {
  const batas = batasHarian(anak.usia_bulan, anak.sex);
  const zat = {};
  for (const z of ZAT) {
    let total = 0;
    const perNama = new Map();
    for (const c of catatan) {
      const v = (Number(c[z.field]) || 0) * (Number(c.portions) || 0);
      total += v;
      const kunci = String(c.name).trim().toLowerCase();
      const lama = perNama.get(kunci) || { name: String(c.name).trim(), jumlah: 0 };
      lama.jumlah += v;
      perNama.set(kunci, lama);
    }
    let top = null;
    for (const p of perNama.values()) if (p.jumlah > 0 && (!top || p.jumlah > top.jumlah)) top = p;
    const rata = total / rentang.jumlah_hari;
    const b = batas[z.kunci];
    zat[z.kunci] = {
      satuan: z.satuan,
      total: bulat(total),
      rata_rata_harian: bulat(rata),
      penyumbang_terbesar: top
        ? { name: top.name, jumlah: bulat(top.jumlah), persen_dari_total: bulat((top.jumlah / total) * 100) }
        : null,
      batas_harian: b,
      persen_batas: b.nilai ? bulat((rata / b.nilai) * 100) : null,
    };
  }
  return {
    rentang,
    usia_bulan: anak.usia_bulan,
    kelompok_usia: batas.kelompok_usia,
    jumlah_jajanan: catatan.length,
    jumlah_porsi: bulat(catatan.reduce((s, c) => s + (Number(c.portions) || 0), 0)),
    zat,
    rekomendasi: buatRekomendasi(zat, catatan.length),
    label: LABEL_PERKIRAAN,
    sumber_data: SUMBER_DATA,
  };
}

module.exports = {
  SUMBER_DATA, SATUAN_TAKARAN, LABEL_PERKIRAAN, MAKS_HARI_RINGKASAN,
  tanggalWib, tanggalValid, cekCatatanJajan, rentangTanggal, batasHarian, ringkasJajan, buatRekomendasi,
};
