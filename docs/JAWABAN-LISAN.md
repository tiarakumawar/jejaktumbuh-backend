# Persiapan Ujian Lisan JejakTumbuh (Backend)

Catatan jawaban singkat untuk pertanyaan yang mungkin muncul saat presentasi. Angka di sini
diambil dari uji di staging (WSL2 di laptop) tanggal 8 Desember 2026, commit `2e8423b`. **Semua
uji (curl dan uji beban) dijalankan setelah cache gateway dan pengecekan 401 aktif.** Uji beban
production di STB (1 dan 10 pengguna, lewat jaringan lokal) dijalankan di hari yang sama, dan
kapasitas keduanya sudah diukur: **826 pengguna aktif di STB, 1.568 di staging** (bagian 6).
Hasil lengkapnya ada di folder `hasil-uji/`.

---

## 1. Arsitektur

**Kenapa disebut microservice? Bukankah hanya PocketBase?**
Ada dua service yang terpisah: `growth-service` (akun orang tua, profil anak, pengukuran, dan
perhitungan status gizi) dan `recommendation-service` (artikel dan fasilitas kesehatan). Masing-
masing PocketBase berjalan di container sendiri dengan database SQLite sendiri (database per
service), batas memori 256 MB, dan 0,5 CPU. Kalau satu service mati, service lain tetap jalan.
Semua request masuk lewat satu pintu, yaitu gateway Nginx di `/api/...`.

**Fungsi gateway apa saja?**
Meneruskan path ke service yang benar, menyembunyikan dashboard admin PocketBase dari internet,
membatasi request per IP (10 request/detik, antrean 20, lebih dari itu 429), menyimpan cache
singkat untuk artikel dan fasilitas, serta menjawab `/api/health` dan 404 sendiri.

**Kenapa PocketBase?**
Satu file program yang ringan (cocok untuk STB ber-RAM kecil), sudah punya autentikasi, aturan
akses per baris (rule), REST API, dan migrasi. Logika khusus (z-score) ditulis sebagai hook
JavaScript yang berjalan di server.

**Bagaimana diakses dari internet tanpa membuka port router?**
Lewat Cloudflare Tunnel. Container `cloudflared` di STB membuka koneksi keluar ke Cloudflare,
lalu `https://jejaktumbuh.stei.fun` diteruskan ke gateway. HTTPS ditangani Cloudflare.

---

## 2. Perhitungan status gizi

**Bagaimana status gizi dihitung?**
Hook di `growth-service` berjalan setiap kali pengukuran dibuat atau diubah. Usia dihitung dalam
bulan, lalu z-score dihitung dengan metode LMS WHO: `z = ((X/M)^L - 1) / (L x S)`. Tabel L, M, S
dari WHO Child Growth Standards 2006 (0-60 bulan) dan WHO Growth Reference 2007 (61-228 bulan).
Kategorinya mengikuti Permenkes No. 2 Tahun 2020.

**Contoh nyata dari uji staging:** anak laki-laki 8 tahun (96 bulan), berat 25 kg, tinggi 128 cm.
IMT = 25 / 1,28² = **15,26**. Hasil server: z IMT/U = -0,33 (**gizi baik**), z BB/U = -0,12
(berat badan normal), z TB/U = 0,13 (normal), `perlu_periksa = false`.

**Kenapa dihitung di server, bukan di aplikasi?**
Supaya hasilnya sama untuk semua klien (aplikasi, Postman, kelompok lain), tidak bisa dimanipulasi
dari HP, dan kalau ada perbaikan rumus cukup diubah di satu tempat.

**Bagaimana memastikan rumusnya benar?**
Ada tes otomatis (`node --test`) yang membandingkan hasil dengan contoh di dokumen perhitungan WHO
dan kolom SD di tabel WHO. Tes ini dijalankan CI di GitHub setiap push.

---

## 3. Keamanan

**Bagaimana orang tua tidak bisa melihat data anak orang lain?**
Rule PocketBase: profil anak hanya bisa dibaca, diubah, dan dihapus oleh pemiliknya
(`parent = @request.auth.id`), dan pengukuran hanya untuk anak milik sendiri
(`child.parent = @request.auth.id`). Saat membuat profil anak, kolom `parent` diisi otomatis dari
akun yang login, jadi tidak bisa membuat profil atas nama orang lain.

**Apa yang terjadi kalau request tanpa token?**
Gateway memeriksa header `Authorization` untuk `/api/children` dan `/api/measurements`. Kalau
kosong, request langsung dibalas **401** `{"status":401,"message":"Login diperlukan."}` dengan header
CORS, untuk semua metode (GET, POST, PATCH, DELETE) kecuali `OPTIONS`. Request seperti ini tidak
pernah sampai ke PocketBase. Preflight `OPTIONS` dikecualikan karena browser tidak pernah mengirim
token di preflight; kalau ikut ditolak, aplikasi web tidak bisa login sama sekali.

Gateway hanya mengecek **ada atau tidaknya** token, bukan keabsahannya. Token palsu atau
kedaluwarsa tetap diteruskan, lalu PocketBase yang menyaringnya lewat rule: daftar dibalas kosong
dan create ditolak. Jadi data tetap aman di dua lapis. Endpoint `/api/auth/auth-refresh` tanpa
token tetap dibalas 401 oleh PocketBase sendiri.

**Kenapa dashboard admin tidak bisa dibuka dari internet?**
Gateway hanya meneruskan `/api/...`. Dashboard `/_/` hanya bisa dibuka dari jaringan lokal lewat
port 8191 dan 8192.

**CORS bagaimana?**
PocketBase mengirim header CORS untuk semua origin. Uji preflight `OPTIONS /api/measurements`
dibalas 204 dengan `Access-Control-Allow-Origin: *` serta metode dan header yang diizinkan
(authorization, content-type). Respons yang dibuat Nginx sendiri (health, 404, 429) diberi
header CORS yang sama.

---

## 4. Ketahanan terhadap lonjakan

**Apa yang terjadi kalau ada ratusan request sekaligus?**
Gateway membatasi 10 request/detik per IP. Kelebihan sampai 20 request ditampung di antrean,
lebih dari itu ditolak 429 dengan pesan JSON dan `Retry-After: 1`. Uji staging: 60 request
bersamaan dari satu IP menghasilkan 51 berhasil dan 9 ditolak 429 (jumlah persisnya bisa
bergeser sedikit tiap kali diuji, tergantung urutan request yang tiba). PocketBase tidak pernah
menerima lebih dari yang sanggup ia layani, jadi memori STB aman.

**Lewat Cloudflare, bukankah semua pengguna terlihat dari IP yang sama?**
Tidak. Gateway mengambil IP asli dari header `CF-Connecting-IP`, dan header itu hanya dipercaya
dari alamat privat (jaringan Docker), jadi tidak bisa dipalsukan dari internet.

**Untuk apa cache di gateway?**
Artikel dan fasilitas adalah data yang paling sering dibaca dan jarang berubah. Gateway menyimpan
respons GET-nya 30 detik, jadi request yang sama dijawab Nginx tanpa menyentuh PocketBase. Kunci
cache memuat header Origin karena PocketBase hanya mengirim header CORS kalau request membawa
Origin; tanpa itu respons yang tersimpan dari aplikasi HP bisa tersaji ke browser tanpa CORS.
Request yang membawa token tidak memakai cache. Kalau PocketBase sedang restart, salinan lama
tetap disajikan. Header `X-Cache-Status` menunjukkan `MISS` atau `HIT`.

---

## 5. Deployment

**Bagaimana kode sampai ke STB?**
Empat tier: development di laptop, lalu CI di GitHub (tes Node, `docker compose config`,
`nginx -t`, shellcheck), lalu testing dan staging di WSL2 di laptop (deploy, uji curl, uji beban,
coba dari aplikasi), baru production di STB. Perintah deploy-nya sama:
`bash scripts/deploy.sh staging` dan `bash scripts/deploy.sh production`. Bedanya hanya tunnel
yang dinyalakan di production. File di STB tidak pernah diubah langsung.

**Kalau versi baru rusak di production?**
`bash scripts/deploy.sh production rollback` mengembalikan kode ke versi terakhir yang berhasil
(diambil dari riwayat deploy), lalu menjalankan pengecekan yang sama. Setiap deploy yang berhasil
dicatat di `.deploy/riwayat-production.log` beserta commit-nya, dan image diberi tag commit.

**Bagaimana kalau datanya ikut rusak?**
Sebelum setiap deploy dan rollback, `deploy.sh` otomatis menjalankan `scripts/backup.sh` yang
mengemas kedua database ke `backups/`. Selama beberapa detik pengemasan, PocketBase di-pause
supaya SQLite tidak sedang ditulis; request hanya tertunda. Pemulihan:
`bash scripts/backup.sh pulihkan backups/NAMA.tar.gz` (minta konfirmasi, dan keadaan sekarang
dicadangkan dulu). Disimpan 7 cadangan terbaru, dan sesekali disalin ke laptop karena kartu
memori STB bisa rusak.

**Rollback di deploy.sh mengembalikan data juga?**
Tidak, rollback hanya mengembalikan kode ke commit sebelumnya. Perubahan data dari migrasi yang
sudah jalan tetap ada di database. Untuk mengembalikan data, ada dua cara: `pocketbase migrate down`
(menjalankan fungsi down migrasi terakhir), atau memulihkan backup otomatis yang dibuat
`deploy.sh` sebelum setiap deploy dan rollback. Kalau deploy gagal, `deploy.sh` menampilkan
kedua perintah itu beserta nama file backup-nya.

**Bug apa yang ditemukan lewat staging?**
`deploy.sh` tidak me-restart PocketBase, padahal PocketBase hanya menjalankan migrasi baru saat
menyala. Akibatnya migrasi baru tidak jalan di STB. Di staging bug ini tidak kelihatan, karena di
laptop setiap build menghasilkan image baru sehingga container selalu dibuat ulang. Perbaikannya:
`deploy.sh` sekarang otomatis me-restart service yang folder `pb_migrations` atau `pb_hooks`-nya
berubah (atau semua dengan `--restart`). Perbaikan ini diuji dulu di stack terpisah, termasuk
migrasi yang sengaja dibuat gagal, sebelum dipakai di staging dan production.

**Kenapa staging muncul peringatan TUNNEL_TOKEN?**
Staging sengaja tidak dibuka ke internet, jadi token Cloudflare Tunnel tidak diisi di sana.
Docker Compose tetap membaca seluruh `docker-compose.yml`, termasuk service tunnel, lalu
memperingatkan bahwa variabelnya kosong. Peringatan itu tidak berpengaruh, karena container tunnel
hanya dinyalakan di production.

---

## 6. Uji beban dan kapasitas

**Bagaimana uji bebannya?**
Memakai k6. Setiap pengguna virtual mengulang: baca artikel, cari fasilitas, catat pengukuran,
lalu jeda 1 detik. Data uji dicatat ke anak khusus "Uji Beban" yang dihapus di akhir, jadi akun
demo tetap bersih. Uji dijalankan selama 60 detik untuk 1, 10, dan 50 pengguna.

| Pengguna | Request | Request/detik | Rata-rata (ms) | p95 terburuk (ms) | 429 | Gagal |
|---|---|---|---|---|---|---|
| 1 | 183 | 2,99 | 5,1 | 15,6 | 0 | 0% |
| 10 | 1.773 | 29,23 | 6,0 | 22,2 | 0 | 0% |
| 50 | 8.892 | 142,37 | 5,4 | 25,4 | 0 | 0% |

Semua lulus batas (gagal < 1%, p95 < 2 detik). Dari 1 ke 50 pengguna, laju request naik hampir
50 kali lipat, sedangkan rata-rata waktu respons hanya naik dari 5,1 ms ke 5,4 ms. p95 terburuk
selalu dari `POST /api/measurements`, karena endpoint ini menulis ke database dan menghitung
z-score, dan tidak di-cache.

Waktu respons rata-rata per endpoint (ms):

| Endpoint | 1 pengguna | 10 pengguna | 50 pengguna |
|---|---|---|---|
| GET /api/articles (di-cache) | 3,8 | 4,1 | 4,8 |
| GET /api/facilities (di-cache) | 2,6 | 3,4 | 3,1 |
| POST /api/measurements | 8,8 | 10,5 | 8,3 |

**Apa pengaruh cache?**
Pada uji 50 pengguna sebelum cache dipasang, rata-rata articles 8,9 ms dan facilities 7,8 ms.
Setelah cache, keduanya 4,8 ms dan 3,1 ms, karena sebagian besar request dijawab Nginx tanpa
menyentuh PocketBase. Measurements tidak berubah (8,3 ms) karena memang tidak di-cache.

**Apa hubungannya dengan Poisson?**
Pengguna mengirim request secara acak dan saling bebas, jadi jumlah request yang datang per
detik dimodelkan sebagai distribusi Poisson. Kalau satu pengguna aktif rata-rata mengirim
0,1 request/detik (satu layar tiap 10 detik), maka 50 pengguna menghasilkan λ = 5 request/detik.
Dari tabel Poisson, peluang lebih dari 10 request datang dalam satu detik hanya 1,37%, dan
lebih dari 13 request hanya 0,07%. Server sanggup sekitar 103 request/detik di STB (196 di
staging), jadi lonjakan acak dari 50 pengguna masih sangat jauh dari batas.

**Apa itu Erlang C dan bagaimana dipakai?**
Erlang C adalah rumus antrean M/M/c: kedatangan Poisson, waktu layanan eksponensial, c server.
Rumus ini memberi peluang sebuah request harus antre, lalu waktu tunggu rata-rata
Wq = C / (cμ - λ) dan waktu respons W = Wq + S. Waktu layanan S diambil dari uji 1 pengguna
(rata-rata ketiga endpoint), μ = 1/S, dan c = 1 (perkiraan aman karena PocketBase dibatasi
0,5 CPU). Kapasitas adalah jumlah pengguna aktif sampai utilisasi server mencapai 80%.

**Berapa kapasitas JejakTumbuh? Kenapa staging dan production berbeda?**
Keduanya sudah diukur dengan cara yang sama. Untuk production, angka yang dipakai adalah
**826 pengguna aktif bersamaan di STB**. Staging di laptop sanggup **1.568**.

| | Staging (laptop) | Production (STB) |
|---|---|---|
| S (uji 1 pengguna) | 5,1 ms | 9,7 ms |
| μ = 1/S | 196 request/detik | 103 request/detik |
| Pengguna aktif maksimum (utilisasi 80%) | 1.568 | 826 |
| Waktu respons pada batas itu | sekitar 25 ms | sekitar 48 ms |
| Bila semua request mencatat pengukuran | sekitar 900 (S = 8,8 ms) | sekitar 430 (S = 18,6 ms) |

STB sekitar 1,9 kali lebih lambat, jadi kapasitasnya sekitar 53% dari staging. Staging diuji ke
`localhost` dengan CPU laptop yang lebih kuat, jadi angka staging adalah batas atas. Bacaan yang
di-cache Nginx hanya bertambah sekitar 2 ms di STB (termasuk waktu jaringan lokal), sedangkan
`POST /api/measurements` paling melambat (8,8 menjadi 18,6 ms) karena menulis SQLite ke
penyimpanan STB dan menghitung z-score dengan CPU STB. S adalah rata-rata campuran request yang
sama dengan skenario uji (dua bacaan yang sebagian besar dijawab cache dan satu tulisan), jadi
kalau pengguna nyata lebih banyak mencatat pengukuran, kapasitasnya turun ke baris terakhir tabel.

Di STB, model cocok dengan kenyataan: pada 10 pengguna (27,4 request/detik) model memperkirakan
utilisasi 27% dan waktu respons sekitar 13 ms, hasil uji 14,4 ms. Angka 826 sedikit pesimis karena
S production sudah termasuk waktu jaringan dari laptop ke STB. Di staging model justru pesimis:
pada 50 pengguna server melayani 142 request/detik dengan rata-rata 5,4 ms, padahal model
memperkirakan sekitar 19 ms, karena PocketBase melayani request secara paralel dan beban terbagi
ke dua service. Untuk aplikasi pemantauan tumbuh kembang anak, ratusan pengguna aktif bersamaan
sudah lebih dari cukup.

**Bagaimana hasil uji beban di production (STB)?**
Uji dijalankan dari laptop lewat jaringan lokal ke `http://192.168.1.100:8081/api`, bukan lewat
`jejaktumbuh.stei.fun`, supaya tidak memakai kuota internet dan tidak tercampur waktu jaringan
Cloudflare. Hanya 1 dan 10 pengguna, masing-masing 60 detik, karena STB juga menjalankan
KatalogKu.

| Pengguna | Request | Request/detik | Rata-rata (ms) | p95 terburuk (ms) | 429 | Gagal |
|---|---|---|---|---|---|---|
| 1 | 180 | 2,91 | 9,7 | 27,6 | 0 | 0% |
| 10 | 1.746 | 27,43 | 14,4 | 89,7 | 0 | 0% |

Keduanya lulus batas (gagal < 1%, p95 < 2 detik). Rata-rata per endpoint (ms):

| Endpoint | Staging 1 | Production 1 | Staging 10 | Production 10 |
|---|---|---|---|---|
| GET /api/articles (di-cache) | 3,8 | 5,9 | 4,1 | 6,5 |
| GET /api/facilities (di-cache) | 2,6 | 4,6 | 3,4 | 5,3 |
| POST /api/measurements | 8,8 | 18,6 | 10,5 | 31,3 |

Pada 10 pengguna, median measurements tetap 15 ms, tetapi p95 naik ke 89,7 ms: sebagian kecil
penulisan harus menunggu, kemungkinan karena SQLite hanya mengizinkan satu penulis sekaligus dan
CPU STB dibagi dengan KatalogKu.

**Kenapa pada uji 50 pengguna tidak ada 429?**
Saat uji dari jaringan lokal, setiap pengguna virtual diberi IP berbeda lewat header
`CF-Connecting-IP`, seperti pengguna sungguhan. Satu pengguna virtual hanya mengirim sekitar
3 request/detik, di bawah batas 10 request/detik per IP.

---

## 7. Data fasilitas dan perubahan data

**Dari mana data fasilitas kesehatan?**
Ada 12 fasilitas asli di Bandung (puskesmas, rumah sakit, dan klinik tumbuh kembang), disimpan di
`recommendation-service/data/facilities.json` dan dimasukkan ke database lewat migrasi. Koordinat
ke-12 fasilitas diambil dari Google Maps (Desember 2026), dan jadwal 11 fasilitas sudah terisi
(jadwal UPT Puskesmas Ibrahim Adjie sudah ada sebelumnya). RSKIA Kota Bandung sekarang bernama
RSUD Bandung Kiwari; di data tertulis "RSUD Bandung Kiwari (dulu RSKIA Kota Bandung)" dengan
alamat Jl. Raya Kopo No.311, supaya pengguna yang mengenal nama lama tetap menemukannya.

**Bagaimana menambah atau mengubah data tanpa merusak data lama?**
Setiap perubahan dibuat sebagai migrasi PocketBase baru; migrasi lama tidak pernah diubah karena
sudah tercatat jalan di database. Setiap migrasi punya fungsi down untuk mengembalikan nilai
sebelumnya. Migrasi mencari dulu semua record yang mau diubah, dan kalau ada satu yang tidak
cocok, seluruh migrasi dibatalkan sehingga tidak ada data yang terisi sebagian.

---

## 8. Model bisnis

**Siapa yang membayar kalau orang tua gratis?**
Orang tua tetap gratis. Yang membayar adalah mitra yang memakai API melebihi batas gratis, dan
instansi kesehatan yang membutuhkan data agregat tanpa identitas anak. Dasar teknisnya sudah ada:
token (tanpa token dibalas 401) menunjukkan siapa pemakainya, dan pembatas request (429) menjadi
dasar untuk membedakan paket dan menghitung pemakaian.

---

## 9. Keterbatasan yang diakui

- Satu STB tanpa cadangan perangkat keras. Kalau STB mati, API mati. Data aman karena ada backup
  yang disalin ke laptop, dan stack bisa dipasang ulang di mesin lain dengan `deploy.sh`.
- SQLite cocok untuk skala kecil sampai menengah. Kalau penggunanya ribuan, perlu database server
  dan lebih dari satu instance.
- Koordinat ke-12 fasilitas sudah terisi dari Google Maps, Desember 2026 (contoh: UPTD Puskesmas
  Dago -6.8760346, 107.6185684),
  dan aplikasi memakainya untuk membuka lokasi fasilitas di Google Maps. Fitur "terdekat dari
  lokasi saya" belum ada, karena aplikasi belum membaca lokasi HP dan belum menghitung jarak.
- Gateway hanya mengecek header `Authorization` ada atau tidak. Request dengan token palsu atau
  kedaluwarsa ke `/api/children` dan `/api/measurements` masih dibalas seperti bawaan PocketBase
  (200 dengan daftar kosong, atau 400 saat create), bukan 401. Datanya tetap tidak bocor karena
  rule PocketBase menyaring per pemilik. Memeriksa keabsahan token di gateway berarti Nginx harus
  memverifikasi JWT, dan itu belum dilakukan.
- Balasan 401 dari gateway dibuat sebelum tahap pembatas request, jadi tidak dihitung dalam
  batas 10 request/detik (sama seperti `/api/health` dan 404). Balasan ini sangat ringan dan
  tidak menyentuh PocketBase.
