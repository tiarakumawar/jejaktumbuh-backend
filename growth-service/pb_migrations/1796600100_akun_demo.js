/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: menyiapkan akun demo untuk pengujian dan presentasi.
//   Email: demo@jejaktumbuh.id   Kata sandi: demo12345
// Isi: 2 anak (satu balita, satu usia sekolah 8 tahun) beserta beberapa pengukuran.
// Nama anak dan angka pengukuran adalah data contoh, bukan data anak sungguhan.
// Aman dijalankan berulang: akun yang sudah ada dipakai apa adanya (kata sandinya tidak diubah),
// dan anak yang sudah ada (dicek dari nama) tidak dibuat ulang beserta pengukurannya.

const DEMO_EMAIL = "demo@jejaktumbuh.id";
const DEMO_PASSWORD = "demo12345";

const DEMO_ANAK = [
  {
    name: "Raka", sex: "L", birth_date: "2024-11-01 00:00:00.000Z",
    ukur: [
      ["2026-05-01 00:00:00.000Z", 8.6, 76.0],
      ["2026-08-01 00:00:00.000Z", 9.0, 78.5],
      ["2026-11-01 00:00:00.000Z", 9.2, 80.5],
    ],
  },
  {
    name: "Salsa", sex: "P", birth_date: "2018-08-15 00:00:00.000Z",
    ukur: [
      ["2026-06-15 00:00:00.000Z", 22.5, 124.0],
      ["2026-09-15 00:00:00.000Z", 23.1, 125.2],
      ["2026-12-01 00:00:00.000Z", 23.6, 126.0],
    ],
  },
];

// growth.js dipakai untuk mengisi hasil perhitungan, karena hook request tidak
// berjalan untuk data yang disimpan dari migrasi. Kalau file tidak ditemukan,
// pengukuran tetap dibuat dan hasilnya terisi saat data itu diubah lewat API.
function muatGrowth() {
  const lokasi = [];
  if (typeof __hooks !== "undefined") lokasi.push(__hooks);
  lokasi.push("/pb_hooks");
  for (const dir of lokasi) {
    try {
      return require(`${dir}/growth.js`);
    } catch (_) {}
  }
  console.warn("[akun_demo] growth.js tidak ditemukan; status gizi pengukuran demo belum dihitung.");
  return null;
}

migrate((app) => {
  const growth = muatGrowth();
  const toDate = (s) => new Date(String(s).replace(" ", "T"));

  let user;
  try {
    user = app.findAuthRecordByEmail("users", DEMO_EMAIL);
  } catch (_) {
    user = new Record(app.findCollectionByNameOrId("users"));
    user.setEmail(DEMO_EMAIL);
    user.setPassword(DEMO_PASSWORD);
    user.set("name", "Demo Orang Tua");
    app.save(user);
  }

  const childrenCol = app.findCollectionByNameOrId("children");
  const measurementsCol = app.findCollectionByNameOrId("measurements");

  for (const a of DEMO_ANAK) {
    const ada = app.findRecordsByFilter("children", "parent = {:p} && name = {:n}", "", 1, 0, { p: user.id, n: a.name });
    if (ada.length > 0) continue;

    const child = new Record(childrenCol);
    child.set("parent", user.id);
    child.set("name", a.name);
    child.set("sex", a.sex);
    child.set("birth_date", a.birth_date);
    app.save(child);

    for (const [tgl, berat, tinggi] of a.ukur) {
      const m = new Record(measurementsCol);
      m.set("child", child.id);
      m.set("measured_at", tgl);
      m.set("weight_kg", berat);
      m.set("height_cm", tinggi);
      if (growth) {
        const h = growth.assess(a.sex, toDate(a.birth_date), toDate(tgl), berat, tinggi);
        for (const f of ["age_months", "kelompok_usia", "z_bb_u", "status_bb_u", "z_tb_u",
          "status_tb_u", "imt", "z_imt_u", "status_imt_u", "perlu_periksa"]) {
          m.set(f, h[f]);
        }
      }
      app.save(m);
    }
  }
}, (app) => {
  // Sengaja tidak menghapus apa pun: akun demo mungkin sudah dipakai dan berisi data tambahan.
});
