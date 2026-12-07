/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: tinggi badan tidak lagi dibatasi 40-200 cm (keputusan tim).
// Field height_cm diganti utuh dengan id yang sama, jadi data lama tetap ada.
// Field tetap wajib diisi; hook pb_hooks/handler.js memastikan nilainya lebih dari 0.

migrate((app) => {
  const c = app.findCollectionByNameOrId("measurements");
  const lama = c.fields.getByName("height_cm");
  c.fields.add(new NumberField({ id: lama.id, name: "height_cm", required: true }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("measurements");
  const lama = c.fields.getByName("height_cm");
  c.fields.add(new NumberField({ id: lama.id, name: "height_cm", required: true, min: 40, max: 200 }));
  app.save(c);
});
