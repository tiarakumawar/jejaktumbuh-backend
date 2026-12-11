/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: posisi ukur dan koreksi 0,7 cm (Permenkes RI No. 2 Tahun 2020,
// Lampiran BAB II, Berita Negara RI 2020 No. 7 hal. 12; rincian di pb_hooks/growth.js).
//
// measurements, field baru:
//   posisi_ukur           berbaring atau berdiri (opsional; kosong = posisi baku untuk usianya)
//   koreksi_posisi_cm     0,7 / -0,7 / 0, diisi hook
//   tinggi_terkoreksi_cm  height_cm + koreksi, dipakai untuk z-score TB/U dan IMT, diisi hook
// height_cm tetap menyimpan nilai asli hasil ukur.
//
// Data lama: posisi kosong, koreksi 0, tinggi_terkoreksi_cm = height_cm (z-score tidak berubah).
// down: ketiga field dihapus.

migrate((app) => {
  const ukur = app.findCollectionByNameOrId("measurements");
  ukur.fields.add(new SelectField({ name: "posisi_ukur", maxSelect: 1, values: ["berbaring", "berdiri"] }));
  ukur.fields.add(new NumberField({ name: "koreksi_posisi_cm" }));
  ukur.fields.add(new NumberField({ name: "tinggi_terkoreksi_cm" }));
  app.save(ukur);
  app.db().newQuery("UPDATE measurements SET koreksi_posisi_cm = 0, tinggi_terkoreksi_cm = height_cm").execute();
}, (app) => {
  const ukur = app.findCollectionByNameOrId("measurements");
  ukur.fields.removeByName("posisi_ukur");
  ukur.fields.removeByName("koreksi_posisi_cm");
  ukur.fields.removeByName("tinggi_terkoreksi_cm");
  app.save(ukur);
});
