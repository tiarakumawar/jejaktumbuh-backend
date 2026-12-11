// Logika hook growth-service (dipanggil dari main.pb.js).
// Variabel global PocketBase ($app, BadRequestError, __hooks) tersedia di sini
// karena file ini di-require dari dalam handler.

const toDate = (s) => new Date(String(s).replace(" ", "T"));

function hitungStatusGizi(e) {
  const growth = require(`${__hooks}/growth.js`);
  const rec = e.record;

  const weight = rec.getFloat("weight_kg");
  const height = rec.getFloat("height_cm");
  const errUkuran = growth.validasiUkuran(weight, height);
  if (errUkuran) throw new BadRequestError(errUkuran);

  let child;
  try {
    child = $app.findRecordById("children", rec.getString("child"));
  } catch (_) {
    throw new BadRequestError("Data anak tidak ditemukan.");
  }

  const birth = toDate(child.getString("birth_date"));
  let measuredStr = rec.getString("measured_at");
  if (!measuredStr) {
    measuredStr = new Date().toISOString();
    rec.set("measured_at", measuredStr);
  }
  const measured = toDate(measuredStr);
  if (measured.getTime() > Date.now() + 86400000) {
    throw new BadRequestError("Tanggal pengukuran tidak boleh di masa depan.");
  }
  if (measured.getTime() < birth.getTime()) {
    throw new BadRequestError("Tanggal pengukuran tidak boleh sebelum tanggal lahir anak.");
  }
  const errUsia = growth.validasiUsia(growth.ageInMonths(birth, measured));
  if (errUsia) throw new BadRequestError(errUsia);
  const posisi = rec.getString("posisi_ukur");
  const errPosisi = growth.validasiPosisi(posisi);
  if (errPosisi) throw new BadRequestError(errPosisi);

  // height_cm tetap nilai asli; koreksi posisi (Permenkes 2/2020, lihat growth.js) disimpan di
  // koreksi_posisi_cm dan tinggi_terkoreksi_cm, dan dipakai untuk z-score TB/U dan IMT.
  const hasil = growth.assess(child.getString("sex"), birth, measured, weight, height, posisi);
  // Field angka yang tidak berlaku disimpan 0 oleh PocketBase; penanda yang
  // dipakai adalah status yang kosong ("") dan kolom kelompok_usia.
  const fields = [
    "age_months", "kelompok_usia",
    "z_bb_u", "status_bb_u", "z_tb_u", "status_tb_u",
    "imt", "z_imt_u", "status_imt_u", "perlu_periksa",
    "koreksi_posisi_cm", "tinggi_terkoreksi_cm",
  ];
  for (const f of fields) rec.set(f, hasil[f]);
}

// Validasi tanggal lahir saat profil anak dibuat atau diubah.
// Saat update, pengecekan hanya dilakukan kalau tanggal lahir ikut diubah,
// supaya nama anak yang sudah melewati 19 tahun tetap bisa diubah.
function cekAnak(e, isUpdate) {
  const growth = require(`${__hooks}/growth.js`);
  const birthStr = e.record.getString("birth_date");
  if (!birthStr) return; // field wajib; pesan error bawaan PocketBase yang akan muncul
  if (isUpdate && e.record.original().getString("birth_date") === birthStr) return;
  const err = growth.validasiTanggalLahir(toDate(birthStr), new Date());
  if (err) throw new BadRequestError(err);
}

module.exports = { hitung: hitungStatusGizi, cekAnak };
