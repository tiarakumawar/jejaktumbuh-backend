/// <reference path="../pb_data/types.d.ts" />
// Migrasi growth-service: menyesuaikan aturan akses dengan matriks akses (README, "Matriks akses").
//
// Prinsip: rule collection menentukan SIAPA YANG BISA MELIHAT data (data yang tidak boleh dilihat
// dibalas 404). Siapa yang boleh MENGUBAH dijaga hook (akses.js) supaya pesannya jelas (403).
//
// Perubahan:
// 1. children: petugas bisa membaca data dasar anak yang punya jadwal di fasilitasnya (field lain
//    disembunyikan hook onRecordEnrich: hanya nama, jenis kelamin, usia, pengukuran terakhir).
//    Dokter bisa membaca anak yang terkait pesanan home service yang ia terima atau konsultasi
//    yang ia tangani. Ubah dan hapus tetap hanya orang tua pemilik (dijaga hook).
// 2. measurements: dokter bisa membaca pengukuran (dan status gizi) anak yang terkait dengannya.
//    Membuat pengukuran: rule hanya mewajibkan login; peran dan kepemilikan anak dijaga hook (403).
// 3. home_visits: dokter hanya melihat pesanan yang masih menunggu dan pesanan miliknya
//    (diterima/selesai) atau yang ia tolak. Field baru:
//      area         alamat kasar (kelurahan/kecamatan, kota) supaya dokter bisa menilai jarak
//                   sebelum menerima. Alamat lengkap (address) disembunyikan dari dokter sampai
//                   ia menerima pesanan.
//      rejected_by  dokter yang menolak. Pesanan yang ditolak tidak lagi mengisi doctor, sehingga
//                   dokter yang menolak tidak mendapat akses ke data anak.
// 4. consultations dan consultation_messages: dokter hanya melihat konsultasi yang terbuka dan
//    belum diambil, serta konsultasi yang ia tangani.
//
// Fungsi down mengembalikan rule lama dan menghapus field baru.

const ANAK_TERKAIT_DOKTER = "(@request.auth.role = 'dokter' && (home_visits_via_child.doctor ?= @request.auth.id || consultations_via_child.doctor ?= @request.auth.id))";

const RULE_BARU = {
  children: {
    listRule: `parent = @request.auth.id || (@request.auth.role = 'petugas' && appointments_via_child.facility_id ?= @request.auth.facility_id) || ${ANAK_TERKAIT_DOKTER}`,
  },
  measurements: {
    listRule: `child.parent = @request.auth.id || (@request.auth.role = 'dokter' && (child.home_visits_via_child.doctor ?= @request.auth.id || child.consultations_via_child.doctor ?= @request.auth.id))`,
  },
  home_visits: {
    listRule: "parent = @request.auth.id || (@request.auth.role = 'dokter' && (status = 'menunggu' || doctor = @request.auth.id || rejected_by = @request.auth.id))",
  },
  consultations: {
    listRule: "parent = @request.auth.id || (@request.auth.role = 'dokter' && ((status = 'terbuka' && doctor = '') || doctor = @request.auth.id))",
  },
  consultation_messages: {
    listRule: "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && ((consultation.status = 'terbuka' && consultation.doctor = '') || consultation.doctor = @request.auth.id))",
  },
};

function terapkan(c, r) {
  for (const k of Object.keys(r)) c[k] = r[k];
}

migrate((app) => {
  // children: lihat/ubah/hapus memakai rule lihat yang sama; hook membatasi ubah dan hapus ke pemilik.
  const anak = app.findCollectionByNameOrId("children");
  const lihatAnak = RULE_BARU.children.listRule;
  terapkan(anak, {
    listRule: lihatAnak,
    viewRule: lihatAnak,
    updateRule: `(${lihatAnak}) && (@request.body.parent:isset = false || @request.body.parent = @request.auth.id)`,
    deleteRule: lihatAnak,
  });
  app.save(anak);

  const ukur = app.findCollectionByNameOrId("measurements");
  const lihatUkur = RULE_BARU.measurements.listRule;
  terapkan(ukur, {
    listRule: lihatUkur,
    viewRule: lihatUkur,
    createRule: "@request.auth.id != ''",
    updateRule: lihatUkur,
    deleteRule: lihatUkur,
  });
  app.save(ukur);

  const users = app.findCollectionByNameOrId("users");
  const kunjungan = app.findCollectionByNameOrId("home_visits");
  kunjungan.fields.add(new TextField({ name: "area", max: 100 }));
  kunjungan.fields.add(new RelationField({ name: "rejected_by", collectionId: users.id, maxSelect: 1, cascadeDelete: false }));
  const lihatKunjungan = RULE_BARU.home_visits.listRule;
  terapkan(kunjungan, { listRule: lihatKunjungan, viewRule: lihatKunjungan, updateRule: lihatKunjungan });
  app.save(kunjungan);
  // Pesanan lama yang ditolak dokter: pindahkan dokter penolak ke rejected_by.
  for (const r of app.findRecordsByFilter("home_visits", "status = 'ditolak' && doctor != ''", "", 0, 0)) {
    r.set("rejected_by", r.getString("doctor"));
    r.set("doctor", "");
    app.saveNoValidate(r);
  }

  const konsul = app.findCollectionByNameOrId("consultations");
  const lihatKonsul = RULE_BARU.consultations.listRule;
  terapkan(konsul, { listRule: lihatKonsul, viewRule: lihatKonsul, updateRule: lihatKonsul });
  app.save(konsul);

  const pesan = app.findCollectionByNameOrId("consultation_messages");
  const lihatPesan = RULE_BARU.consultation_messages.listRule;
  terapkan(pesan, { listRule: lihatPesan, viewRule: lihatPesan });
  app.save(pesan);
}, (app) => {
  const anak = app.findCollectionByNameOrId("children");
  terapkan(anak, {
    listRule: "parent = @request.auth.id",
    viewRule: "parent = @request.auth.id",
    updateRule: "parent = @request.auth.id && (@request.body.parent:isset = false || @request.body.parent = @request.auth.id)",
    deleteRule: "parent = @request.auth.id",
  });
  app.save(anak);

  const ukur = app.findCollectionByNameOrId("measurements");
  terapkan(ukur, {
    listRule: "child.parent = @request.auth.id",
    viewRule: "child.parent = @request.auth.id",
    createRule: "@request.auth.id != '' && child.parent = @request.auth.id",
    updateRule: "child.parent = @request.auth.id",
    deleteRule: "child.parent = @request.auth.id",
  });
  app.save(ukur);

  const kunjungan = app.findCollectionByNameOrId("home_visits");
  for (const r of app.findRecordsByFilter("home_visits", "status = 'ditolak' && rejected_by != ''", "", 0, 0)) {
    r.set("doctor", r.getString("rejected_by"));
    app.saveNoValidate(r);
  }
  const lihatLama = "parent = @request.auth.id || (@request.auth.role = 'dokter' && (doctor = '' || doctor = @request.auth.id))";
  terapkan(kunjungan, { listRule: lihatLama, viewRule: lihatLama, updateRule: lihatLama });
  kunjungan.fields.removeByName("area");
  kunjungan.fields.removeByName("rejected_by");
  app.save(kunjungan);

  const konsul = app.findCollectionByNameOrId("consultations");
  terapkan(konsul, { listRule: lihatLama, viewRule: lihatLama, updateRule: lihatLama });
  app.save(konsul);

  const pesan = app.findCollectionByNameOrId("consultation_messages");
  const pesanLama = "consultation.parent = @request.auth.id || (@request.auth.role = 'dokter' && (consultation.doctor = '' || consultation.doctor = @request.auth.id))";
  terapkan(pesan, { listRule: pesanLama, viewRule: pesanLama });
  app.save(pesan);
});
