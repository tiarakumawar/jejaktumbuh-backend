/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: memperluas rentang usia menjadi 0-228 bulan (0-18 tahun).
// - Batas berat badan dinaikkan menjadi 1-150 kg dan tinggi badan 40-200 cm.
// - Field baru di measurements (diisi otomatis oleh hook pb_hooks/handler.js):
//     kelompok_usia "balita" (0-60 bulan) atau "anak_remaja" (61-228 bulan),
//     imt (semua usia), z_imt_u dan status_imt_u (khusus anak_remaja).
// - Field lama tetap ada. Pengukuran lama yang usianya 0-60 bulan diberi kelompok_usia "balita"
//   dan nilai IMT-nya dihitung dari berat dan tinggi yang sudah tersimpan.

function gantiBatas(c, name, min, max) {
  const lama = c.fields.getByName(name);
  c.fields.add(new NumberField({ id: lama.id, name: name, required: true, min: min, max: max }));
}

migrate((app) => {
  const c = app.findCollectionByNameOrId("measurements");

  // Field diganti utuh dengan id yang sama (data lama tetap), hanya batasnya yang berubah
  gantiBatas(c, "weight_kg", 1, 150);
  gantiBatas(c, "height_cm", 40, 200);

  c.fields.add(new SelectField({
    name: "kelompok_usia",
    maxSelect: 1,
    values: ["balita", "anak_remaja"],
  }));
  c.fields.add(new NumberField({ name: "imt" }));
  c.fields.add(new NumberField({ name: "z_imt_u" }));
  c.fields.add(new TextField({ name: "status_imt_u", max: 100 }));
  app.save(c);

  const lama = app.findRecordsByFilter("measurements", "kelompok_usia = '' && age_months <= 60", "", 0, 0);
  for (const r of lama) {
    const m = r.getFloat("height_cm") / 100;
    r.set("kelompok_usia", "balita");
    r.set("imt", Math.round((r.getFloat("weight_kg") / (m * m)) * 100) / 100);
    app.save(r);
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("measurements");
  for (const name of ["kelompok_usia", "imt", "z_imt_u", "status_imt_u"]) {
    c.fields.removeByName(name);
  }
  gantiBatas(c, "weight_kg", 1, 50);
  gantiBatas(c, "height_cm", 40, 150);
  app.save(c);
});
