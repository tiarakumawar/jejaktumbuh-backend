/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: membuat koleksi children dan measurements
// secara otomatis saat container pertama kali dijalankan (tidak perlu import manual).

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  const children = new Collection({
    type: "base",
    name: "children",
    // Hanya orang tua pemilik yang bisa melihat dan mengubah profil anaknya
    listRule: "parent = @request.auth.id",
    viewRule: "parent = @request.auth.id",
    createRule: "@request.auth.id != '' && @request.auth.collectionName = 'users'",
    updateRule: "parent = @request.auth.id && (@request.body.parent:isset = false || @request.body.parent = @request.auth.id)",
    deleteRule: "parent = @request.auth.id",
    fields: [
      { name: "parent", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "name", type: "text", required: true, min: 1, max: 100 },
      { name: "birth_date", type: "date", required: true },
      { name: "sex", type: "select", required: true, maxSelect: 1, values: ["L", "P"] },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(children);

  const measurements = new Collection({
    type: "base",
    name: "measurements",
    listRule: "child.parent = @request.auth.id",
    viewRule: "child.parent = @request.auth.id",
    createRule: "@request.auth.id != '' && child.parent = @request.auth.id",
    updateRule: "child.parent = @request.auth.id",
    deleteRule: "child.parent = @request.auth.id",
    fields: [
      { name: "child", type: "relation", required: true, collectionId: children.id, maxSelect: 1, cascadeDelete: true },
      { name: "measured_at", type: "date", required: false },
      { name: "weight_kg", type: "number", required: true, min: 1, max: 50 },
      { name: "height_cm", type: "number", required: true, min: 40, max: 150 },
      // Diisi otomatis oleh hook (pb_hooks/handler.js)
      { name: "age_months", type: "number", onlyInt: true },
      { name: "z_bb_u", type: "number" },
      { name: "z_tb_u", type: "number" },
      { name: "status_bb_u", type: "text", max: 100 },
      { name: "status_tb_u", type: "text", max: 100 },
      { name: "perlu_periksa", type: "bool" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(measurements);
}, (app) => {
  for (const name of ["measurements", "children"]) {
    try {
      app.delete(app.findCollectionByNameOrId(name));
    } catch (_) {}
  }
});
