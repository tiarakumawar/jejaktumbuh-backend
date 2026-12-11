// Jadwal pemeriksaan wajib: bagian yang membaca dan menulis database (dipanggil dari main.pb.js).
// Aturan murninya (frekuensi, bulan target, slot pertama, pilihan aksi) ada di jadwal_wajib.js.
// Variabel global PocketBase ($app, BadRequestError, __hooks, ...) tersedia karena file ini
// di-require dari dalam handler.

const jw = () => require(`${__hooks}/jadwal_wajib.js`);
const akses = () => require(`${__hooks}/akses.js`);
const sl = () => require(`${__hooks}/slot.js`);

// Buat jadwal wajib untuk semua anak yang terhubung (diterima) ke faskes.
// Mengembalikan ringkasan { anak, dibuat, sudah_ada, tanpa_slot, gagal, rincian }.
function jalankan(sekarang) {
  const J = jw();
  const A = akses();
  const S = sl();
  const hasil = { waktu: sekarang.toISOString(), frekuensi_bulan: J.FREKUENSI_BULAN, anak: 0, dibuat: 0, sudah_ada: 0, tanpa_slot: 0, gagal: 0, rincian: [] };
  const layananPerFasilitas = {};
  const infoFasilitas = {};
  const terisi = {}; // `${idLayanan}|${bulan}` -> { ms: jumlah }

  const daftarAnak = $app.findRecordsByFilter("children", "facility_id != ''", "created", 0, 0);
  for (const anak of daftarAnak) {
    hasil.anak++;
    const fid = anak.getString("facility_id");
    const bulanAda = $app.findRecordsByFilter("appointments", "child = {:c} && facility_id = {:f} && jenis = 'wajib'", "", 0, 0, { c: anak.id, f: fid })
      .map((r) => r.getString("bulan_wajib"));
    const perlu = J.bulanPerluJadwal(sekarang, bulanAda);
    if (!perlu.length) {
      hasil.sudah_ada++;
      continue;
    }
    if (!layananPerFasilitas[fid]) {
      layananPerFasilitas[fid] = $app.findRecordsByFilter("facility_services", "facility_id = {:f} && layanan_rutin = true", "created,id", 0, 0, { f: fid })
        .map((l) => ({ rec: l, jam: A.jamMilik({ service: l.id }) }));
    }
    const layanan = layananPerFasilitas[fid];
    for (const bulan of perlu) {
      const rentang = J.rentangCari(bulan, sekarang);
      const kandidat = !rentang ? [] : layanan.map((l) => {
        const kunci = `${l.rec.id}|${bulan}`;
        if (!terisi[kunci]) {
          const b = S.batasRentang(rentang);
          terisi[kunci] = A.hitungTerisi("appointments", { service: l.rec.id }, b.awal, b.akhir);
        }
        return { service: l, slots: S.slotTersedia(l.jam, rentang, terisi[kunci], sekarang) };
      });
      const pilih = J.slotPertama(kandidat);
      if (!pilih) {
        hasil.tanpa_slot++;
        hasil.rincian.push({ anak: anak.id, bulan, hasil: "tanpa_slot" });
        continue;
      }
      if (!infoFasilitas[fid]) {
        try {
          const f = A.ambilFasilitas(fid);
          infoFasilitas[fid] = { name: f.name, address: A.alamatFasilitas(f) };
        } catch (_) {
          // recommendation-service tidak bisa dihubungi: nama dari profil anak, alamat diisi belakangan
          infoFasilitas[fid] = { name: anak.getString("facility_name"), address: "" };
        }
      }
      try {
        const r = new Record($app.findCollectionByNameOrId("appointments"));
        r.set("child", anak.id);
        r.set("parent", anak.getString("parent"));
        r.set("child_name", anak.getString("name"));
        r.set("facility_id", fid);
        r.set("facility_name", infoFasilitas[fid].name);
        r.set("facility_address", infoFasilitas[fid].address);
        r.set("service", pilih.service.rec.id);
        r.set("service_name", pilih.service.rec.getString("name"));
        r.set("scheduled_at", pilih.slot.mulai);
        r.set("jenis", "wajib");
        r.set("dibuat_oleh", "sistem");
        r.set("bulan_wajib", bulan);
        r.set("status", "dikonfirmasi");
        r.set("konfirmasi_orang_tua", "belum");
        r.set("notes", "");
        $app.save(r);
        const kunci = `${pilih.service.rec.id}|${bulan}`;
        terisi[kunci][pilih.slot.ms] = (terisi[kunci][pilih.slot.ms] || 0) + 1;
        hasil.dibuat++;
        hasil.rincian.push({ anak: anak.id, bulan, hasil: "dibuat", jadwal: r.id, scheduled_at: pilih.slot.mulai });
      } catch (err) {
        hasil.gagal++;
        hasil.rincian.push({ anak: anak.id, bulan, hasil: "gagal", pesan: String(err) });
      }
    }
  }
  return hasil;
}

// Dipanggil cron: kesalahan dicatat ke log PocketBase, tidak menghentikan server.
function jalankanAman(sekarang) {
  try {
    const h = jalankan(sekarang);
    $app.logger().info("Jadwal wajib bulanan", "anak", h.anak, "dibuat", h.dibuat, "sudah_ada", h.sudah_ada, "tanpa_slot", h.tanpa_slot, "gagal", h.gagal);
  } catch (err) {
    $app.logger().error("Jadwal wajib bulanan gagal", "error", String(err));
  }
}

// POST /api/uji/jadwal-wajib?sekarang=ISO (hanya staging dengan JEJAK_UJI_CRON=1, superuser).
function pemicuUji(e) {
  const q = e.requestInfo().query || {};
  let sekarang = new Date();
  if (q.sekarang) {
    const t = new Date(String(q.sekarang));
    if (isNaN(t.getTime())) throw new BadRequestError("Parameter sekarang harus waktu ISO, misalnya 2027-01-01T00:00:00Z.");
    if (t.getTime() < Date.now() - 60000) throw new BadRequestError("Parameter sekarang tidak boleh di masa lalu.");
    sekarang = t;
  }
  return e.json(200, jalankan(sekarang));
}

// GET /api/next-checkup?child=ID: jadwal wajib berikutnya (menunggu atau dikonfirmasi, paling awal)
// untuk anak milik orang tua yang login, dengan tempat, alamat, waktu, layanan, status, dan pilihan aksi.
function jadwalBerikutnya(e) {
  const auth = e.auth;
  if (!auth) throw new UnauthorizedError("Login diperlukan.");
  const superuser = auth.collection().name === "_superusers";
  if (!superuser) akses().wajibAktif(e);
  const idAnak = String((e.requestInfo().query || {}).child || "");
  if (!idAnak) throw new BadRequestError("Parameter child wajib diisi.");
  let anak;
  try {
    anak = $app.findRecordById("children", idAnak);
  } catch (_) {
    throw new NotFoundError("Data anak tidak ditemukan.");
  }
  if (!superuser && anak.getString("parent") !== auth.id) throw new NotFoundError("Data anak tidak ditemukan.");

  const daftar = $app.findRecordsByFilter("appointments",
    "child = {:c} && jenis = 'wajib' && (status = 'menunggu' || status = 'dikonfirmasi')",
    "scheduled_at", 1, 0, { c: anak.id });
  const fasilitas = anak.getString("facility_id")
    ? { facility_id: anak.getString("facility_id"), facility_name: anak.getString("facility_name") }
    : null;
  const dasar = { child: { id: anak.id, name: anak.getString("name") }, fasilitas_terhubung: fasilitas };
  if (!daftar.length) {
    return e.json(200, {
      ...dasar, jadwal: null, aksi: [],
      catatan: fasilitas
        ? "Belum ada jadwal wajib. Jadwal dibuat otomatis setiap hari pukul 01.00 WIB kalau ada slot layanan rutin."
        : "Anak belum terhubung ke faskes. Ajukan penghubungan lewat /api/facility-links.",
    });
  }
  const j = daftar[0];
  let alamat = j.getString("facility_address");
  if (!alamat) {
    try {
      alamat = akses().alamatFasilitas(akses().ambilFasilitas(j.getString("facility_id")));
    } catch (_) {}
  }
  const ms = sl().bacaWaktu(j.getString("scheduled_at"));
  const wib = new Date(ms + sl().WIB_MS);
  const hari = sl().NAMA_HARI[sl().hariDari(wib.toISOString().slice(0, 10))];
  const data = {
    jenis: j.getString("jenis"),
    status: j.getString("status"),
    konfirmasi_orang_tua: j.getString("konfirmasi_orang_tua"),
    scheduled_at: j.getString("scheduled_at"),
  };
  const aksi = jw().aksiJadwalWajib(data, new Date());
  return e.json(200, {
    ...dasar,
    jadwal: {
      id: j.id,
      ...data,
      bulan_wajib: j.getString("bulan_wajib"),
      tanggal_wib: wib.toISOString().slice(0, 10),
      hari,
      jam_wib: wib.toISOString().slice(11, 16),
      facility_id: j.getString("facility_id"),
      facility_name: j.getString("facility_name"),
      facility_address: alamat,
      service: j.getString("service"),
      service_name: j.getString("service_name"),
      sudah_lewat: ms <= Date.now(),
    },
    aksi,
    slot_pindah: aksi.includes("pindah") && j.getString("service") ? `/api/service-slots?service=${j.getString("service")}` : null,
    catatan: aksi.includes("ukur_mandiri") || !aksi.includes("pindah")
      ? ""
      : `Ukur sendiri untuk jadwal ini hanya bisa dilakukan pada hari pemeriksaan (${wib.toISOString().slice(0, 10)} WIB).`,
  });
}

module.exports = { jalankan, jalankanAman, pemicuUji, jadwalBerikutnya };
