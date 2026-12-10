/// <reference path="../pb_data/types.d.ts" />
// Migrasi recommendation-service: memberi ID tetap pada 12 fasilitas asli.
//
// Sebelumnya ID fasilitas dibuat acak oleh PocketBase, sehingga berbeda antara staging dan
// production. growth-service menyimpan ID fasilitas sebagai teks (akun petugas, anak, jadwal
// pemeriksaan, layanan fasilitas), jadi ID harus sama di semua lingkungan. Contoh: akun demo
// petugas UPTD Puskesmas Dago selalu memakai fspkmdago000001.
//
// Caranya: setiap fasilitas dibuat ulang dengan ID tetap dan isi yang sama, lalu record lama
// dihapus. Saat migrasi ini dibuat belum ada data lain yang menyimpan ID fasilitas.
// Fasilitas dicari berdasarkan nama persis; kalau ada yang tidak ditemukan, migrasi dibatalkan
// seluruhnya. Fasilitas yang ID-nya sudah benar dilewati, jadi aman dijalankan ulang.
//
// down membuat ulang fasilitas yang sama dengan ID acak baru (ID acak lama tidak bisa
// dikembalikan karena tidak disimpan).

const FIELDS = ["name", "type", "address", "city", "latitude", "longitude", "services", "schedule", "phone"];

// [ID tetap (15 huruf kecil/angka, format ID PocketBase), nama yang diterima]
const ID_TETAP = [
  ["fspkmdago000001", ["UPTD Puskesmas Dago"]],
  ["fspkmsekeloa001", ["UPTD Puskesmas Sekeloa"]],
  ["fspkmcikutra001", ["UPTD Puskesmas Cikutra Lama"]],
  ["fspkmtamansari1", ["UPTD Puskesmas Tamansari"]],
  ["fspkmciumbuleu1", ["Puskesmas Ciumbuleuit"]],
  ["fspkmibrahim001", ["UPT Puskesmas Ibrahim Adjie"]],
  ["fsrsgmunpad0001", ["Rumah Sakit Gigi dan Mulut Universitas Padjadjaran (RSGM Unpad)"]],
  ["fsrsborromeus01", ["Rumah Sakit Santo Borromeus"]],
  ["fsrshasansadik1", ["RSUP Dr. Hasan Sadikin"]],
  ["fsrsialimijati1", ["RSIA Limijati"]],
  ["fsktkmayapada01", ["Klinik Tumbuh Kembang Anak Mayapada Hospital Bandung"]],
  ["fsrsudkiwari001", ["RSUD Bandung Kiwari (dulu RSKIA Kota Bandung)", "RSKIA Kota Bandung"]],
];

function cariFasilitas(app, daftarNama) {
  for (const n of daftarNama) {
    const recs = app.findRecordsByFilter("facilities", "name = {:n}", "", 2, 0, { n: n });
    if (recs.length > 1) throw new Error(`[id_tetap_fasilitas] Ada lebih dari satu fasilitas bernama "${n}".`);
    if (recs.length === 1) return recs[0];
  }
  throw new Error(`[id_tetap_fasilitas] Fasilitas "${daftarNama.join('" / "')}" tidak ditemukan. Migrasi dibatalkan.`);
}

// Buat ulang record dengan ID baru (kosong = ID acak dari PocketBase) dan isi yang sama.
function buatUlang(app, col, lama, idBaru) {
  const baru = new Record(col);
  if (idBaru) baru.set("id", idBaru);
  for (const f of FIELDS) baru.set(f, lama.get(f));
  app.delete(lama);
  app.save(baru);
}

migrate((app) => {
  const col = app.findCollectionByNameOrId("facilities");
  // Cari semua dulu, supaya tidak ada perubahan sebagian kalau salah satu tidak ditemukan.
  const daftar = ID_TETAP.map(([id, nama]) => [id, cariFasilitas(app, nama)]);
  for (const [id, rec] of daftar) {
    if (rec.id === id) continue;
    buatUlang(app, col, rec, id);
  }
}, (app) => {
  const col = app.findCollectionByNameOrId("facilities");
  for (const [id] of ID_TETAP) {
    let rec;
    try {
      rec = app.findRecordById("facilities", id);
    } catch (_) {
      continue;
    }
    buatUlang(app, col, rec, "");
  }
});
