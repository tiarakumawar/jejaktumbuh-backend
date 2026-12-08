# JejakTumbuh API: Microservice Pemantauan Tumbuh Kembang Anak

Backend sistem **JejakTumbuh** (Tugas Besar TST x PAWM 2026, tema Health & Wellbeing).
Membantu orang tua mencatat berat dan tinggi badan anak **usia 0 sampai 18 tahun**, mendapatkan
status gizi otomatis berdasarkan standar WHO dan Permenkes RI No. 2 Tahun 2020, serta menemukan
fasilitas kesehatan dan artikel terkait gizi, tumbuh kembang, dan kesehatan gigi anak.

- **URL publik:** `https://jejaktumbuh.stei.fun/api`
- **Dokumentasi interaktif (Swagger):** https://jejaktumbuh.stei.fun/api/docs/
- **Repositori backend:** https://github.com/tiarakumawar/jejaktumbuh-backend
- **Repositori aplikasi mobile:** https://github.com/tiarakumawar/jejaktumbuh-app
- **Server:** STB HG680-P (Armbian), Docker Compose, Cloudflare Tunnel
- **Stack:** PocketBase 0.40.5 (dua instance), Nginx 1.28 sebagai API gateway, cloudflared

## Arsitektur

```
 Aplikasi mobile / Postman / kelompok lain
              |  HTTPS
              v
 Cloudflare Tunnel (container "tunnel", tanpa membuka port router)
              |  http://gateway:80
              v
 gateway (Nginx)
   |
   |-- /api/auth, /api/children, /api/measurements
   |       --> growth-service (PocketBase + hook perhitungan status gizi)
   |           --> SQLite di volume growth_data
   |
   '-- /api/facilities, /api/articles
           --> recommendation-service (PocketBase)
               --> SQLite di volume recommendation_data
```

| Service | Isi | Batas sumber daya |
|---|---|---|
| growth-service | akun orang tua (`users`), profil anak (`children`), pengukuran (`measurements`) | 256 MB, 0,5 CPU |
| recommendation-service | fasilitas kesehatan (`facilities`), artikel (`articles`) | 256 MB, 0,5 CPU |
| gateway | Nginx, satu pintu masuk `/api/...` | 64 MB, 0,25 CPU |
| tunnel | Cloudflare Tunnel | 64 MB, 0,25 CPU |

Setiap service punya database sendiri (database per service).

### Pembatas request dan antrean (antisipasi lonjakan)

STB punya RAM kecil. Kalau ratusan request datang bersamaan dan semuanya diteruskan ke
PocketBase, memori container bisa habis dan layanan macet. Karena itu gateway memasang
pembatas request (`limit_req` di `gateway/nginx.conf`) untuk setiap IP pengguna:

| Kondisi (per IP) | Perlakuan |
|---|---|
| sampai 10 request/detik | langsung diteruskan ke service |
| kelebihan 1 sampai 10 request | masuk antrean (buffer), tetap langsung diteruskan |
| kelebihan 11 sampai 20 request | ditahan di antrean, lalu dilepas sesuai laju 10 request/detik |
| lebih dari 20 request kelebihan | langsung ditolak dengan `429` |

Jadi lonjakan singkat diserap oleh antrean, dan request di luar kapasitas ditolak di gateway
sebelum menyentuh PocketBase. Batas memori dan CPU per container (tabel di atas) tetap berlaku,
sehingga satu service yang sibuk tidak menghabiskan memori STB untuk service lain, termasuk KatalogKu.

Respons saat ditolak (dengan header `Retry-After: 1`):

```json
{ "data": {}, "message": "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.", "status": 429 }
```

Catatan:
- Lewat Cloudflare Tunnel, IP pengguna diambil dari header `CF-Connecting-IP`, sehingga setiap
  pengguna punya jatah sendiri. Header ini hanya dipercaya kalau request datang dari alamat privat
  (jaringan Docker atau LAN).
- `/api/health` dan respons 404 dijawab langsung oleh Nginx tanpa menyentuh PocketBase,
  sehingga tidak dihitung dalam batas ini.

Cara menguji (Linux atau Git Bash): kirim 40 request bersamaan, sebagian harus dibalas `429`.

```bash
for i in $(seq 1 40); do curl -s -o /dev/null -w "%{http_code}\n" http://IP_SERVER:8081/api/articles & done | sort | uniq -c
```

### Cache singkat di gateway

`GET /api/articles` dan `GET /api/facilities` di-cache 30 detik oleh Nginx. Request yang sama dalam
30 detik dijawab gateway tanpa menyentuh PocketBase. Header `X-Cache-Status` menunjukkan `MISS`
(dari PocketBase) atau `HIT` (dari cache). Kunci cache memuat header `Origin` supaya header CORS
tetap benar, request ber-token tidak memakai cache, dan kalau PocketBase sedang restart salinan
lama tetap disajikan. Artikel atau fasilitas yang diubah admin terlihat paling lama 30 detik kemudian.
Rincian di [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#cache-di-gateway).

## Rentang usia dan cara menghitung status gizi

JejakTumbuh menerima anak usia **0 sampai 228 bulan** (di bawah 19 tahun). Usia dihitung dalam
bulan penuh: selisih hari antara tanggal lahir dan tanggal pengukuran dibagi 30,4375 lalu
dibulatkan ke bawah. Setiap pengukuran masuk ke salah satu dari dua kelompok (`kelompok_usia`):

| | Balita (`balita`) | Anak dan remaja (`anak_remaja`) |
|---|---|---|
| Usia | 0-60 bulan | 61-228 bulan |
| Tabel acuan | WHO Child Growth Standards 2006 | WHO Growth Reference 2007 (5-19 tahun) |
| Indikator utama | BB/U dan TB/U | IMT/U dan TB/U |
| Indikator tambahan | IMT (angka saja, tanpa status) | BB/U, hanya sampai 120 bulan (10 tahun) |

**Rumus.** Z-score dihitung dengan metode LMS WHO:
`z = ((X / M)^L - 1) / (L * S)`, atau `z = ln(X / M) / S` bila L = 0, dengan X = berat, tinggi,
atau IMT dan L, M, S dari tabel sesuai usia dan jenis kelamin. Untuk indikator berbasis berat
(BB/U dan IMT/U), nilai di luar ±3 SD dihitung dengan penyesuaian WHO (restricted application of
the LMS method), sesuai dokumen perhitungan resmi WHO. IMT = berat (kg) / tinggi (m)².

**Kategori** mengikuti Permenkes RI No. 2 Tahun 2020, Lampiran bagian B:

| Indeks | Kategori (z-score) |
|---|---|
| BB/U | berat badan sangat kurang (< -3), berat badan kurang (-3 s.d. < -2), berat badan normal (-2 s.d. +1), risiko berat badan lebih (> +1) |
| TB/U | sangat pendek (< -3), pendek (-3 s.d. < -2), normal (-2 s.d. +3), tinggi (> +3) |
| IMT/U (5-18 tahun) | gizi buruk (< -3), gizi kurang (-3 s.d. < -2), gizi baik (-2 s.d. +1), gizi lebih (+1 s.d. +2), obesitas (> +2) |

> **Keputusan tim:** Permenkes 2/2020 hanya menetapkan kategori BB/U dan TB/U untuk usia
> 0-60 bulan. Agar hasil tetap lengkap, z-score TB/U (61-228 bulan) dan BB/U (61-120 bulan)
> dihitung dari tabel WHO 2007 dan statusnya memakai ambang batas yang sama dengan kategori
> balita di atas. Ini keputusan tim JejakTumbuh, bukan ketentuan Permenkes.

`perlu_periksa` bernilai `true` bila ada satu saja status di luar kategori normal (berat badan
normal, normal, gizi baik).

Indikator yang tidak berlaku untuk usia tertentu disimpan dengan status teks kosong `""` dan
z-score `0` (PocketBase menyimpan angka kosong sebagai 0). Contoh: `status_imt_u` kosong untuk
balita, `status_bb_u` kosong untuk usia di atas 120 bulan.

## Daftar endpoint

Semua endpoint daftar memakai format PocketBase `{ page, perPage, totalItems, totalPages, items }`.

| Method | Endpoint | Login | Keterangan |
|---|---|---|---|
| GET | `/api/health` | - | cek gateway |
| GET | `/api/articles` | - | daftar artikel |
| GET | `/api/articles/:id` | - | detail artikel |
| GET | `/api/facilities` | - | daftar fasilitas |
| GET | `/api/facilities/:id` | - | detail fasilitas |
| POST | `/api/auth/records` | - | daftar akun `{ name, email, password, passwordConfirm }` |
| POST | `/api/auth/auth-with-password` | - | login `{ identity, password }` → `{ token, record }` |
| POST | `/api/auth/auth-refresh` | Bearer | perpanjang token |
| GET | `/api/children` | Bearer | daftar anak milik akun yang login |
| POST | `/api/children` | Bearer | `{ name, birth_date, sex: "L" atau "P" }` |
| GET / PATCH / DELETE | `/api/children/:id` | Bearer | lihat, ubah, atau hapus profil anak sendiri |
| GET | `/api/measurements` | Bearer | riwayat pengukuran anak milik akun |
| POST | `/api/measurements` | Bearer | `{ child, measured_at, weight_kg, height_cm }` → hasil penilaian |
| GET / PATCH / DELETE | `/api/measurements/:id` | Bearer | lihat, ubah (status dihitung ulang), atau hapus |

### Contoh filter

Parameter `filter` memakai sintaks PocketBase. Di luar Swagger, nilainya perlu di-URL-encode.

| Tujuan | Contoh |
|---|---|
| Artikel per kategori (`gizi`, `tumbuh_kembang`, `gigi`) | `/api/articles?filter=category='gigi'` |
| Fasilitas per jenis (`posyandu`, `puskesmas`, `klinik_tumbuh_kembang`, `dokter_gigi_anak`, `rumah_sakit`) | `/api/facilities?filter=type='puskesmas'` |
| Fasilitas per kota | `/api/facilities?filter=city='Bandung'` |
| Gabungan | `/api/facilities?filter=city='Bandung' && type='rumah_sakit'` |
| Pengukuran satu anak, terbaru dulu | `/api/measurements?filter=child='ID_ANAK'&sort=-measured_at` |
| Pengukuran per kelompok usia | `/api/measurements?filter=kelompok_usia='anak_remaja'` |

**Hak akses:** artikel dan fasilitas boleh dibaca siapa saja, tetapi hanya admin yang bisa
menambah atau mengubah (klien publik mendapat `403`). Profil anak dan pengukuran hanya bisa
dilihat dan diubah oleh orang tua pemiliknya. Request ke `/api/children` dan `/api/measurements`
tanpa header `Authorization` langsung dibalas `401` oleh gateway (kecuali preflight `OPTIONS`).

**Validasi:**
- Berat badan 1 sampai 150 kg.
- Tinggi badan wajib angka lebih dari 0 cm, tanpa batas atas (keputusan tim).
- Tanggal pengukuran tidak boleh di masa depan atau sebelum tanggal lahir.
- Usia anak pada tanggal pengukuran 0 sampai 228 bulan; tanggal lahir saat membuat atau
  mengubah profil anak juga dicek dengan aturan yang sama.

Pelanggaran dibalas `400` dengan pesan berbahasa Indonesia di field `message`.

### Format error

```json
{ "status": 400, "message": "Berat badan harus antara 1 dan 150 kg.", "data": {} }
```

| Kode | Kapan | Contoh `message` |
|---|---|---|
| 400 | validasi JejakTumbuh gagal | `Tinggi badan harus berupa angka lebih dari 0 cm.` |
| 400 | login salah | `Failed to authenticate.` |
| 400 | email sudah terdaftar | `Failed to create record.` (rincian di `data.email`) |
| 401 | tanpa header `Authorization` ke `/children` atau `/measurements` (dibalas gateway) | `Login diperlukan.` |
| 401 | token tidak ada atau tidak valid (`/auth/auth-refresh`) | `The request requires valid record authorization token.` |
| 403 | menambah artikel atau fasilitas tanpa hak admin | `Only superusers can perform this action.` |
| 404 | data tidak ada atau bukan milik akun ini | `The requested resource wasn't found.` |
| 429 | lebih dari 10 request/detik per IP dan antrean penuh | `Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.` |

Pesan bawaan PocketBase berbahasa Inggris; pesan validasi JejakTumbuh berbahasa Indonesia.

**CORS:** semua origin diizinkan (`Access-Control-Allow-Origin: *`), termasuk preflight `OPTIONS`.
Endpoint PocketBase mengirim header ini sendiri; respons dari Nginx (`/api/health`, `/api/docs/`,
dan 404) diberi header yang sama di `gateway/nginx.conf`.

## Cara mendapatkan akses

1. Endpoint artikel dan fasilitas bisa langsung dipanggil tanpa login.
2. Untuk endpoint anak dan pengukuran, daftar akun lewat `POST /api/auth/records`, lalu login
   lewat `POST /api/auth/auth-with-password`. Hasil login berisi `token`.
3. Kirim token di header setiap request: `Authorization: Bearer <token>`.

Akun demo untuk pengujian (dibuat oleh migrasi `1796600100_akun_demo.js`):

| Email | Password | Isi |
|---|---|---|
| demo@jejaktumbuh.id | demo12345 | Raka (balita, lahir 1 Nov 2024) dan Salsa (8 tahun, lahir 15 Agu 2018), masing-masing dengan riwayat pengukuran |

Nama dan angka pengukuran akun demo adalah data contoh, bukan data anak sungguhan.

## Contoh request

```bash
# Login
curl -X POST https://jejaktumbuh.stei.fun/api/auth/auth-with-password \
  -H "Content-Type: application/json" \
  -d '{"identity":"demo@jejaktumbuh.id","password":"demo12345"}'

# Tambah pengukuran
curl -X POST https://jejaktumbuh.stei.fun/api/measurements \
  -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" \
  -d '{"child":"ID_ANAK","measured_at":"2026-12-01 00:00:00.000Z","weight_kg":23.6,"height_cm":126}'
```

Contoh hasil untuk balita 23 bulan (laki-laki, 9,2 kg, 80,5 cm):

```json
{
  "age_months": 23, "kelompok_usia": "balita",
  "z_bb_u": -2.3, "status_bb_u": "berat badan kurang",
  "z_tb_u": -2.15, "status_tb_u": "pendek",
  "imt": 14.2, "z_imt_u": 0, "status_imt_u": "",
  "perlu_periksa": true
}
```

Contoh hasil untuk anak 99 bulan (perempuan, 23,6 kg, 126 cm):

```json
{
  "age_months": 99, "kelompok_usia": "anak_remaja",
  "z_bb_u": -0.55, "status_bb_u": "berat badan normal",
  "z_tb_u": -0.34, "status_tb_u": "normal",
  "imt": 14.87, "z_imt_u": -0.54, "status_imt_u": "gizi baik",
  "perlu_periksa": false
}
```

Contoh lengkap semua endpoint ada di `api.http` (ekstensi VS Code REST Client), dan semua endpoint
bisa dicoba langsung dari browser di https://jejaktumbuh.stei.fun/api/docs/ (spesifikasi OpenAPI:
`gateway/docs/openapi.yaml`).

## Sumber data

| Data | Sumber |
|---|---|
| Tabel LMS 0-60 bulan (`who_lms.js`) | WHO Child Growth Standards 2006, diambil dari paket Python pygrowup (salinan tabel resmi WHO) |
| Tabel LMS 61-228 bulan (`who_lms_5_19.js`) | WHO Growth Reference 2007, file expanded tables (.xlsx) yang diunduh dari situs WHO, https://www.who.int/tools/growth-reference-data-for-5to19-years |
| Kategori status gizi | Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak, https://www.peraturan.go.id/files/bn7-2020.pdf |
| Isi artikel | Setiap artikel mencantumkan sumbernya di field `source` (Permenkes 2/2020, Permenkes 41/2014 tentang Pedoman Gizi Seimbang, fact sheet dan pedoman WHO, serta pedoman American Academy of Pediatric Dentistry) |
| Fasilitas kesehatan | 12 fasilitas di Kota Bandung yang dikumpulkan tim (`recommendation-service/data/facilities.json`). Jadwal dan nomor telepon dapat berubah, jadi sebaiknya dikonfirmasi ke fasilitas |

Perhitungan diuji dengan contoh dari dokumen perhitungan WHO dan nilai kolom SD tabel WHO:

```bash
node --test growth-service/tests/growth.test.js
```

## Menjalankan

Alur lengkap 4 tier (development, testing, staging di VM, production di STB) dan cara cek
kualitas kode dengan SonarQube for IDE ada di [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
Uji beban (k6) dan proyeksi kapasitas (Poisson dan Erlang C) ada di
[scripts/loadtest/README.md](scripts/loadtest/README.md).

```bash
git clone https://github.com/tiarakumawar/jejaktumbuh-backend.git
cd jejaktumbuh-backend
cp .env.example .env                          # isi TUNNEL_TOKEN
docker compose --profile tunnel up -d --build # koleksi, akun demo, artikel, dan fasilitas dibuat otomatis
docker compose --profile tunnel ps
```

Service `tunnel` hanya ikut berjalan bila memakai `--profile tunnel`. Tanpa flag itu, API hanya bisa
diakses dari jaringan lokal (`http://IP_SERVER:8081/api`).

Memperbarui server setelah ada perubahan di GitHub memakai `scripts/deploy.sh`. Urutannya sama
untuk staging (WSL2 di laptop) dan STB: cadangkan database, `git pull`, cek file compose,
`docker compose up -d --build`, restart PocketBase yang folder `pb_migrations`/`pb_hooks`-nya
berubah (supaya migrasi baru dijalankan), tunggu PocketBase sehat, buat ulang gateway supaya
`nginx.conf` terbaru terbaca, `nginx -t`, tunggu sampai `/api/health`, artikel, dan pengukuran
membalas 200, lalu catat versinya.
Tunnel hanya dinyalakan di production. Setiap perubahan selalu di-deploy ke staging dulu.

```bash
git pull && bash scripts/deploy.sh staging      # staging (tanpa tunnel)
git pull && bash scripts/deploy.sh production   # STB (dengan tunnel, butuh .env berisi TUNNEL_TOKEN)
bash scripts/deploy.sh production rollback      # kembali ke versi berhasil sebelumnya
bash scripts/deploy.sh production riwayat       # daftar versi yang pernah di-deploy
bash scripts/deploy.sh production --restart     # paksa restart kedua PocketBase (= FORCE_RESTART=1)
bash scripts/backup.sh                          # cadangan database manual (backups/)
bash scripts/backup.sh pulihkan backups/NAMA.tar.gz
```

Kalau gagal, lihat log dengan `docker compose logs --tail=80 growth-service recommendation-service gateway`.

**CI:** setiap push dan pull request menjalankan `.github/workflows/ci.yml`: tes perhitungan
(`node --test`), `docker compose config` (dengan dan tanpa tunnel), `nginx -t` memakai image
gateway yang sama, dan `shellcheck` untuk skrip deploy dan backup. Deploy hanya dilakukan kalau CI hijau.

Migrasi baru di `pb_migrations/` dijalankan otomatis saat container PocketBase dinyalakan ulang.

Akun admin dashboard (opsional, hanya dari jaringan lokal):

```bash
docker compose exec growth-service pocketbase superuser upsert admin@jejaktumbuh.id PasswordKuat123 --dir=/pb_data
docker compose exec recommendation-service pocketbase superuser upsert admin@jejaktumbuh.id PasswordKuat123 --dir=/pb_data
```

> Jangan commit `.env` atau `TUNNEL_TOKEN` ke GitHub.
