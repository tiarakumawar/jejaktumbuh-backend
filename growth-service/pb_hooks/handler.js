// Logika hook growth-service (dipanggil dari main.pb.js).
// Variabel global PocketBase ($app, BadRequestError, __hooks) tersedia di sini
// karena file ini di-require dari dalam handler.

function hitungStatusGizi(e) {
  const growth = require(`${__hooks}/growth.js`);
  const rec = e.record;

  const weight = rec.getFloat("weight_kg");
  const height = rec.getFloat("height_cm");
  if (weight < 1 || weight > 50) {
    throw new BadRequestError("Berat badan harus antara 1 dan 50 kg.");
  }
  if (height < 40 || height > 150) {
    throw new BadRequestError("Tinggi badan harus antara 40 dan 150 cm.");
  }

  let child;
  try {
    child = $app.findRecordById("children", rec.getString("child"));
  } catch (_) {
    throw new BadRequestError("Data anak tidak ditemukan.");
  }

  const toDate = (s) => new Date(String(s).replace(" ", "T"));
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

  const hasil = growth.assess(child.getString("sex"), birth, measured, weight, height);
  rec.set("age_months", hasil.age_months);
  if (hasil.supported) {
    rec.set("z_bb_u", hasil.z_bb_u);
    rec.set("z_tb_u", hasil.z_tb_u);
    rec.set("status_bb_u", hasil.status_bb_u);
    rec.set("status_tb_u", hasil.status_tb_u);
    rec.set("perlu_periksa", hasil.perlu_periksa);
  } else {
    rec.set("status_bb_u", "di luar rentang standar WHO (0-60 bulan)");
    rec.set("status_tb_u", "di luar rentang standar WHO (0-60 bulan)");
    rec.set("perlu_periksa", false);
  }
}

module.exports = { hitung: hitungStatusGizi };
