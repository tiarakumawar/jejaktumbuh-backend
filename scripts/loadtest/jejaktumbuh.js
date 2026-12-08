// Uji beban JejakTumbuh dengan k6.
//
// Setiap pengguna virtual (VU) mengulang langkah seorang orang tua di aplikasi:
//   1. GET  /api/articles       (baca artikel)
//   2. GET  /api/facilities     (cari fasilitas)
//   3. POST /api/measurements   (catat pengukuran anak, status gizi dihitung server)
//   lalu jeda 1 detik (waktu membaca layar).
//
// Data uji tidak mengotori akun demo: setup() login dengan akun demo, membuat satu anak khusus
// "Uji Beban" (usia 8 tahun), lalu teardown() menghapus anak itu beserta semua pengukurannya
// (relasi cascade delete).
//
// Variabel (lewat -e NAMA=nilai):
//   BASE_URL     alamat API, contoh http://192.168.1.50:8081/api (wajib)
//   VUS          jumlah pengguna bersamaan, default 1
//   DURASI       lama uji, default 60s
//   SIMULASI_IP  1 = setiap VU memakai IP berbeda lewat header CF-Connecting-IP, supaya pembatas
//                request per IP di gateway memperlakukan mereka sebagai pengguna berbeda.
//                Hanya berlaku bila dipanggil dari jaringan lokal (VM). Lewat Cloudflare header
//                ini ditimpa, jadi semua VU terhitung satu IP. Default 1.
//   HASIL        nama file ringkasan JSON, default hasil-<VUS>vu.json
//
// Jangan arahkan uji ini ke API kelompok lain.

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/$/, '');
const VUS = Number(__ENV.VUS || 1);
const DURASI = __ENV.DURASI || '60s';
const SIMULASI_IP = (__ENV.SIMULASI_IP || '1') === '1';
const HASIL = __ENV.HASIL || `hasil-${VUS}vu.json`;

const EMAIL = 'demo@jejaktumbuh.id';
const PASSWORD = 'demo12345';

if (!BASE_URL) {
  throw new Error('Isi BASE_URL, contoh: k6 run -e BASE_URL=http://IP_VM:8081/api jejaktumbuh.js');
}

export const options = {
  scenarios: {
    pengguna: { executor: 'constant-vus', vus: VUS, duration: DURASI },
  },
  // Batas lulus: kurang dari 1% error (selain 429) dan 95% request selesai di bawah 2 detik
  thresholds: {
    gagal_selain_429: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
};

// Waktu layanan per endpoint (ms), dipakai scripts/kapasitas.py
const waktuArticles = new Trend('waktu_articles', true);
const waktuFacilities = new Trend('waktu_facilities', true);
const waktuMeasurements = new Trend('waktu_measurements', true);
const ditolak429 = new Counter('ditolak_429');
const gagalSelain429 = new Rate('gagal_selain_429'); // true = gagal, false = berhasil atau 429

function header(token) {
  const h = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  // IP palsu berbeda untuk setiap VU (alamat dokumentasi, bukan IP sungguhan)
  if (SIMULASI_IP && typeof __VU !== 'undefined' && __VU > 0) {
    h['CF-Connecting-IP'] = `198.18.${Math.floor(__VU / 250)}.${(__VU % 250) + 1}`;
  }
  return h;
}

function catat(res, trend) {
  trend.add(res.timings.duration);
  if (res.status === 429) ditolak429.add(1);
  const gagal = res.status >= 400 && res.status !== 429;
  gagalSelain429.add(gagal);
  return res;
}

function tanggal(d) {
  return `${d.toISOString().slice(0, 10)} 00:00:00.000Z`;
}

export function setup() {
  const login = http.post(`${BASE_URL}/auth/auth-with-password`,
    JSON.stringify({ identity: EMAIL, password: PASSWORD }), { headers: header() });
  if (login.status !== 200) {
    throw new Error(`Login akun demo gagal (kode ${login.status}): ${login.body}`);
  }
  const token = login.json('token');

  const lahir = new Date();
  lahir.setUTCFullYear(lahir.getUTCFullYear() - 8);
  const anak = http.post(`${BASE_URL}/children`,
    JSON.stringify({ name: 'Uji Beban', birth_date: tanggal(lahir), sex: 'P' }),
    { headers: header(token) });
  if (anak.status !== 200) {
    throw new Error(`Membuat anak uji gagal (kode ${anak.status}): ${anak.body}`);
  }
  return { token, childId: anak.json('id') };
}

export default function (data) {
  const hTanpaToken = header();
  const hDenganToken = header(data.token);

  const a = catat(http.get(`${BASE_URL}/articles?perPage=20&sort=-created`,
    { headers: hTanpaToken, tags: { endpoint: 'articles' } }), waktuArticles);
  check(a, { 'articles 200': (r) => r.status === 200 });

  const f = catat(http.get(`${BASE_URL}/facilities?perPage=50&sort=name`,
    { headers: hTanpaToken, tags: { endpoint: 'facilities' } }), waktuFacilities);
  check(f, { 'facilities 200': (r) => r.status === 200 });

  // Berat dan tinggi sedikit diacak di sekitar ukuran anak perempuan 8 tahun
  const body = {
    child: data.childId,
    measured_at: tanggal(new Date()),
    weight_kg: Math.round((22 + Math.random() * 6) * 10) / 10,
    height_cm: Math.round((122 + Math.random() * 8) * 10) / 10,
  };
  const m = catat(http.post(`${BASE_URL}/measurements`, JSON.stringify(body),
    { headers: hDenganToken, tags: { endpoint: 'measurements' } }), waktuMeasurements);
  check(m, { 'measurements 200': (r) => r.status === 200 });

  sleep(1);
}

export function teardown(data) {
  const res = http.del(`${BASE_URL}/children/${data.childId}`, null, { headers: header(data.token) });
  if (res.status !== 204) {
    console.warn(`Anak uji belum terhapus (kode ${res.status}). Hapus manual "Uji Beban" di akun demo.`);
  }
}

// Ringkasan: file JSON untuk kapasitas.py dan tabel singkat di layar
export function handleSummary(data) {
  const met = data.metrics;
  const v = (nama, kunci) => (met[nama] && met[nama].values[kunci] !== undefined ? met[nama].values[kunci] : 0);
  const baris = (label, nama) =>
    `${label.padEnd(14)} rata-rata ${v(nama, 'avg').toFixed(1).padStart(8)} ms   ` +
    `median ${v(nama, 'med').toFixed(1).padStart(8)} ms   p95 ${v(nama, 'p(95)').toFixed(1).padStart(8)} ms`;

  data.jejaktumbuh = { vus: VUS, durasi: DURASI, base_url: BASE_URL, simulasi_ip: SIMULASI_IP };
  const teks = [
    '',
    `== Uji beban JejakTumbuh: ${VUS} pengguna, ${DURASI}, ${BASE_URL} ==`,
    baris('articles', 'waktu_articles'),
    baris('facilities', 'waktu_facilities'),
    baris('measurements', 'waktu_measurements'),
    `total request  ${v('http_reqs', 'count')} (${v('http_reqs', 'rate').toFixed(2)} request/detik)`,
    `ditolak 429    ${v('ditolak_429', 'count')}`,
    `gagal lain     ${(v('gagal_selain_429', 'rate') * 100).toFixed(2)} %`,
    `ringkasan disimpan di ${HASIL}`,
    '',
  ].join('\n');

  return { stdout: teks, [HASIL]: JSON.stringify(data, null, 2) };
}
