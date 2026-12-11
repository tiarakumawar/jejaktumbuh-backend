/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: penghubungan anak ke fasilitas kesehatan dengan persetujuan faskes.
//
// Collection baru facility_links:
//   child, parent      anak dan orang tua yang mengajukan
//   facility_id        ID fasilitas di recommendation-service (dicek hook), facility_name salinannya
//   status             menunggu -> diterima atau ditolak (petugas fasilitas itu, menolak wajib alasan);
//                      menunggu -> dibatalkan (orang tua, atau otomatis saat ada pengajuan baru);
//                      diterima -> dilepas (orang tua, atau otomatis saat anak diterima di fasilitas lain)
//   alasan             alasan penolakan atau keterangan perubahan otomatis
//   handled_by, decided_at, child_name, child_sex  diisi hook
// Satu anak hanya punya satu faskes aktif. children.facility_id dan facility_name diisi hook saat
// pengajuan diterima dan dikosongkan saat dilepas; sebelum diterima, facility_id kosong.
//
// Aturan lihat:
//   facility_links  orang tua pemilik; petugas aktif fasilitas itu hanya untuk status menunggu dan diterima.
//   children        petugas aktif membaca data dasar anak yang terhubung (diterima) ke fasilitasnya,
//                   atau yang punya jadwal di fasilitasnya (aturan lama tetap berlaku).
//
// Data lama: anak yang sudah punya facility_id (diisi orang tua tanpa persetujuan faskes) dijadikan
// pengajuan menunggu dan facility_id-nya dikosongkan. Pengecualian: anak demo Raka dan Salsa milik
// demo@jejaktumbuh.id dijadikan diterima di UPTD Puskesmas Dago (fspkmdago000001) supaya alur
// petugas dan jadwal wajib bisa langsung dicoba (data contoh).
//
// down: anak yang hubungannya diterima atau menunggu mendapatkan facility_id-nya kembali, collection
// facility_links dihapus, dan rule children dikembalikan ke rule migrasi 1796601300_matriks_akses.js.

const DAGO = { id: "fspkmdago000001", name: "UPTD Puskesmas Dago" };
const AKUN_DEMO = "demo@jejaktumbuh.id";
const ANAK_DEMO = ["Raka", "Salsa"];

const ANAK_TERKAIT_DOKTER = "(@request.auth.role = 'dokter' && (home_visits_via_child.doctor ?= @request.auth.id || consultations_via_child.doctor ?= @request.auth.id))";
const LIHAT_ANAK_LAMA = `parent = @request.auth.id || (@request.auth.role = 'petugas' && appointments_via_child.facility_id ?= @request.auth.facility_id) || ${ANAK_TERKAIT_DOKTER}`;
const LIHAT_ANAK_BARU = "parent = @request.auth.id || " +
  "(@request.auth.role = 'petugas' && @request.auth.status_akun = 'aktif' && @request.auth.facility_id != '' && " +
  "(facility_id = @request.auth.facility_id || appointments_via_child.facility_id ?= @request.auth.facility_id)) || " +
  ANAK_TERKAIT_DOKTER;
const LIHAT_PENGAJUAN = "parent = @request.auth.id || " +
  "(@request.auth.role = 'petugas' && @request.auth.status_akun = 'aktif' && facility_id = @request.auth.facility_id && " +
  "(status = 'menunggu' || status = 'diterima'))";

function ruleAnak(lihat) {
  return {
    listRule: lihat,
    viewRule: lihat,
    updateRule: `(${lihat}) && (@request.body.parent:isset = false || @request.body.parent = @request.auth.id)`,
    deleteRule: lihat,
  };
}

function terapkan(c, r) {
  for (const k of Object.keys(r)) c[k] = r[k];
}

const sekarang = () => new Date().toISOString().replace("T", " ");

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const children = app.findCollectionByNameOrId("children");

  const links = new Collection({
    type: "base",
    name: "facility_links",
    listRule: LIHAT_PENGAJUAN,
    viewRule: LIHAT_PENGAJUAN,
    createRule: "@request.auth.id != ''",
    updateRule: LIHAT_PENGAJUAN,
    deleteRule: null,
    fields: [
      { name: "child", type: "relation", required: true, collectionId: children.id, maxSelect: 1, cascadeDelete: true },
      { name: "parent", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "facility_id", type: "text", required: true, min: 15, max: 15, pattern: "^[a-z0-9]+$" },
      { name: "status", type: "select", required: true, maxSelect: 1, values: ["menunggu", "diterima", "ditolak", "dilepas", "dibatalkan"] },
      { name: "alasan", type: "text", max: 300 },
      // Diisi hook
      { name: "facility_name", type: "text", max: 150 },
      { name: "child_name", type: "text", max: 100 },
      { name: "child_sex", type: "text", max: 1 },
      { name: "handled_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "decided_at", type: "date" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_facility_links_child ON facility_links (child)",
      "CREATE INDEX idx_facility_links_facility ON facility_links (facility_id, status)",
    ],
  });
  app.save(links);

  const anakCol = app.findCollectionByNameOrId("children");
  terapkan(anakCol, ruleAnak(LIHAT_ANAK_BARU));
  app.save(anakCol);

  let idDemo = "";
  try {
    idDemo = app.findAuthRecordByEmail("users", AKUN_DEMO).id;
  } catch (_) {}

  for (const anak of app.findRecordsByFilter("children", "facility_id != ''", "", 0, 0)) {
    const r = new Record(links);
    r.set("child", anak.id);
    r.set("parent", anak.getString("parent"));
    r.set("facility_id", anak.getString("facility_id"));
    r.set("facility_name", anak.getString("facility_name"));
    r.set("child_name", anak.getString("name"));
    r.set("child_sex", anak.getString("sex"));
    r.set("status", "menunggu");
    r.set("alasan", "Data lama: fasilitas diisi orang tua sebelum ada persetujuan faskes.");
    app.save(r);
    anak.set("facility_id", "");
    anak.set("facility_name", "");
    app.saveNoValidate(anak);
  }

  if (idDemo) {
    for (const nama of ANAK_DEMO) {
      for (const anak of app.findRecordsByFilter("children", "parent = {:p} && name = {:n}", "", 0, 0, { p: idDemo, n: nama })) {
        for (const l of app.findRecordsByFilter("facility_links", "child = {:c} && status = 'menunggu'", "", 0, 0, { c: anak.id })) {
          l.set("status", "dibatalkan");
          l.set("decided_at", sekarang());
          app.save(l);
        }
        const r = new Record(links);
        r.set("child", anak.id);
        r.set("parent", idDemo);
        r.set("facility_id", DAGO.id);
        r.set("facility_name", DAGO.name);
        r.set("child_name", anak.getString("name"));
        r.set("child_sex", anak.getString("sex"));
        r.set("status", "diterima");
        r.set("alasan", "Data contoh: akun demo.");
        r.set("decided_at", sekarang());
        app.save(r);
        anak.set("facility_id", DAGO.id);
        anak.set("facility_name", DAGO.name);
        app.saveNoValidate(anak);
      }
    }
  }
}, (app) => {
  // Kembalikan facility_id anak: hubungan diterima, atau pengajuan menunggu terbaru.
  for (const l of app.findRecordsByFilter("facility_links", "status = 'diterima' || status = 'menunggu'", "-status,-created", 0, 0)) {
    try {
      const anak = app.findRecordById("children", l.getString("child"));
      if (anak.getString("facility_id") && l.getString("status") === "menunggu") continue;
      anak.set("facility_id", l.getString("facility_id"));
      anak.set("facility_name", l.getString("facility_name"));
      app.saveNoValidate(anak);
    } catch (_) {}
  }
  const anakCol = app.findCollectionByNameOrId("children");
  terapkan(anakCol, ruleAnak(LIHAT_ANAK_LAMA));
  app.save(anakCol);
  try {
    app.delete(app.findCollectionByNameOrId("facility_links"));
  } catch (_) {}
});
