/// <reference path="../pb_data/types.d.ts" />
// Migrasi recommendation-service: mengisi jadwal (schedule) 11 fasilitas asli.
// Nilai yang sama juga ada di recommendation-service/data/facilities.json.
// UPT Puskesmas Ibrahim Adjie tidak diubah (jadwalnya sudah terisi dan tidak ada data baru).
//
// Pola sama dengan 1796600500_koordinat_fasilitas.js: semua record dicari dulu berdasarkan nama
// persis, dan kalau ada yang tidak ditemukan migrasi dibatalkan seluruhnya. Untuk RSUD Bandung
// Kiwari, nama lama ("RSKIA Kota Bandung") maupun nama baru diterima.
//
// down mengembalikan jadwal ke nilai sebelum migrasi ini: kosong untuk sebagian besar fasilitas,
// dan nilai lama untuk Santo Borromeus ("IGD 24 jam") serta RSIA Limijati ("24 jam"), yang
// sebelumnya sudah terisi.

const RSUD_KIWARI = ["RSUD Bandung Kiwari (dulu RSKIA Kota Bandung)", "RSKIA Kota Bandung"];

// [nama, jadwal baru, jadwal sebelum migrasi ini]
const JADWAL = [
  ["UPTD Puskesmas Dago", "Senin-Kamis 07.30-11.00, Jumat-Sabtu 07.30-10.00", ""],
  ["UPTD Puskesmas Sekeloa", "Senin-Kamis 07.30-12.00, Jumat-Sabtu 07.30-11.00", ""],
  ["UPTD Puskesmas Cikutra Lama", "Senin-Kamis 08.00-12.00, Jumat-Sabtu 08.00-11.30", ""],
  ["UPTD Puskesmas Tamansari", "Senin-Sabtu 07.30-11.00", ""],
  ["Puskesmas Ciumbuleuit", "Senin-Sabtu 07.30-14.30", ""],
  ["Rumah Sakit Gigi dan Mulut Universitas Padjadjaran (RSGM Unpad)", "Buka 24 jam", ""],
  ["Rumah Sakit Santo Borromeus", "IGD 24 jam, poliklinik sesuai jadwal dokter", "IGD 24 jam"],
  ["RSUP Dr. Hasan Sadikin", "IGD 24 jam, poliklinik sesuai jadwal dokter", ""],
  ["RSIA Limijati", "IGD 24 jam, poliklinik sesuai jadwal dokter", "24 jam"],
  ["Klinik Tumbuh Kembang Anak Mayapada Hospital Bandung", "Sesuai jadwal dokter (rumah sakit buka 24 jam)", ""],
  [RSUD_KIWARI[0], "IGD 24 jam, poliklinik sesuai jadwal dokter", ""],
];

// Cari satu record fasilitas dengan salah satu nama di daftar; lempar error kalau tidak ada.
function cariFasilitas(app, daftarNama) {
  for (const n of daftarNama) {
    const recs = app.findRecordsByFilter("facilities", "name = {:n}", "", 2, 0, { n: n });
    if (recs.length > 1) {
      throw new Error(`[jadwal_fasilitas] Ada lebih dari satu fasilitas bernama "${n}".`);
    }
    if (recs.length === 1) return recs[0];
  }
  throw new Error(`[jadwal_fasilitas] Fasilitas "${daftarNama.join('" / "')}" tidak ditemukan. ` +
    "Migrasi dibatalkan, tidak ada data yang diubah.");
}

function namaDicari(nama) {
  return nama === RSUD_KIWARI[0] ? RSUD_KIWARI : [nama];
}

// kolom: 1 = jadwal baru (up), 2 = jadwal sebelumnya (down)
function terapkan(app, kolom) {
  // Cari semua dulu, baru ubah, supaya error muncul sebelum ada yang disimpan
  const target = JADWAL.map((baris) => [cariFasilitas(app, namaDicari(baris[0])), baris[kolom]]);
  for (const [r, jadwal] of target) {
    r.set("schedule", jadwal);
    app.save(r);
  }
}

migrate((app) => {
  terapkan(app, 1);
}, (app) => {
  terapkan(app, 2);
});
