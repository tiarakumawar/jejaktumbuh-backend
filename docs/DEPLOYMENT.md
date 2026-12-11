# Panduan Deployment JejakTumbuh (4 tier)

Kode tidak pernah dikirim langsung dari laptop ke STB. Setiap perubahan harus lolos pemeriksaan
di setiap tier secara berurutan:

```
 1. Development (laptop)          tulis kode, SonarQube for IDE, node --test, Expo Go
        |  git push
        v
    GitHub Actions (CI)            tes otomatis, docker compose config, nginx -t, shellcheck
        |  CI hijau
        v
 2. Testing  (WSL2 di laptop)      bash scripts/deploy.sh staging, uji fungsi (curl) dan uji beban
        |  semua uji lolos
        v
 3. Staging  (WSL2 di laptop)      salinan production tanpa tunnel, dicoba dari aplikasi di HP
        |  disetujui
        v
 4. Production (STB)               bash scripts/deploy.sh production, https://jejaktumbuh.stei.fun
                                   (otomatis backup sebelum deploy; bisa rollback ke versi sebelumnya)
```

| Tier | Tempat | Isi | Alamat API |
|---|---|---|---|
| Development | laptop (Windows) | kode backend dan aplikasi, tes Node, SonarQube for IDE, Expo Go | memakai API staging atau production |
| Testing | WSL2 Ubuntu 24.04 (`~/jejaktumbuh-backend`) | stack Docker lengkap, diuji dengan curl dan uji beban | `http://localhost:8081/api` (dari Windows) |
| Staging | WSL2 Ubuntu 24.04 (`~/jejaktumbuh-backend`) | stack yang sudah lolos testing, dicoba dari aplikasi seperti pengguna asli | `http://IP_LAPTOP:8082/api` (dari HP, lewat portproxy); alamat publik staging di Swagger: `https://staging-jejaktumbuh.stei.fun/api` |
| Production | STB (Armbian, `/root/jejaktumbuh-backend`) | stack yang sama ditambah Cloudflare Tunnel | `https://jejaktumbuh.stei.fun/api` |

Testing dan staging memakai instalasi WSL2 yang sama di laptop. Bedanya ada pada tahapnya: pada
tahap testing staging diuji otomatis (curl dan uji beban); setelah lolos, staging yang sama dicoba
dari aplikasi di HP.

Skrip `scripts/deploy.sh` menjalankan urutan yang sama di staging dan STB (lihat bagian
"Apa yang dilakukan deploy.sh"). Satu-satunya beda: tunnel hanya dinyalakan di production.
Setiap perubahan kode backend selalu di-deploy ke staging dulu, baru ke production.

---

## Tier 1: Development (laptop)

Backend:

```powershell
cd C:\Users\gisel\Documents\jejaktumbuh\jejaktumbuh-backend
node --test growth-service/tests/growth.test.js growth-service/tests/aturan.test.js growth-service/tests/jajan.test.js growth-service/tests/slot.test.js growth-service/tests/jadwal_wajib.test.js growth-service/tests/panduan_ukur.test.js   # harus 0 fail
```

Aplikasi:

```powershell
cd C:\Users\gisel\Documents\jejaktumbuh\jejaktumbuh-app
npx expo start -c        # scan QR dengan Expo Go
```

Sebelum push, jalankan cek kualitas kode (bagian "Cek kualitas kode" di bawah).
Setelah push, buka tab **Actions** di GitHub. Lanjut ke tier berikutnya hanya kalau CI hijau.

---

### Uji cepat growth-service tanpa Docker

Untuk mencoba hook, migrasi, aturan akses, dan ringkasan jajan tanpa menyalakan stack Docker,
growth-service bisa dijalankan dengan binary PocketBase 0.40.5 langsung dari folder repo. Binary dan
datanya disimpan di `.pb-lokal/` (di-gitignore, tidak di-commit).

```bash
mkdir -p .pb-lokal && cd .pb-lokal
# unduh pocketbase_0.40.5_<os>_<arch>.zip dari https://github.com/pocketbase/pocketbase/releases/tag/v0.40.5
# cocokkan sha256 dengan checksums.txt di halaman rilis, lalu ekstrak "pocketbase" ke .pb-lokal/bin
cd ..
.pb-lokal/bin/pocketbase superuser upsert admin@lokal.test PASSWORD_LOKAL --dir=.pb-lokal/data-growth \
  --migrationsDir=growth-service/pb_migrations
REKOMENDASI_URL=http://127.0.0.1:8091 .pb-lokal/bin/pocketbase serve --http=127.0.0.1:8090 \
  --dir=.pb-lokal/data-growth --hooksDir=growth-service/pb_hooks --migrationsDir=growth-service/pb_migrations
```

Lalu panggil langsung, misalnya `http://127.0.0.1:8090/api/collections/children/records` dan
`http://127.0.0.1:8090/api/snack-summary?child=ID`. Hal yang dijaga gateway (401 tanpa token, API
key mitra, rate limit, lokasi endpoint) tidak ikut teruji dengan cara ini; ujinya lewat staging.

Catatan:
- recommendation-service tidak bisa dijalankan dengan cara ini tanpa Docker, karena migrasinya
  membaca data fasilitas dari path `/pb_seed` yang hanya ada di container. Jalankan recommendation-service
  dari Docker dan arahkan `REKOMENDASI_URL` ke port-nya.
- Di Windows dengan Smart App Control atau kebijakan Application Control aktif, `pocketbase.exe`
  (tidak bertanda tangan) diblokir. Jalankan binary Linux di WSL.

## Tier 2 dan 3: Testing dan Staging (WSL2 di laptop)

Staging berjalan di **WSL2 (Ubuntu 24.04)** di laptop Windows 11. Isinya stack Docker yang sama
persis dengan STB, hanya tanpa tunnel. WSL2 meneruskan port ke Windows, jadi dari Windows API
staging bisa dibuka di `http://localhost:8081/api`.

Testing dan staging memakai instalasi WSL yang sama. Pada tahap testing, staging diuji otomatis
(curl dan uji beban); setelah lolos, staging yang sama dicoba dari aplikasi seperti pengguna asli.

### Persiapan sekali saja

PowerShell sebagai Administrator:

```powershell
wsl --install -d Ubuntu-24.04
```

Buka **Ubuntu 24.04** dari menu Start, buat user, lalu:

```bash
sudo apt update && sudo apt install -y git curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit
```

Tutup jendela Ubuntu, jalankan `wsl --shutdown` di PowerShell, buka Ubuntu lagi supaya grup
docker aktif. Lalu clone dan deploy:

```bash
cd ~
git clone https://github.com/tiarakumawar/jejaktumbuh-backend.git
cd jejaktumbuh-backend
bash scripts/deploy.sh staging
```

Skrip berakhir dengan `SELESAI: deploy staging berhasil`. Staging tidak butuh `.env` karena tunnel
tidak dinyalakan. Database staging terpisah dari STB; akun demo, artikel, dan 12 fasilitas dibuat
otomatis oleh migrasi.

### Memperbarui staging setiap ada perubahan kode

Setiap kali kode backend berubah dan sudah di-push (CI hijau), staging di-deploy ulang **sebelum**
production. Di Ubuntu (WSL):

```bash
cd ~/jejaktumbuh-backend
git pull
bash scripts/deploy.sh staging
```

`git pull` di depan memastikan versi terbaru `deploy.sh` sendiri yang dijalankan.

### Tahap testing: uji dari Windows

```powershell
curl.exe http://localhost:8081/api/health
curl.exe "http://localhost:8081/api/articles?perPage=1"
curl.exe "http://localhost:8081/api/facilities?perPage=50"     # totalItems harus 12
```

Lalu jalankan seluruh request di `api.http` dengan `@baseUrl = http://localhost:8081/api`
dan uji beban di `scripts/loadtest/` (lihat README di folder tersebut). Hasil uji beban disimpan
di folder `hasil-uji/`.

Catatan: uji beban ke `localhost` tidak melewati jaringan sungguhan, dan CPU laptop lebih kuat
dari STB. Waktu respons staging karena itu lebih kecil dari production; anggap angka kapasitas
dari staging sebagai batas atas.

### Tahap staging: aplikasi diarahkan ke staging

Aplikasi di HP tidak bisa langsung membuka `localhost` laptop. Teruskan port Windows ke WSL
(PowerShell sebagai Administrator, sekali saja):

```powershell
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=8082 connectaddress=127.0.0.1 connectport=8081
New-NetFirewallRule -DisplayName "JejakTumbuh staging" -Direction Inbound -Protocol TCP -LocalPort 8082 -Action Allow
ipconfig     # catat IPv4 Wi-Fi laptop, misalnya 192.168.1.20 (IP_LAPTOP)
```

Di repo `jejaktumbuh-app`, ubah `.env`:

```
EXPO_PUBLIC_API_URL=http://IP_LAPTOP:8082/api
```

Lalu `npx expo start -c` dan coba aplikasi di HP (HP harus di jaringan yang sama dengan laptop).
Setelah selesai, kembalikan ke `EXPO_PUBLIC_API_URL=https://jejaktumbuh.stei.fun/api`.
APK yang dikumpulkan selalu memakai URL production (HTTPS). Hapus penerusan port kalau sudah
tidak dipakai:

```powershell
netsh interface portproxy delete v4tov4 listenaddress=0.0.0.0 listenport=8082
Remove-NetFirewallRule -DisplayName "JejakTumbuh staging"
```

Kalau HP tetap tidak bisa membuka `http://IP_LAPTOP:8082/api/health`, biasanya jaringan WiFi
memblokir koneksi antarperangkat. Pakai hotspot HP untuk laptop dan HP sekaligus.

### Perintah WSL lain

```powershell
wsl -l -v                  # status Ubuntu (Running / Stopped)
wsl --shutdown             # matikan WSL (container ikut berhenti)
wsl -d Ubuntu-24.04        # nyalakan lagi; container ikut hidup (restart: unless-stopped)
```

Kalau ingin staging di VM terpisah (misalnya Multipass), langkah di dalam VM sama persis dengan
langkah di Ubuntu di atas; alamat API menjadi `http://IP_VM:8081/api`.

---

## Tier 4: Production (STB)

Hanya dijalankan setelah testing dan staging lolos. Masuk ke STB sebagai root:

```bash
ssh root@IP_STB
cd /root/jejaktumbuh-backend
git pull
bash scripts/deploy.sh production
```

`.env` berisi `TUNNEL_TOKEN` sudah ada di STB dan tidak boleh di-commit. Begitu juga
`gateway/mitra/api-keys.conf` (daftar API key mitra, lihat bagian "API key kelompok mitra").

Deploy pertama yang memuat migrasi `1796600700_id_tetap_fasilitas.js` mengganti ID 12 fasilitas di
production menjadi ID tetap (misalnya `fspkmdago000001`), sama dengan staging. Migrasi
`1796600800_peran_pengguna.js` membuat akun demo petugas dan dokter (lihat bagian "Peran dan akun").

Cek dari laptop:

```powershell
curl.exe https://jejaktumbuh.stei.fun/api/health
```

Aturan production:
- Jangan mengubah file langsung di STB (misalnya lewat `nano` atau `scp`). Semua perubahan
  lewat commit, CI, dan staging dulu.
- Kalau versi baru bermasalah, lakukan rollback (bagian di bawah), lalu perbaiki atau revert
  commit-nya di laptop, push, tunggu CI hijau, uji di staging, dan deploy lagi.
- STB juga menjalankan KatalogKu, jadi uji beban ke STB maksimal skenario 10 pengguna.

---

## Apa yang dilakukan deploy.sh

```
bash scripts/deploy.sh staging|production [--restart]
  1. cadangkan database (scripts/backup.sh)          -> backups/jejaktumbuh-<waktu>-<commit>.tar.gz
  2. git pull --ff-only (kembali ke main dulu kalau sebelumnya rollback)
  3. docker compose config
  4. docker compose up -d --build
     (healthcheck di docker-compose.yml: gateway baru dinyalakan setelah kedua PocketBase sehat)
     restart PocketBase yang pb_migrations/pb_hooks-nya berubah (atau keduanya dengan --restart)
     tunggu kedua PocketBase sehat; kalau tidak sehat -> GAGAL, gateway lama dibiarkan
     buat ulang gateway, nginx -t, tag image dengan commit
  5. tunggu health, articles, dan measurements membalas 200 (maks. 120 detik)
  6. tampilkan hasil cek (dan log error/migrasi service yang di-restart), 7. docker compose ps
  -> kalau berhasil, versi dicatat di .deploy/riwayat-<tier>.log
  -> kalau gagal, ditampilkan perintah rollback, nama file cadangan, dan cara membatalkan data
```

### Restart PocketBase saat migrasi atau hook berubah

PocketBase menjalankan migrasi baru hanya saat menyala. Hook dan migrasi dipasang dari folder repo,
bukan dari image, jadi setelah `git pull` image biasanya tidak berubah dan `docker compose up -d`
tidak me-restart container PocketBase. Akibatnya migrasi baru tidak jalan. Ini terjadi di STB.
(Di staging WSL kebetulan tidak terlihat, karena di sana setiap build menghasilkan ID image baru
sehingga container selalu dibuat ulang.)

Karena itu `deploy.sh` membandingkan commit yang terpasang dengan commit baru:

```bash
git diff --name-only <versi-terpasang> <versi-baru> -- growth-service/pb_migrations growth-service/pb_hooks
git diff --name-only <versi-terpasang> <versi-baru> -- recommendation-service/pb_migrations recommendation-service/pb_hooks
```

Hanya service yang foldernya berubah yang di-restart, setelah cadangan dibuat. Outputnya contohnya:

```
Perubahan migrasi/hook (640aa2d -> 7c1d2e3):
  growth-service: tidak di-restart (pb_migrations dan pb_hooks tidak berubah)
  recommendation-service: RESTART, berubah: recommendation-service/pb_migrations/1796600600_jadwal_fasilitas.js
```

Versi terpasang diambil dari riwayat deploy. Kode yang ada di folder saat skrip mulai juga ikut
dibandingkan, supaya `git pull` manual sebelum deploy, atau rollback setelah deploy gagal, tetap
terdeteksi.

Memaksa restart kedua PocketBase walaupun tidak ada perubahan (misalnya setelah mengubah data di
`recommendation-service/data/` yang dibaca migrasi, atau untuk memastikan semua migrasi sudah jalan):

```bash
bash scripts/deploy.sh production --restart
FORCE_RESTART=1 bash scripts/deploy.sh production     # sama saja
```

Setelah restart, `deploy.sh` menunggu kedua PocketBase sehat (dicek dari dalam container) dalam
batas waktu yang sama (`BATAS_TUNGGU`, bawaan 120 detik), baru gateway dibuat ulang. Urutan ini
penting: Nginx membaca alamat IP service hanya saat menyala. Kalau migrasi gagal, PocketBase tidak
mau menyala; `deploy.sh` menampilkan baris log `failed to apply migration ...`, pesan GAGAL, dan
perintah rollback, tanpa mengganti gateway yang masih jalan. Migrasi yang gagal dibatalkan PocketBase
seluruhnya dan tidak tercatat.

### Tag versi

Setiap deploy yang berhasil dicatat beserta commit-nya, dan image PocketBase diberi tag commit:

```bash
bash scripts/deploy.sh production riwayat
# 2026-12-08T14:19:19+0700 deploy 3e42aa6 backups/jejaktumbuh-20261208-141919-caef634.tar.gz Tambah cache ...
docker image ls 'jejaktumbuh-*'
# jejaktumbuh-growth-service   3e42aa6   ...
```

Kolomnya: waktu, aksi (deploy/rollback), commit yang terpasang, cadangan yang dibuat sebelum
deploy itu, dan judul commit. Hook, migrasi, dan `nginx.conf` dipasang dari folder repo, bukan
dari image, jadi versi aplikasi ditentukan oleh commit git; tag image hanya penanda.

### Rollback

```bash
bash scripts/deploy.sh production rollback            # ke versi berhasil sebelumnya (dari riwayat)
bash scripts/deploy.sh production rollback a1b2c3d    # ke commit tertentu (lihat git log --oneline)
```

Rollback membuat cadangan dulu, memindahkan kode ke commit tujuan (detached HEAD), lalu menjalankan
langkah 3 sampai 7 yang sama. Hal yang perlu diingat:

- Rollback hanya mengembalikan **kode**. Kalau versi baru sempat menjalankan migrasi yang mengubah
  data atau struktur tabel, batalkan migrasinya **sebelum** rollback (selagi file migrasinya masih
  ada dan service masih jalan):
  `docker compose exec SERVICE pocketbase migrate down 1 --dir=/pb_data --migrationsDir=/pb_migrations`,
  atau pulihkan cadangan yang dibuat sebelum deploy itu (kolom keempat di riwayat):
  `bash scripts/backup.sh pulihkan backups/NAMA.tar.gz`.
- Service yang folder migrasi/hook-nya berbeda antara versi sekarang dan versi tujuan ikut
  di-restart, sama seperti deploy biasa.
- Setelah rollback, perbaiki atau revert commit yang bermasalah di `main` dulu. Deploy biasa
  berikutnya otomatis kembali ke `main` lalu `git pull`.
- Kalau rollback ke commit yang lebih lama dari fitur rollback ini (sebelum `scripts/backup.sh`
  ada), `deploy.sh` di commit itu belum mengenal rollback. Sebelum deploy biasa berikutnya,
  jalankan dulu `git checkout main`.

---

## Cadangan database (backup)

`scripts/backup.sh` mengemas kedua volume PocketBase (`growth_data` dan `recommendation_data`)
menjadi satu file di `backups/`. Selama pengemasan (beberapa detik) kedua PocketBase di-pause,
jadi tidak ada tulisan baru ke SQLite; request yang datang saat itu hanya tertunda, tidak gagal.
`deploy.sh` memanggilnya otomatis sebelum setiap deploy dan rollback.

```bash
bash scripts/backup.sh                                   # buat cadangan sekarang
bash scripts/backup.sh daftar                            # lihat cadangan
bash scripts/backup.sh pulihkan backups/NAMA.tar.gz      # kembalikan (minta ketik YA)
SIMPAN=14 bash scripts/backup.sh                         # simpan 14 cadangan terbaru (bawaan 7)
```

`pulihkan` mencadangkan keadaan sekarang dulu, menghentikan kedua PocketBase, mengganti isi
volume dengan isi file, lalu menyalakannya lagi dan mengecek `/api/articles`.

Cadangan di STB ikut hilang kalau kartu memorinya rusak, jadi salin juga ke laptop sesekali
(PowerShell):

```powershell
scp root@IP_STB:/root/jejaktumbuh-backend/backups/*.tar.gz .
```

Cadangan harian otomatis (opsional, di STB): `crontab -e`, tambahkan

```
30 2 * * * cd /root/jejaktumbuh-backend && bash scripts/backup.sh >> backups/cron.log 2>&1
```

---

## Cache di gateway

`GET /api/articles`, `GET /api/facilities`, dan `GET /api/panduan-ukur` di-cache 30 detik oleh Nginx (`proxy_cache` di
`gateway/nginx.conf`). Request yang sama dalam 30 detik dijawab gateway tanpa menyentuh PocketBase,
sehingga beban CPU dan memori STB berkurang untuk data yang paling sering dibaca.

| Aturan | Alasan |
|---|---|
| Hanya articles, facilities, dan panduan ukur | publik, hanya baca, jarang berubah. Slot, daftar dokter, dan layanan fasilitas tidak di-cache karena sisa kuota harus selalu terbaru |
| Berlaku 30 detik | perubahan oleh admin tetap cepat terlihat |
| Kunci = URL lengkap + header Origin | PocketBase hanya mengirim header CORS kalau ada Origin; tanpa ini respons dari aplikasi HP bisa tersaji ke browser tanpa CORS |
| Request dengan `Authorization` tidak memakai cache | aman kalau suatu saat ada data per pengguna |
| Salinan lama tetap dipakai kalau PocketBase error atau restart | aplikasi tetap bisa menampilkan artikel saat service sedang dinyalakan ulang |

Cara mengecek: header `X-Cache-Status` bernilai `MISS` pada request pertama, lalu `HIT`.

```bash
curl -s -o /dev/null -D - "http://localhost:8081/api/articles?perPage=1" | grep -i x-cache
```

Pembatas request (10 request/detik per IP) tetap berlaku juga untuk respons dari cache.

---

## Healthcheck container

`docker-compose.yml` memasang healthcheck untuk ketiga container (batas memori dan CPU tidak diubah):

| Container | Cek | Interval |
|---|---|---|
| growth-service, recommendation-service | `wget` ke `http://127.0.0.1:8090/api/health` di dalam container | 15 detik, gagal 5 kali = unhealthy, masa awal 30 detik untuk migrasi |
| gateway | `wget` ke `http://127.0.0.1/api/health` (dijawab Nginx sendiri) | 15 detik, gagal 3 kali = unhealthy |

Gateway memakai `depends_on: condition: service_healthy`, jadi saat `docker compose up` gateway baru
dinyalakan setelah kedua PocketBase sehat; tunnel baru dinyalakan setelah gateway sehat. Statusnya
terlihat di kolom STATUS `docker compose ps` (`healthy`, `starting`, atau `unhealthy`).

---

## API key kelompok mitra

Endpoint publik (`/api/health`, artikel, fasilitas, layanan fasilitas) tetap bisa dipakai tanpa key,
dengan batas per IP seperti biasa. Kelompok lain yang ingin jatah sendiri dan tercatat di log
meminta API key ke tim JejakTumbuh, lalu mengirim header `X-API-Key` di setiap request.
Aplikasi JejakTumbuh sendiri tidak memakai key ini.

| Request | Perlakuan gateway |
|---|---|
| tanpa `X-API-Key` | dilayani biasa, batas 10 request/detik per IP (antrean 20) |
| `X-API-Key` terdaftar | batas sendiri per key: 20 request/detik (antrean 40), tidak memakai jatah IP; nama kelompok dicatat di log akses (`mitra="NamaKelompok"`) |
| `X-API-Key` tidak terdaftar atau sudah dicabut | langsung dibalas `401` oleh gateway, tidak diteruskan ke PocketBase |

Respons key tidak valid:

```json
{ "status": 401, "message": "API key tidak valid. Hubungi tim JejakTumbuh untuk mendapatkan key, atau panggil endpoint publik tanpa header X-API-Key." }
```

Daftar key ada di `gateway/mitra/api-keys.conf` di server (STB atau staging). File ini **tidak
di-commit** (ada di `.gitignore`); contohnya `gateway/mitra/api-keys.conf.example`. Formatnya satu
baris per kelompok:

```
"KEY_ACAK" "NamaKelompok";
```

**Memberi key** (di STB, sebagai root, dari `/root/jejaktumbuh-backend`):

```bash
cp -n gateway/mitra/api-keys.conf.example gateway/mitra/api-keys.conf   # sekali saja, lalu hapus baris contohnya
openssl rand -hex 24                                                   # buat key acak
nano gateway/mitra/api-keys.conf                                       # tambah baris "KEY" "NamaKelompok";
docker compose exec gateway nginx -t && docker compose exec gateway nginx -s reload
```

Kirim key ke kelompok mitra lewat jalur pribadi (bukan grup umum atau repo).

**Mencabut key:** hapus baris kelompok itu dari `gateway/mitra/api-keys.conf`, lalu jalankan
`docker compose exec gateway nginx -s reload`. Request berikutnya dengan key itu langsung dibalas
`401`; tidak perlu restart container.

**Melihat pemakaian per kelompok:**

```bash
docker compose logs gateway | grep 'mitra="NamaKelompok"' | tail
```

Catatan: `api-keys.conf` tidak ikut `scripts/backup.sh` (yang dicadangkan hanya database), jadi
simpan salinannya di tempat aman. Kalau file belum ada, gateway tetap berjalan dan semua request
yang membawa `X-API-Key` dibalas `401`. CI menjalankan `nginx -t` memakai salinan file contoh.

---

## Riwayat jajan dan batas anjuran

Collection `snack_logs` dan endpoint `GET /api/snack-summary` dibuat migrasi
`1796601400_riwayat_jajan.js` (lihat README, bagian "Riwayat jajan dari CekJajan"). Batas anjuran ada di
`growth-service/pb_hooks/batas_anjuran.js`:

| Sumber | Dipakai untuk |
|---|---|
| Permenkes RI No. 28 Tahun 2019 tentang AKG (Berita Negara 2019 No. 956), Lampiran I Tabel 1 dan 3 | energi, lemak total, dan natrium per kelompok usia dan jenis kelamin |
| WHO (2015) Guideline: Sugars intake for adults and children | batas gula: kurang dari 10% energi (dihitung dari energi AKG), mulai usia 2 tahun |

Mengubah angka di file itu hanya boleh dengan sumber resmi yang jelas; kalau tidak ada sumber untuk
suatu usia atau zat, nilainya `null` dan ringkasan tidak membandingkan zat itu.

---

## Peran dan akun

Ada empat aktor, semuanya role di `users` (mulai kontrak 1.5.0). Selain itu ada superuser
PocketBase yang masuk lewat dashboard (port 8191 untuk growth-service, hanya dari jaringan lokal;
gateway tidak membuka `/_/`) untuk pengelolaan teknis dan membuat akun admin.

| Aktor | Akun | Dibuat oleh |
|---|---|---|
| Admin | `users` dengan `role = admin` | superuser lewat dashboard (pendaftaran dengan role admin ditolak) |
| Orang tua | `users` dengan `role = orang_tua` | daftar sendiri lewat aplikasi |
| Petugas fasilitas kesehatan | `users` dengan `role = petugas` dan `facility_id` | daftar sendiri, lalu diverifikasi admin |
| Dokter (mandiri, tidak terikat fasilitas) | `users` dengan `role = dokter` dan profil dokter | daftar sendiri, lalu diverifikasi admin |

Orang tua langsung `status_akun = aktif`. Dokter dan petugas yang mendaftar lewat aplikasi berstatus
`menunggu_verifikasi`: mereka bisa login dan membaca profilnya, tetapi semua aksi peran ditolak `403`
("Akunmu masih menunggu verifikasi admin.") sampai admin memverifikasi.

### Cara admin memverifikasi akun dokter atau petugas

**Lewat API (akun admin, disarankan).** Login sebagai akun admin (contoh
`admin.demo@jejaktumbuh.id`), lalu:

```bash
TOKEN=...   # dari POST /api/auth/auth-with-password
curl -s "http://localhost:8081/api/admin/akun?status_akun=menunggu_verifikasi" -H "Authorization: Bearer $TOKEN"
curl -s -X PATCH http://localhost:8081/api/admin/akun/ID_AKUN -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"status_akun":"aktif"}'
curl -s -X PATCH http://localhost:8081/api/admin/akun/ID_AKUN -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"status_akun":"ditolak","alasan_penolakan":"Fasilitas tidak mengonfirmasi."}'
```

Membuat akun admin baru: dashboard, collection `users`, **New record**, isi email, kata sandi, nama,
`role = admin` (status kosong menjadi `aktif`). Akun admin tidak bisa mengubah status admin lain atau
dirinya sendiri; itu hanya lewat dashboard superuser.

**Lewat dashboard (superuser).**

1. Buka dashboard growth-service dari jaringan lokal server: `http://IP_SERVER:8191/_/` (staging di
   laptop: `http://localhost:8191/_/`). Dashboard tidak dibuka lewat gateway atau tunnel.
2. Login sebagai superuser. Kalau belum punya, buat dulu di server:
   `docker compose exec growth-service pocketbase superuser upsert EMAIL KATA_SANDI --dir=/pb_data`
   (jalankan sendiri di terminal, jangan simpan kata sandinya di repo).
3. Buka collection **users**, lalu saring akun yang menunggu dengan filter
   `status_akun = "menunggu_verifikasi"`.
4. Periksa datanya:
   - **Petugas**: `facility_id` harus fasilitas tempat ia benar-benar bertugas (cocokkan dengan
     `GET /api/facilities`, misalnya `fspkmdago000001` untuk UPTD Puskesmas Dago). Konfirmasi ke
     fasilitas itu di luar aplikasi, misalnya lewat telepon resmi fasilitas.
   - **Dokter**: periksa nama dan `spesialisasi`, lalu cek keabsahannya di luar aplikasi (misalnya
     surat tanda registrasi). `biaya_home_service` 0 berarti biaya belum dicantumkan.
5. Klik akunnya, lalu ubah `status_akun`:
   - **Setujui**: pilih `aktif`, lalu **Save changes**. `alasan_penolakan` dikosongkan otomatis.
   - **Tolak**: pilih `ditolak` dan **wajib** isi `alasan_penolakan` (misalnya "Fasilitas tidak
     mengonfirmasi bahwa Anda bertugas di sana."). Tanpa alasan, penyimpanan ditolak hook. Alasan ini
     ditampilkan ke pengguna setiap kali ia mencoba aksi peran.
6. Minta pengguna login ulang atau memuat ulang profil (`POST /api/auth/auth-refresh`) supaya
   aplikasi membaca status barunya.

Admin juga bisa membuat akun petugas atau dokter langsung: collection `users`, **New record**, isi
email, kata sandi, nama, `role`, dan `facility_id` (petugas). Kalau `status_akun` dikosongkan, akun
buatan admin langsung `aktif`. Hook menolak petugas tanpa fasilitas atau dengan ID yang tidak ada,
dan mengosongkan `facility_id` untuk dokter dan orang tua.

Pengguna sendiri tidak bisa mengubah `role`, `facility_id`, `status_akun`, atau `alasan_penolakan`
(edit profil ditolak `403`). Petugas yang pindah fasilitas perlu diubah admin.

### Pemicu cron jadwal wajib (khusus staging)

Cron `jadwal_wajib_bulanan` berjalan sendiri pukul 01:00 WIB. Untuk menguji tanpa menunggu, ada
route `POST /api/uji/jadwal-wajib?sekarang=ISO` yang **hanya terdaftar kalau variabel lingkungan
`JEJAK_UJI_CRON=1`** dan hanya bisa dipanggil superuser. Route ini tidak dibuka di gateway
(`location /` membalas 404), jadi hanya bisa dipanggil langsung ke port 8191 dari jaringan lokal.

```bash
# Staging saja; JANGAN isi JEJAK_UJI_CRON di STB/production
JEJAK_UJI_CRON=1 bash scripts/deploy.sh staging --restart
```

Deploy berikutnya tanpa variabel itu (bawaan `0` di `docker-compose.yml`) menonaktifkan route lagi.
Cek: `curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:8191/api/uji/jadwal-wajib`
harus `404`.

Matriks akses lengkap untuk keempat aktor ada di README (bagian "Matriks akses").

Akun demo (data contoh):

| Email | Kata sandi | Peran |
|---|---|---|
| demo@jejaktumbuh.id | demo12345 | orang_tua |
| petugas.dago@jejaktumbuh.id | petugas12345 | petugas UPTD Puskesmas Dago |
| dokter@jejaktumbuh.id | dokter12345 | dokter |
| dokter.kedua@jejaktumbuh.id | dokter12345 | dokter (contoh kedua, hanya konsultasi) |
| admin.demo@jejaktumbuh.id | admin12345 | admin (verifikasi akun dokter dan petugas) |

---

## Cek kualitas kode (SonarQube for IDE)

SonarQube for IDE (dulu bernama SonarLint) memeriksa kode langsung di VS Code: bug, celah
keamanan, dan code smell. Pemeriksaan dilakukan di tier development sebelum kode di-push.

### Memasang

1. Buka VS Code, tab **Extensions** (Ctrl+Shift+X).
2. Cari **SonarQube for IDE** dari penerbit **SonarSource**, klik **Install**.
   Versi terbaru sudah membawa Java sendiri, jadi tidak perlu memasang Java.
3. Buka folder `jejaktumbuh-backend` (lalu ulangi untuk `jejaktumbuh-app`) dengan
   **File, Open Folder**.

### Memakai

1. Buka file yang ingin diperiksa. Analisis berjalan otomatis setiap file dibuka atau disimpan.
   File yang penting diperiksa:
   - backend: `growth-service/pb_hooks/growth.js`, `handler.js`, `main.pb.js`, dan file di
     `growth-service/pb_migrations/` serta `recommendation-service/pb_migrations/`
   - aplikasi: `App.js`, `src/services/ApiService.js`, dan file di `src/screens/`
2. Buka panel **Problems** (Ctrl+Shift+M). Temuan SonarQube ditandai sumber `sonarqube`
   dan garis bawah berwarna di kode.
3. Klik temuan, lalu pilih **Show rule description** (ikon lampu atau klik kanan) untuk melihat
   penjelasan aturan dan contoh perbaikannya.
4. Perbaiki temuan berkategori Bug dan Vulnerability. Code smell diperbaiki kalau masuk akal;
   kalau sengaja dibiarkan (misalnya tabel data WHO yang panjang di `who_lms.js`), catat alasannya.
5. Simpan file, pastikan temuan hilang, jalankan `node --test`, lalu commit dan push.

### Screenshot yang perlu disimpan sebagai bukti

1. Halaman extension **SonarQube for IDE** yang sudah terpasang (terlihat nama dan versinya).
2. Panel **Problems** berisi temuan SonarQube pada satu file, sebelum diperbaiki.
3. Penjelasan aturan (rule description) untuk salah satu temuan.
4. Panel **Problems** pada file yang sama setelah diperbaiki (temuan berkurang atau nol).
5. Tab **Actions** di GitHub yang hijau untuk commit perbaikan tersebut, sebagai bukti kode
   naik tier setelah lolos pemeriksaan.

Catat juga di laporan: tanggal, nama file, jumlah temuan sebelum dan sesudah, dan temuan yang
sengaja dibiarkan beserta alasannya.
