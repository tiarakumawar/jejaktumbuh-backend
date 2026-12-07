/// <reference path="../pb_data/types.d.ts" />
// Migrasi recommendation-service: menghapus 6 fasilitas contoh (fiktif) dari migrasi awal,
// lalu memasukkan data fasilitas asli dari recommendation-service/data/facilities.json.
// File itu dipasang ke container di /pb_seed (lihat docker-compose.yml).
// Fasilitas yang namanya sudah ada tidak dimasukkan ulang.
// Kalau file tidak ditemukan, migrasi dibatalkan (data contoh tidak terhapus) dan
// PocketBase menampilkan pesan error di log.

const CONTOH = [
  "Posyandu Melati RW 03 (contoh)",
  "Posyandu Anggrek RW 07 (contoh)",
  "Puskesmas Contoh Coblong",
  "Klinik Tumbuh Kembang Ceria (contoh)",
  "Praktik Dokter Gigi Anak Senyum (contoh)",
  "RSUD Contoh Kota",
];

const FIELDS = ["name", "type", "address", "city", "latitude", "longitude", "services", "schedule", "phone"];

function bacaFasilitas() {
  const lokasi = ["/pb_seed/facilities.json"];
  if (typeof __hooks !== "undefined") lokasi.push(`${__hooks}/../data/facilities.json`);
  for (const p of lokasi) {
    try {
      return JSON.parse(toString($os.readFile(p)));
    } catch (_) {}
  }
  throw new Error("[fasilitas_asli] data/facilities.json tidak ditemukan di /pb_seed. " +
    "Pastikan volume ./recommendation-service/data:/pb_seed:ro ada di docker-compose.yml.");
}

migrate((app) => {
  const data = bacaFasilitas();
  const col = app.findCollectionByNameOrId("facilities");

  for (const name of CONTOH) {
    const recs = app.findRecordsByFilter("facilities", "name = {:n}", "", 0, 0, { n: name });
    for (const r of recs) app.delete(r);
  }

  for (const d of data) {
    if (!d.name) continue;
    const ada = app.findRecordsByFilter("facilities", "name = {:n}", "", 1, 0, { n: d.name });
    if (ada.length > 0) continue;
    const r = new Record(col);
    for (const k of FIELDS) {
      if (d[k] !== null && d[k] !== undefined) r.set(k, d[k]);
    }
    app.save(r);
  }
}, (app) => {
  // Sengaja tidak mengembalikan data contoh yang fiktif.
});
