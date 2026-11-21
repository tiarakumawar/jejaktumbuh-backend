# JejakTumbuh API: Microservice Pemantauan Tumbuh Kembang Anak

Backend sistem **JejakTumbuh** (Tugas Besar TST x PAWM 2026, tema Health & Wellbeing).
Membantu orang tua mencatat berat dan tinggi badan anak, mendapatkan status gizi otomatis
berdasarkan standar WHO, serta menemukan fasilitas kesehatan dan artikel terkait gizi,
tumbuh kembang, dan kesehatan gigi anak.

- **URL publik:** `https://jejaktumbuh.stei.fun/api` (ganti sesuai subdomain kelompok)
- **Server:** STB HG680-P (Armbian), Docker Compose, Cloudflare Tunnel

## Arsitektur

```
 Aplikasi mobile / Postman / kelompok lain
            │ HTTPS
            ▼
   Cloudflare Tunnel (container "tunnel", tanpa membuka port router)
            │ http://gateway:80
            ▼
   ┌──────────────┐  /api/auth/...      ┌────────────────────────┐
   │   gateway    │  /api/children      │ growth-service         │ → SQLite (volume growth_data)
   │   (Nginx)    │ ──────────────────► │ PocketBase + hook      │
   │              │  /api/measurements  │ perhitungan z-score    │
   │              │                     └────────────────────────┘
   │              │  /api/facilities    ┌────────────────────────┐
   │              │ ──────────────────► │ recommendation-service │ → SQLite (volume recommendation_data)
   └──────────────┘  /api/articles      │ PocketBase             │
                                        └────────────────────────┘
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

Contoh lengkap ada di `api.http` (ekstensi VS Code REST Client).

## Menjalankan

```bash
git clone https://github.com/USERNAME/jejaktumbuh-backend.git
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
