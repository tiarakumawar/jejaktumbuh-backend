/// <reference path="../pb_data/types.d.ts" />
// Migrasi recommendation-service: mengisi latitude dan longitude 12 fasilitas asli, dan mengganti
// nama "RSKIA Kota Bandung" menjadi "RSUD Bandung Kiwari (dulu RSKIA Kota Bandung)" beserta alamatnya.
// Nilai yang sama juga ada di recommendation-service/data/facilities.json.
//
// Record dicari berdasarkan nama persis. Kalau ada fasilitas yang tidak ditemukan, migrasi
// dibatalkan seluruhnya (PocketBase menjalankan migrasi dalam satu transaksi), supaya tidak ada
// data yang terisi sebagian tanpa ketahuan.
//
// Untuk RSKIA, nama lama maupun nama baru sama-sama diterima. Pada instalasi baru, migrasi
// 1796600300_fasilitas_asli.js sudah mengisi data dari facilities.json yang memakai nama baru,
// jadi di sana record dengan nama lama memang tidak ada.

const RSKIA_LAMA = {
  name: "RSKIA Kota Bandung",
  address: "Jl. KH Wahid Hasyim (Kopo) No.311",
};
const RSKIA_BARU = {
  name: "RSUD Bandung Kiwari (dulu RSKIA Kota Bandung)",
  address: "Jl. Raya Kopo No.311, Situsaeur, Kec. Bojongloa Kidul, Bandung",
};

// [nama, latitude, longitude]
const KOORDINAT = [
  ["UPTD Puskesmas Dago", -6.8760346, 107.6185684],
  ["UPTD Puskesmas Sekeloa", -6.8896266, 107.6168169],
  ["UPTD Puskesmas Cikutra Lama", -6.8913811, 107.6272665],
  ["UPTD Puskesmas Tamansari", -6.8970841, 107.6072383],
  ["Puskesmas Ciumbuleuit", -6.8780228, 107.6029988],
  ["UPT Puskesmas Ibrahim Adjie", -6.9190151, 107.6438801],
  ["Rumah Sakit Gigi dan Mulut Universitas Padjadjaran (RSGM Unpad)", -6.8905118, 107.6191411],
  ["Rumah Sakit Santo Borromeus", -6.8939955, 107.6136797],
  ["RSUP Dr. Hasan Sadikin", -6.8967113, 107.5986499],
  ["RSIA Limijati", -6.9061276, 107.613634],
  ["Klinik Tumbuh Kembang Anak Mayapada Hospital Bandung", -6.9486735, 107.6351416],
  [RSKIA_LAMA.name, -6.9434392, 107.5916348],
];

// Cari satu record fasilitas dengan salah satu nama di daftar; lempar error kalau tidak ada.
function cariFasilitas(app, daftarNama) {
  for (const n of daftarNama) {
    const recs = app.findRecordsByFilter("facilities", "name = {:n}", "", 2, 0, { n: n });
    if (recs.length > 1) {
      throw new Error(`[koordinat_fasilitas] Ada lebih dari satu fasilitas bernama "${n}".`);
    }
    if (recs.length === 1) return recs[0];
  }
  throw new Error(`[koordinat_fasilitas] Fasilitas "${daftarNama.join('" / "')}" tidak ditemukan. ` +
    "Migrasi dibatalkan, tidak ada data yang diubah.");
}

function namaDicari(nama) {
  return nama === RSKIA_LAMA.name ? [RSKIA_LAMA.name, RSKIA_BARU.name] : [nama];
}

migrate((app) => {
  // Cari semua dulu, baru ubah, supaya error muncul sebelum ada yang disimpan
  const target = KOORDINAT.map(([nama, lat, lng]) => [cariFasilitas(app, namaDicari(nama)), nama, lat, lng]);

  for (const [r, nama, lat, lng] of target) {
    r.set("latitude", lat);
    r.set("longitude", lng);
    if (nama === RSKIA_LAMA.name) {
      r.set("name", RSKIA_BARU.name);
      r.set("address", RSKIA_BARU.address);
    }
    app.save(r);
  }
}, (app) => {
  const target = KOORDINAT.map(([nama]) => [cariFasilitas(app, namaDicari(nama)), nama]);

  for (const [r, nama] of target) {
    r.set("latitude", 0);
    r.set("longitude", 0);
    if (nama === RSKIA_LAMA.name) {
      r.set("name", RSKIA_LAMA.name);
      r.set("address", RSKIA_LAMA.address);
    }
    app.save(r);
  }
});
