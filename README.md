# JejakTumbuh API: Microservice Pemantauan Tumbuh Kembang Anak

Backend sistem **JejakTumbuh** (Tugas Besar TST x PAWM 2026, tema Health & Wellbeing).
Membantu orang tua mencatat berat dan tinggi badan anak, mendapatkan status gizi otomatis
berdasarkan standar WHO, serta menemukan fasilitas kesehatan dan artikel terkait gizi,
tumbuh kembang, dan kesehatan gigi anak.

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
   |       --> growth-service (PocketBase + hook z-score)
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

Setiap service punya database sendiri (database per service). Status gizi dihitung di
growth-service dengan metode LMS dari WHO Child Growth Standards (0 sampai 60 bulan) dan
kategori Permenkes RI No. 2 Tahun 2020.

## Daftar endpoint

| Method | Endpoint | Login | Keterangan |
|---|---|---|---|
| GET | `/api/health` | - | cek gateway |
| GET | `/api/articles` | - | daftar artikel; filter: `?filter=category='gigi'` (gizi, tumbuh_kembang, gigi) |
| GET | `/api/articles/:id` | - | detail artikel |
| GET | `/api/facilities` | - | daftar fasilitas; filter: `?filter=type='puskesmas'` |
| GET | `/api/facilities/:id` | - | detail fasilitas |
| POST | `/api/auth/records` | - | daftar akun `{ name, email, password, passwordConfirm }` |
| POST | `/api/auth/auth-with-password` | - | login `{ identity, password }` → `{ token, record }` |
| GET | `/api/children` | Bearer | daftar anak milik akun yang login |
| POST | `/api/children` | Bearer | `{ name, birth_date, sex: "L" atau "P" }` |
| PATCH / DELETE | `/api/children/:id` | Bearer | ubah atau hapus profil anak sendiri |
| GET | `/api/measurements?filter=child='ID'` | Bearer | riwayat pengukuran anak |
| POST | `/api/measurements` | Bearer | `{ child, measured_at, weight_kg, height_cm }` → hasil berisi `age_months`, `z_bb_u`, `z_tb_u`, `status_bb_u`, `status_tb_u`, `perlu_periksa` |

**Hak akses:** artikel dan fasilitas boleh dibaca siapa saja, tetapi hanya admin yang bisa
menambah. Profil anak dan pengukuran hanya bisa dilihat dan diubah oleh orang tua pemiliknya.

**Validasi:** berat 1 sampai 50 kg, tinggi 40 sampai 150 cm, tanggal pengukuran tidak boleh di
masa depan atau sebelum tanggal lahir. Pelanggaran dibalas `400 Bad Request`.

## Cara mendapatkan akses

1. Endpoint artikel dan fasilitas bisa langsung dipanggil tanpa login.
2. Untuk endpoint anak dan pengukuran, daftar akun lewat `POST /api/auth/records`, lalu login
   lewat `POST /api/auth/auth-with-password`. Hasil login berisi `token`.
3. Kirim token di header setiap request: `Authorization: Bearer <token>`.

Akun demo untuk pengujian:

| Email | Password |
|---|---|
| demo@jejaktumbuh.id | demo12345 |

## Contoh request

```bash
# Login
curl -X POST https://jejaktumbuh.stei.fun/api/auth/auth-with-password \
  -H "Content-Type: application/json" \
  -d '{"identity":"demo@jejaktumbuh.id","password":"demo12345"}'

# Tambah pengukuran
curl -X POST https://jejaktumbuh.stei.fun/api/measurements \
  -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" \
  -d '{"child":"ID_ANAK","measured_at":"2026-11-01 00:00:00.000Z","weight_kg":9.2,"height_cm":80.5}'
```

Contoh hasil `POST /api/measurements` (status gizi dihitung otomatis oleh server):

```json
{
  "child": "t7dc90rjr6f0u5c",
  "measured_at": "2026-11-01 00:00:00.000Z",
  "weight_kg": 9.2,
  "height_cm": 80.5,
  "age_months": 23,
  "z_bb_u": -2.3,
  "z_tb_u": -2.15,
  "status_bb_u": "berat badan kurang",
  "status_tb_u": "pendek",
  "perlu_periksa": true
}
```

Contoh lengkap semua endpoint ada di `api.http` (ekstensi VS Code REST Client), dan semua endpoint
bisa dicoba langsung dari browser di https://jejaktumbuh.stei.fun/api/docs/ (spesifikasi OpenAPI:
`gateway/docs/openapi.yaml`).

## Menjalankan

```bash
git clone https://github.com/tiarakumawar/jejaktumbuh-backend.git
cd jejaktumbuh-backend
cp .env.example .env              # isi TUNNEL_TOKEN
docker compose up -d --build      # koleksi dan data contoh dibuat otomatis
docker compose --profile tunnel up -d
docker compose ps
```

Akun admin dashboard (opsional, hanya dari jaringan lokal):

```bash
docker compose exec growth-service pocketbase superuser upsert admin@jejaktumbuh.id PasswordKuat123 --dir=/pb_data
docker compose exec recommendation-service pocketbase superuser upsert admin@jejaktumbuh.id PasswordKuat123 --dir=/pb_data
```

> Data fasilitas kesehatan adalah data contoh (fiktif) untuk pengujian.
> Jangan commit `.env` atau `TUNNEL_TOKEN` ke GitHub.
