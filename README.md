# JejakTumbuh API: Microservice Pemantauan Tumbuh Kembang Anak

Backend sistem **JejakTumbuh** (Tugas Besar TST x PAWM 2026, tema Health & Wellbeing).
Membantu orang tua mencatat berat dan tinggi badan anak **usia 0 sampai 18 tahun**, mendapatkan
status gizi otomatis berdasarkan standar WHO dan Permenkes RI No. 2 Tahun 2020, serta menemukan
fasilitas kesehatan dan artikel terkait gizi, tumbuh kembang, dan kesehatan gigi anak.

- **URL publik:** `https://jejaktumbuh.stei.fun/api`
- **URL staging:** `https://staging-jejaktumbuh.stei.fun/api` (tercantum di Swagger sebagai server kedua)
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
   |-- /api/auth, /api/children, /api/measurements,
   |   /api/facility-services, /api/appointments, /api/home-visits,
   |   /api/consultations, /api/consultation-messages,
   |   /api/snack-logs, /api/snack-summary
   |       --> growth-service (PocketBase + hook status gizi, peran, dan status layanan)
   |           --> SQLite di volume growth_data
   |           (cek ID fasilitas ke recommendation-service lewat jaringan Docker)
   |
   '-- /api/facilities, /api/articles
           --> recommendation-service (PocketBase)
               --> SQLite di volume recommendation_data
```

| Service | Isi | Batas sumber daya |
|---|---|---|
| growth-service | akun (`users`, peran orang tua, petugas, dokter), profil anak (`children`), pengukuran (`measurements`), layanan fasilitas (`facility_services`), jadwal pemeriksaan (`appointments`), home service (`home_visits`), konsultasi (`consultations`, `consultation_messages`), riwayat jajan (`snack_logs`) dan ringkasannya | 256 MB, 0,5 CPU |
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

### API key kelompok mitra

Kelompok lain boleh memanggil endpoint publik tanpa key (batas per IP di atas). Kalau ingin jatah
sendiri, mereka meminta API key ke tim JejakTumbuh dan mengirim header `X-API-Key`:

| Request | Hasil |
|---|---|
| tanpa key | dilayani, batas 10 request/detik per IP |
| key valid | dilayani, batas sendiri 20 request/detik per key (tidak memakai jatah IP), nama kelompok dicatat di log gateway |
| key tidak valid atau sudah dicabut | `401` "API key tidak valid. ..." dari gateway |

Daftar key ada di `gateway/mitra/api-keys.conf` (tidak di-commit; contohnya
`gateway/mitra/api-keys.conf.example`). **Memberi** key: tambah baris `"KEY" "NamaKelompok";`.
**Mencabut** key: hapus barisnya. Setelah itu `docker compose exec gateway nginx -s reload`, tanpa
restart. Langkah lengkap di [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#api-key-kelompok-mitra).
Aplikasi JejakTumbuh sendiri tidak memakai key.

```bash
curl -H "X-API-Key: KEY_DARI_TIM" https://jejaktumbuh.stei.fun/api/articles
```

### Healthcheck

Kedua PocketBase dan gateway punya healthcheck di `docker-compose.yml` (`wget` ke `/api/health` di
dalam container, setiap 15 detik). Gateway baru dinyalakan setelah kedua PocketBase sehat, dan tunnel
setelah gateway sehat. Batas memori dan CPU tidak berubah.

### Cache singkat di gateway

`GET /api/articles`, `GET /api/facilities`, dan `GET /api/panduan-ukur` di-cache 30 detik oleh Nginx.
Slot, daftar dokter, dan layanan fasilitas sengaja **tidak** di-cache supaya sisa kuota selalu terbaru. Request yang sama dalam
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
| POST | `/api/auth/records` | - | daftar akun `{ name, email, password, passwordConfirm, role }`; petugas + `facility_id`, dokter + profil dokter |
| POST | `/api/auth/auth-with-password` | - | login `{ identity, password }` → `{ token, record }` |
| POST | `/api/auth/auth-refresh` | Bearer | perpanjang token |
| GET | `/api/children` | Bearer | daftar anak yang boleh dilihat (lihat matriks akses) |
| POST | `/api/children` | Bearer | `{ name, birth_date, sex: "L" atau "P" }`; `facility_id` ditolak `403` (pakai `/api/facility-links`) |
| GET / PATCH / DELETE | `/api/children/:id` | Bearer | lihat, ubah, atau hapus profil anak sendiri |
| GET | `/api/measurements` | Bearer | riwayat pengukuran anak milik akun |
| POST | `/api/measurements` | Bearer | `{ child, measured_at, weight_kg, height_cm, appointment? }` → hasil penilaian; `sumber` diisi server |
| GET / PATCH / DELETE | `/api/measurements/:id` | Bearer | lihat, ubah (status dihitung ulang), atau hapus |
| GET / PATCH | `/api/auth/records/:id` | Bearer | edit profil sendiri `{ name, phone, address }` (dokter juga profil dokter) atau ganti kata sandi `{ oldPassword, password, passwordConfirm }` |
| GET / POST | `/api/facility-links` | Bearer | pengajuan penghubungan anak ke faskes; orang tua mengajukan `{ child, facility_id }` |
| GET / PATCH | `/api/facility-links/:id` | Bearer | petugas menerima/menolak (wajib `alasan`); orang tua membatalkan atau melepas |
| GET | `/api/facility-services` | - | layanan fasilitas yang ditambahkan petugas (filter `facility_id='...'`) |
| POST / PATCH / DELETE | `/api/facility-services[/:id]` | Bearer (petugas) | tambah, ubah, hapus layanan fasilitasnya sendiri `{ name, schedule, fee, layanan_rutin }` |
| GET | `/api/service-hours` | - | jam layanan fasilitas, jadwal praktik dokter, dan jam konsultasi dokter (WIB) |
| POST / PATCH / DELETE | `/api/service-hours[/:id]` | Bearer (petugas, dokter) | `{ service?, keperluan?, hari, jam_mulai, jam_selesai, durasi_slot_menit, kuota }`; dokter: `keperluan` `home_service` (bawaan) atau `konsultasi` (tanpa slot dan kuota) |
| GET | `/api/service-slots?service=ID&from=&to=` | - | slot tersedia satu layanan (bawaan 14 hari, maks 31 hari) |
| GET | `/api/doctors?konsultasi=1&home_service=1` | - | dokter aktif, profil publik saja, dengan `tersedia_sekarang` dan `tersedia_berikutnya` |
| GET | `/api/doctors/:id` | - | profil publik satu dokter aktif |
| GET | `/api/doctors/:id/slots?from=&to=` | - | slot home service tersedia seorang dokter |
| GET / POST | `/api/appointments` | Bearer | daftar jadwal; orang tua membuat jadwal tambahan `{ child, facility_id, service, scheduled_at, notes }`, petugas membuat jadwal wajib `{ child, service, scheduled_at }` |
| GET / PATCH | `/api/appointments/:id` | Bearer | status, pindah (`scheduled_at`), konfirmasi hadir (`konfirmasi_orang_tua: "hadir"`) |
| GET | `/api/next-checkup?child=ID` | Bearer (orang tua) | jadwal wajib berikutnya, aksi yang tersedia, tautan slot pindah |
| GET | `/api/panduan-ukur?usia_bulan=` | - | panduan menimbang dan mengukur dengan sumber resmi |
| GET / POST | `/api/home-visits` | Bearer | daftar pesanan; orang tua memesan `{ child, assigned_doctor, area, address, scheduled_at, complaint }` (`area` = alamat kasar untuk dokter) |
| GET / PATCH | `/api/home-visits/:id` | Bearer | dokter terpilih menerima, menolak, menyelesaikan; orang tua membatalkan atau membayar (simulasi) |
| GET / POST | `/api/consultations` | Bearer | daftar konsultasi; orang tua membuka `{ child, doctor, topic, question }` |
| GET / PATCH | `/api/consultations/:id` | Bearer | lihat atau tutup `{ status: "ditutup" }` |
| GET / POST | `/api/consultation-messages` | Bearer | pesan dalam utas (filter `consultation='...'`, `sort=created`) |
| GET / POST | `/api/snack-logs` | Bearer | riwayat jajan; orang tua mencatat `{ child, eaten_at, name, serving_size, serving_unit, portions, gula_g, natrium_mg, lemak_g, cekjajan_result }` |
| GET / PATCH / DELETE | `/api/snack-logs/:id` | Bearer | lihat (orang tua, dokter terkait), ubah atau hapus (orang tua) |
| GET | `/api/snack-summary?child=ID&from=&to=` | Bearer | ringkasan gula, natrium, lemak dari jajanan satu anak (bawaan 7 hari terakhir) |
| GET | `/api/ringkasan-saya` | Bearer | angka badge notifikasi dan dashboard sesuai peran yang login (tidak di-cache) |
| POST | `/api/consultations/:id/dibaca` | Bearer (orang tua pemilik, dokter yang dipilih) | tandai konsultasi sudah dibaca |
| POST | `/api/facility-links/:id/dibaca`, `/api/home-visits/:id/dibaca` | Bearer (orang tua pemilik) | tandai pengajuan faskes atau pesanan home service sudah dilihat |
| GET | `/api/admin/akun?status_akun=&role=` | Bearer (admin) | akun dokter dan petugas, tanpa field privat |
| PATCH | `/api/admin/akun/:id` | Bearer (admin) | `{ status_akun: "aktif" \| "ditolak", alasan_penolakan }` |
| GET | `/api/admin/ringkasan` | Bearer (admin) | angka saja: pengguna per peran dan status, anak, pengukuran, jadwal bulan ini, konsultasi, home service |
| GET | `/api/admin/pantau/konsultasi?status=&dokter=&dari=&sampai=` | Bearer (admin) | aktivitas konsultasi tanpa topik, pertanyaan, dan isi pesan; nama anak disamarkan |
| GET | `/api/admin/pantau/kunjungan?status=&dokter=&dari=&sampai=` | Bearer (admin) | home service tanpa alamat lengkap dan keluhan |
| GET | `/api/admin/pantau/jadwal?faskes=&status=&dari=&sampai=` | Bearer (admin) | jadwal pemeriksaan tanpa catatan |
| GET | `/api/admin/pantau/pengukuran?sumber=&faskes=&dari=&sampai=` | Bearer (admin) | kapan dan di mana pengukuran dicatat, tanpa berat, tinggi, IMT, z-score, dan status gizi |
| GET | `/api/admin/faskes`, `/api/admin/faskes/:id` | Bearer (admin) | layanan aktif dan jam per hari, jumlah petugas aktif, anak terhubung, jadwal bulan ini; rincian memuat nama petugas |

Profil anak punya field `facility_id` (faskes yang terhubung). Mulai kontrak 1.4.0 field ini **tidak bisa
dikirim** lewat `POST`/`PATCH /api/children` (`403`): orang tua mengajukan lewat `/api/facility-links`,
dan `facility_id` serta `facility_name` diisi server setelah petugas faskes menerima.

### Peran pengguna dan alur layanan

Ada empat aktor, dan mulai kontrak 1.5.0 keempatnya adalah role di `users`. Tiga role dipilih saat
daftar; **`admin` tidak bisa dipilih saat daftar** (ditolak `400` dengan pesan ramah) dan hanya dibuat
superuser PocketBase lewat dashboard (tidak dibuka di gateway, hanya dari jaringan lokal). Superuser
tetap ada untuk pengelolaan teknis (artikel, fasilitas, membuat akun admin), tetapi verifikasi akun
sehari-hari dilakukan akun admin lewat API.

| Peran | Cara mendapat akun | Bisa |
|---|---|---|
| `admin` | dibuat superuser di dashboard (collection `users`, `role = admin`); contoh `admin.demo@jejaktumbuh.id` | melihat akun dokter dan petugas per `status_akun`, mengubahnya ke `aktif` atau `ditolak`, dan membaca angka ringkasan. Tidak bisa membaca rincian data anak, pengukuran, konsultasi, atau pesanan |
| `orang_tua` | daftar sendiri (tanpa `role` juga dianggap orang tua); langsung `aktif` | data anak dan pengukuran, penghubungan faskes, jadwal, home service, konsultasi |
| `petugas` | daftar dengan `role: "petugas"` dan `facility_id` valid; `menunggu_verifikasi` sampai admin menyetujui | pengajuan faskes, jadwal, layanan, dan jam layanan di fasilitasnya |
| `dokter` | daftar dengan `role: "dokter"` dan profil dokter; `menunggu_verifikasi` sampai admin menyetujui | profil publik, jadwal praktik, home service dan konsultasi yang memilih dirinya |

**Status akun** (`status_akun`): `aktif`, `menunggu_verifikasi`, atau `ditolak` (dengan
`alasan_penolakan`). Akun yang belum aktif tetap bisa login dan membaca profilnya, tetapi semua aksi
peran ditolak `403` dengan pesan "Akunmu masih menunggu verifikasi admin." atau alasan penolakannya.
`role`, `facility_id`, `status_akun`, dan `alasan_penolakan` dikunci untuk pengguna (`403` saat edit
profil). Profil dokter (`spesialisasi`, `keterangan`, `area_layanan`, `biaya_home_service`,
`terima_konsultasi`, `terima_home_service`) hanya bisa diisi akun dokter. Cara admin memverifikasi
akun ada di [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#peran-dan-akun).

**Peran admin (kontrak 1.5.0).** Admin memakai tiga route, semuanya hanya untuk `role = admin`
(peran lain `403`):
- `GET /api/admin/akun?status_akun=menunggu_verifikasi&role=dokter`: akun dokter dan petugas, berisi
  `name`, `email`, `role`, `status_akun`, `alasan_penolakan`, `tanggal_daftar`, ditambah `facility_id`
  dan `facility_name` (petugas) atau `spesialisasi` dan `tempat_praktik` (dokter). Tanpa telepon,
  alamat, biaya, atau field privat lain.
- `PATCH /api/admin/akun/:id` dengan `{ "status_akun": "aktif" }` atau
  `{ "status_akun": "ditolak", "alasan_penolakan": "..." }`. Alasan wajib kalau ditolak dan
  dikosongkan kalau aktif.
- `GET /api/admin/ringkasan`: angka saja (pengguna per peran dan status, anak, pengukuran, jadwal
  bulan ini menurut WIB, konsultasi per status termasuk `menunggu_bayar`, dan pesanan home service per status).

Larangan admin (semuanya dites di `growth-service/tests/ringkasan.test.js` dan diuji curl di staging):
mengubah role, email, kata sandi, atau field lain akun orang lain (`403`; `PATCH /api/auth/records/:id`
akun lain `404` oleh rule bawaan); mengubah status admin lain atau dirinya sendiri (`403`); mengubah
akun orang tua (`403`); membaca **record mentah** anak, pengukuran, konsultasi, pesan, pesanan, jadwal,
atau riwayat jajan lewat endpoint collection (tidak ada rule collection yang memberi akses ke role
admin, jadi daftar kosong dan detail `404`). Admin tetap tidak bisa mengubah apa pun di luar
verifikasi akun.

**Pemantauan aktivitas oleh admin (kontrak 1.6.0).** Admin perlu melihat apakah layanan berjalan
(konsultasi dibalas, kunjungan terlaksana, jadwal dihadiri, pengukuran tercatat), tetapi tidak perlu
melihat kondisi kesehatan anak. Karena itu pemantauan memakai route khusus yang hanya baca, berhalaman
(`page`, `perPage` maks. 100), dan bisa disaring, bukan membuka rule collection:

| Endpoint | Yang terlihat | Yang tidak pernah dikirim | Saringan |
|---|---|---|---|
| `/api/admin/pantau/konsultasi` | `id`, `dibuat`, `status`, `payment_status` (null kalau tanpa biaya), `nama_dokter`, `nama_orang_tua`, `nama_anak` (disamarkan), `umur_anak_tahun`, `jumlah_pesan`, `waktu_balasan_terakhir` (pesan dokter terakhir) | topik, pertanyaan, isi pesan | `status`, `dokter` (ID), `dari`, `sampai` (tanggal dibuat) |
| `/api/admin/pantau/kunjungan` | `id`, `waktu_kunjungan`, `status`, `payment_status`, `nama_dokter` (dokter yang dipilih), `nama_orang_tua`, `nama_anak`, `area` (alamat kasar) | alamat lengkap, keluhan, catatan | `status`, `dokter`, `dari`, `sampai` (waktu kunjungan) |
| `/api/admin/pantau/jadwal` | `id`, `waktu`, `jenis`, `status`, `konfirmasi_hadir`, `facility_id`, `nama_faskes`, `nama_layanan`, `nama_anak` | catatan orang tua, catatan status | `faskes` (ID), `status`, `dari`, `sampai` |
| `/api/admin/pantau/pengukuran` | `id`, `tanggal_ukur`, `sumber`, `facility_id` dan `nama_faskes` (kalau lewat jadwal), `nama_anak`, `umur_anak_tahun` (saat diukur) | berat, tinggi, posisi, koreksi, IMT, z-score, status gizi, `perlu_periksa` | `sumber`, `faskes`, `dari`, `sampai` |
| `/api/admin/faskes[/:id]` | nama, jenis, kota; layanan aktif (yang punya jam) dengan jam per hari; `jumlah_layanan_tanpa_jam`; `jumlah_petugas_aktif`; `jumlah_anak_terhubung`; `jadwal_bulan_ini` (semua status, bulan WIB); rincian: `petugas` (nama dan status akun) | email dan telepon petugas, data anak | `type`, `q` (nama) untuk daftar |

Tanggal `dari`/`sampai` memakai tanggal WIB `YYYY-MM-DD` dan termasuk kedua ujungnya. Saringan yang
tidak berlaku untuk jenisnya, atau nilainya tidak dikenal, dibalas `400`.

**Alasan privasi.** UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi menggolongkan "data dan
informasi kesehatan" (Pasal 4 ayat 2 huruf a) dan "data anak" (huruf e) sebagai data pribadi yang
bersifat spesifik. Pengumpulan data pribadi harus terbatas dan spesifik (Pasal 16 ayat 2 huruf a),
pemrosesan harus sesuai dengan tujuannya (huruf b), dan pemrosesan data pribadi anak diselenggarakan
secara khusus (Pasal 25 ayat 1). Tujuan admin adalah memantau jalannya layanan dan menghubungi pengguna, jadi:
- **Data kesehatan tidak pernah dikirim ke admin.** Query di `pantau_db.js` tidak memilih kolomnya
  sama sekali, dan setiap baris dibentuk ulang dari daftar kunci yang diizinkan (`pantau.js`). Tes
  `growth-service/tests/pantau.test.js` memeriksa kunci per kunci bahwa field kesehatan dan isi
  pesan tidak muncul, walaupun baris mentahnya berisi field itu.
- **Nama anak disamarkan di server**: huruf pertama dan terakhir, sisanya bintang (`Salsa` → `S***a`;
  nama 1-2 huruf hanya huruf pertama). Jumlah bintang sama dengan panjang nama. Tanggal lahir tidak
  dikirim, hanya umur dalam tahun penuh.
- **Nama orang tua ditampilkan utuh** karena admin perlu menghubungi pengguna; email orang tua tetap
  tidak dikirim di pemantauan.
- **Record mentah tetap tertutup**: `/api/children`, `/api/measurements`, `/api/consultations`, dan
  lainnya tetap kosong/`404` untuk admin, jadi tidak ada jalan pintas ke data lengkap.

**Penanda sudah dibaca dan ringkasan per peran (kontrak 1.5.0).** Konsultasi menyimpan
`dibaca_orang_tua_at` dan `dibaca_dokter_at`. Satu konsultasi "belum dibaca" bagi satu pihak kalau ada
pesan dari pihak lain yang lebih baru dari waktu terakhir dibacanya; bagi dokter, pertanyaan awal
konsultasi dihitung pesan orang tua. `POST /api/consultations/:id/dibaca` mengisi waktu itu (hanya
orang tua pemilik atau dokter yang dipilih; selain itu `404`), dan mengirim pesan juga menandai utas
dibaca oleh pengirimnya. Respons konsultasi memuat `belum_dibaca` untuk pihak yang terlibat.
Untuk badge orang tua, pengajuan faskes punya `dilihat_orang_tua_at` dan home service punya
`status_diubah_at` (diisi saat dokter mengubah status) serta `dilihat_orang_tua_at`; keduanya
ditandai lewat `POST /api/facility-links/:id/dibaca` dan `POST /api/home-visits/:id/dibaca`.
Field penanda diisi server dan tidak bisa diubah lewat `PATCH` (`403`). Saat migrasi
`1796602500_penanda_dibaca.js`, data lama dianggap sudah dibaca supaya badge tidak langsung penuh.

`GET /api/ringkasan-saya` (tidak di-cache di gateway) membalas `{ peran, waktu, angka }`:

| Peran | Angka |
|---|---|
| Orang tua | `konsultasi_belum_dibaca`; `jadwal_wajib_belum_dikonfirmasi_7_hari` (jadwal wajib `dikonfirmasi` dengan `konfirmasi_orang_tua: belum` dalam 7 hari ke depan); `pengajuan_faskes_ditolak_belum_dilihat`; `home_service_status_berubah_belum_dilihat` |
| Dokter | konsultasi yang belum dibayar atau dibatalkan tidak dihitung. `konsultasi_belum_dibalas` (`terbuka` atau `ditangani`, dan pesan terakhirnya, atau pertanyaan awalnya, dari orang tua); `konsultasi_belum_dibaca`; `home_service_menunggu`; `kunjungan_hari_ini` (diterima atau selesai, tanggal WIB hari ini); `tersedia_sekarang` |
| Petugas | di fasilitasnya: `pengajuan_menunggu`; `jadwal_hari_ini` (selain dibatalkan dan ditolak); `jadwal_mendatang_belum_dikonfirmasi_orang_tua` (jadwal wajib); `jadwal_hari_ini_belum_diukur` (dikonfirmasi tanpa pengukuran) |
| Admin | `akun_menunggu_verifikasi` (dokter dan petugas) ditambah semua angka `/api/admin/ringkasan` |

**Spesialisasi dokter** tetap wajib dan berupa teks bebas (tidak ada daftar tetap di server), minimal
3 huruf; angka dan tanda baca tidak dihitung, jadi "THT" dan "Sp.A" diterima, "12" atau "..." ditolak.

| Data | Status dan siapa yang boleh mengubah |
|---|---|
| Penghubungan faskes (`facility_links`) | orang tua mengajukan (`menunggu`); petugas faskes itu → `diterima` atau `ditolak` (wajib `alasan`). Orang tua: `menunggu` → `dibatalkan`, `diterima` → `dilepas`. Satu faskes aktif per anak: pengajuan baru membatalkan pengajuan menunggu sebelumnya; hubungan lama tetap berlaku sampai yang baru diterima, lalu otomatis `dilepas`. Saat dilepas, jadwal wajib mendatang di faskes itu dibatalkan sistem. |
| Jadwal tambahan | dibuat orang tua (`menunggu`); petugas: → `dikonfirmasi`/`ditolak` (wajib alasan) → `selesai`. Orang tua: membatalkan atau memindah selama `menunggu`/`dikonfirmasi` (yang dikonfirmasi kembali `menunggu` setelah dipindah). |
| Jadwal wajib | dibuat sistem tiap hari (cron) atau petugas, langsung `dikonfirmasi` dengan `konfirmasi_orang_tua: belum`. Orang tua tidak bisa membatalkan; pilihannya konfirmasi hadir, pindah slot, atau ukur mandiri (→ `selesai_mandiri`). Petugas: memindah (konfirmasi direset), membatalkan, atau mencatat pengukuran faskes (→ `selesai`). |
| Home service | orang tua memilih dokter dan slot; dokter terpilih: `menunggu` → `diterima` atau `ditolak`, `diterima` → `selesai`. Orang tua: membatalkan selama `menunggu`, atau membayar setelah diterima. |
| Konsultasi | orang tua memilih dokter. Dokter dengan `biaya_konsultasi` > 0: dibuat `menunggu_bayar` → `terbuka` (otomatis saat orang tua membayar) atau `dibatalkan` (orang tua). Biaya 0: langsung `terbuka`. Lalu `ditangani` (otomatis saat dokter itu pertama membalas) → `ditutup` (orang tua pemilik atau dokter itu). Pesan ke konsultasi yang belum dibayar, dibatalkan, atau ditutup ditolak. |

**Slot layanan.** Jam layanan (`service_hours`) per hari dalam WIB, dengan `durasi_slot_menit` dan
`kuota` per slot. `POST /api/appointments` dan `POST /api/home-visits` wajib memakai `scheduled_at`
tepat di awal slot yang tersedia (sesuai jam, belum lewat, kuota belum penuh); pemindahan jadwal
diperiksa ulang. Kalau dua pemesanan masuk bersamaan dan melewati kuota, yang kalah dibalas `409`.
Slot dibaca dari `/api/service-slots` (layanan) atau `/api/doctors/:id/slots` (dokter).

**Keterbatasan: hari libur tidak diperhitungkan.** JejakTumbuh tidak punya kalender hari libur
nasional atau cuti bersama, dan sengaja tidak membuatnya. Slot, jadwal wajib dari cron, dan jadwal
tambahan bisa jatuh di hari libur (contoh: 1 Januari). Penanganannya manual: petugas fasilitas
memindah jadwal wajib ke slot lain (`PATCH /api/appointments/:id` dengan `scheduled_at` baru;
konfirmasi hadir orang tua direset ke `belum`) atau membatalkannya dengan catatan di `status_note`.
Orang tua juga bisa memindah jadwal anaknya sendiri. Kalau fasilitas tutup sepanjang hari, petugas
bisa mengubah jam layanan hari itu supaya slotnya tidak ditawarkan.

**Jadwal wajib otomatis.** `cronAdd("jadwal_wajib_bulanan", "0 18 * * *")` berjalan sekali sehari pukul
01:00 WIB. Untuk setiap anak yang terhubung ke faskes yang punya layanan rutin (`layanan_rutin = true`),
sistem memastikan ada satu jadwal wajib untuk bulan ini (kalau masih ada slot mulai besok) dan satu
untuk bulan depan, di slot tersedia pertama. Jadwal yang dibatalkan petugas tetap dihitung, jadi tidak
dibuat ulang. Indeks unik `(child, facility_id, bulan_wajib)` mencegah duplikat.

> **Keputusan tim:** frekuensi pemeriksaan wajib adalah **sebulan sekali** (`FREKUENSI_BULAN = 1` di
> `growth-service/pb_hooks/jadwal_wajib.js`). Ini keputusan tim JejakTumbuh untuk aplikasi, mengikuti
> anjuran umum Buku KIA 2024 ("Bawa anak ke Posyandu/Fasilitas Kesehatan setiap bulan untuk memantau
> pertumbuhan"), bukan jadwal klinis per usia. Mengubahnya cukup mengganti konstanta itu.

**Sumber pengukuran** (`measurements.sumber`, diisi server): `faskes` (dicatat petugas, wajib lewat
jadwal di fasilitasnya; tidak bisa diubah atau dihapus orang tua) dan `mandiri` (dicatat orang tua).
Orang tua boleh mencatat **kapan saja tanpa jadwal** (pencatatan bebas, `appointment` kosong). Kalau
`appointment` diisi, jadwal itu harus jadwal wajib milik anak yang sama, lalu jadwal ditandai
`selesai_mandiri`. `catatan_orang_tua` hanya ada di data sebelum kontrak 1.4.1. Petugas membaca
pengukuran yang terhubung ke jadwal di fasilitasnya, termasuk hasil ukur mandiri.

**Aturan hari H** (kontrak 1.4.2): ukur sendiri yang mengirim `appointment` jadwal wajib hanya
diterima kalau tanggal hari ini (WIB) dan tanggal `measured_at` (WIB) sama dengan tanggal
`scheduled_at` jadwal itu (WIB). Di luar hari itu dibalas `400` "Ukur sendiri untuk jadwal wajib hanya
bisa dilakukan pada hari pemeriksaan." Pencatatan tanpa `appointment` tetap boleh kapan saja.
`/api/next-checkup` hanya menawarkan aksi `ukur_mandiri` pada hari pemeriksaan.

**Profil dokter untuk pilih dokter.** Selain spesialisasi dan biaya home service, dokter punya
`tempat_praktik`, `biaya_konsultasi` (0 = biaya belum dicantumkan, bukan gratis), dan
`jadwal_konsultasi`: jam dokter biasanya membalas konsultasi, per hari dalam WIB. Supaya tidak ada
struktur ganda, jam konsultasi disimpan di `service_hours` yang sama dengan jadwal praktik home
service, dibedakan dengan `keperluan` (`home_service` atau `konsultasi`). Dokter mengubah
`tempat_praktik` dan `biaya_konsultasi` lewat `PATCH /api/auth/records/:id`, dan jam konsultasinya
lewat `/api/service-hours` dengan `keperluan: "konsultasi"`. `GET /api/doctors` dan
`/api/doctors/:id` menghitung `tersedia_sekarang` (waktu sekarang WIB berada di jam konsultasi) dan
`tersedia_berikutnya` (waktu mulai berikutnya dalam UTC, kosong kalau sedang tersedia atau tanpa
jadwal). Ini informasi saja: konsultasi ke dokter yang sedang tidak tersedia tetap diterima.

**Posisi ukur dan koreksi 0,7 cm.** `posisi_ukur` (`berbaring`/`berdiri`, opsional) dicatat bersama
hasil ukur. Sesuai Permenkes RI No. 2 Tahun 2020, Lampiran BAB II (Berita Negara RI 2020 No. 7,
hal. 12): anak di bawah 24 bulan yang diukur berdiri ditambah 0,7 cm, dan anak 24 bulan ke atas yang
diukur berbaring dikurangi 0,7 cm. `height_cm` tetap nilai asli; `koreksi_posisi_cm` dan
`tinggi_terkoreksi_cm` diisi server, dan z-score TB/U (PB/U) serta IMT memakai tinggi terkoreksi.
Posisi kosong dianggap posisi baku untuk usianya (tanpa koreksi), termasuk data lama.
Batas tepat di 24 bulan: teks Permenkes menulis "0-24 bulan" untuk panjang badan, sedangkan baris 24
bulan di tabel WHO yang dipakai (`who_lms.js`) adalah tinggi badan berdiri. Tim memakai "24 bulan ke
atas = berdiri" supaya cocok dengan tabel (keputusan tim, dicatat di `growth.js`).

**Panduan ukur mandiri** (`GET /api/panduan-ukur`) diringkas dari Permenkes RI No. 2 Tahun 2020
(posisi ukur dan koreksi 0,7 cm), Petunjuk Teknis Pemantauan Pertumbuhan Kemenkes 2025 (langkah
menimbang dan mengukur), dan Buku KIA 2024. Setiap bagian mencantumkan sumbernya. Bagian yang belum
punya sumber resmi (langkah teknis untuk usia 5-18 tahun, dan cara mengukur di rumah tanpa alat
standar) dicatat di `todo` dan sengaja tidak diisi.

**Biaya 0 berarti belum dicantumkan, bukan gratis.** Berlaku untuk `facility_services.fee` dan
`biaya_home_service` dokter. Respons memuat `fee_keterangan` atau `biaya_keterangan` berisi
"Biaya belum dicantumkan". Home service ke dokter yang belum mencantumkan biaya tidak bisa dibayar.

**Pembayaran home service hanya simulasi:** biaya diambil dari profil dokter saat pesanan dibuat, orang tua memilih metode
(`transfer_bank`, `e_wallet`, `tunai`), status menjadi `lunas` dan `paid_at` diisi server. Tidak ada
payment gateway dan tidak ada nomor kartu atau rekening yang disimpan.

**Pembayaran konsultasi juga simulasi (kontrak 1.5.1)**, dengan pola yang sama:
- `fee` diisi server dari `biaya_konsultasi` dokter saat konsultasi dibuat. Klien yang mengirim `fee`,
  `payment_status`, `payment_method`, atau `paid_at` saat membuat konsultasi ditolak `403`.
- `fee` > 0: status `menunggu_bayar`, `payment_status: belum_bayar`. Selama itu dokter tidak melihat
  konsultasinya (`404`, tidak dihitung di `/api/ringkasan-saya` dokter) dan orang tua belum bisa
  mengirim pesan. Orang tua boleh membatalkan (`status: dibatalkan`).
- `fee` 0 (biaya belum dicantumkan): langsung `terbuka` dan `payment_status` kosong. Kosong, bukan
  `lunas`, karena memang tidak ada pembayaran, sama dengan home service berbiaya 0 yang tidak bisa dibayar.
- Bayar: `PATCH /api/consultations/:id` dengan `{ payment_method, payment_status: "lunas" }`, hanya
  oleh orang tua pemilik. Server mengisi `paid_at` dan mengubah status ke `terbuka`. Jangan kirim
  `status` bersamaan (`403`). Kalau dokter sudah berhenti menerima konsultasi atau dinonaktifkan, pembayaran ditolak `400`.
- Pembayaran `lunas` tidak bisa diubah lagi. Dokter dan peran lain tidak bisa mengubah field
  pembayaran, dan `fee` serta `paid_at` tidak bisa diubah siapa pun (`403`).
- Konsultasi yang sudah ada sebelum 1.5.1 dianggap tidak perlu bayar (`fee` 0, `payment_status`
  kosong), jadi tidak hilang dari dokter.

**Kenapa layanan fasilitas ada di growth-service:** akun petugas ada di growth-service, jadi rule
PocketBase bisa langsung membandingkan `facility_id` data dengan `facility_id` akun petugas.
Fasilitasnya sendiri tetap di recommendation-service; growth-service menyimpan ID-nya sebagai teks
dan mengeceknya lewat HTTP di jaringan Docker. Konsekuensinya: kalau recommendation-service mati,
penyimpanan yang menyertakan `facility_id` ditolak `503` (membaca data tetap bisa), dan kalau
fasilitas dihapus, layanan serta jadwalnya tidak ikut terhapus (tidak ada cascade antar database).
Supaya ID sama di staging dan production, 12 fasilitas memakai ID tetap (misalnya
`fspkmdago000001` untuk UPTD Puskesmas Dago), dibuat migrasi `1796600700_id_tetap_fasilitas.js`.

### Matriks akses

Dipakai untuk semua rule collection (`listRule`, `viewRule`, `createRule`, `updateRule`,
`deleteRule`) dan hook. Tanda kode di kolom terakhir adalah balasan untuk hal yang tidak boleh.

| Aktor | Boleh | Tidak boleh |
|---|---|---|
| Tamu (tanpa token) | baca artikel, fasilitas, layanan fasilitas, jam layanan, slot, daftar dokter, panduan ukur; daftar (pilih `orang_tua`, `dokter`, atau `petugas`); login | semua endpoint lain, termasuk profil akun (`401` dari gateway) |
| Akun belum aktif (`menunggu_verifikasi`/`ditolak`) | login, membaca dan mengubah profil sendiri (kecuali field terkunci) | semua aksi peran (`403` "Akunmu masih menunggu verifikasi admin." atau alasan penolakan) |
| Orang tua | profil sendiri kecuali `role`/`facility_id`/`status_akun`; CRUD anak (tanpa `facility_id`); pengukuran miliknya (kecuali sumber `faskes`); CRUD riwayat jajan dan ringkasannya; ajukan, batalkan, lepas penghubungan faskes; jadwal tambahan: buat, pindah, batalkan; jadwal wajib: konfirmasi hadir, pindah, ukur mandiri; home service dan konsultasi dengan dokter pilihan, bayar simulasi (home service dan konsultasi), membatalkan konsultasi yang belum dibayar | data milik orang lain (`404`); field terkunci, `facility_id` anak, membatalkan jadwal wajib, mengubah pengukuran faskes, membatalkan home service yang sudah diterima, mengirim `fee`, mengubah pembayaran yang sudah lunas, mengirim pesan sebelum konsultasi dibayar (`403`) |
| Petugas | profil sendiri kecuali field terkunci; pengajuan faskes ke fasilitasnya (terima, tolak dengan alasan); data dasar anak yang terhubung atau berjadwal di fasilitasnya (nama, jenis kelamin, `usia_bulan`, `pengukuran_terakhir`); jadwal di fasilitasnya: konfirmasi, tolak, selesai, pindah, buat dan batalkan jadwal wajib; mencatat pengukuran lewat jadwal di fasilitasnya dan membaca pengukuran yang terhubung ke jadwal di fasilitasnya; CRUD layanan dan jam layanan fasilitasnya | riwayat jajan, home service, konsultasi, data fasilitas lain, anak yang tidak terhubung (`404`); mengubah atau menghapus anak, pengukuran tanpa jadwal (`403`/`400`) |
| Dokter | profil sendiri termasuk profil dokter; jadwal praktik (`service_hours` miliknya); pesanan home service yang memilih dirinya (alamat lengkap terlihat setelah ia menerima): terima, tolak, selesaikan; konsultasi yang memilih dirinya: balas, tutup; baca anak, pengukuran, status gizi, dan riwayat jajan hanya untuk anak dari pesanan yang ia terima atau konsultasinya | pesanan atau konsultasi untuk dokter lain, konsultasi yang belum dibayar atau dibatalkan, anak yang tidak terkait, jadwal pemeriksaan (`404`); mengubah data anak, pengukuran, riwayat jajan, biaya, atau status pembayaran home service maupun konsultasi (`403`) |
| Admin (`role = admin`) | profil sendiri kecuali field terkunci; `GET /api/admin/akun` (dokter dan petugas, per `status_akun`, tanpa field privat); `PATCH /api/admin/akun/:id` hanya `status_akun` (`aktif`/`ditolak`, alasan wajib kalau ditolak) dan `alasan_penolakan`; `GET /api/admin/ringkasan` dan `/api/ringkasan-saya` (angka saja); memantau aktivitas tanpa data kesehatan, hanya baca: `/api/admin/pantau/konsultasi`, `/kunjungan`, `/jadwal`, `/pengukuran` (nama anak disamarkan, nama orang tua utuh) dan `/api/admin/faskes[/:id]` | mengubah apa pun di luar verifikasi akun: role, email, kata sandi, atau field lain akun orang lain, status admin lain atau dirinya sendiri, akun orang tua (`403`); profil akun lain lewat `/api/auth/records/:id` (`404`); record mentah anak, pengukuran, riwayat jajan, jadwal, konsultasi, pesan, pesanan (daftar kosong, detail `404`); berat, tinggi, IMT, z-score, status gizi, topik, pertanyaan, isi pesan, keluhan, alamat lengkap, tanggal lahir, nama anak utuh (tidak pernah dikirim; alasan: UU 27/2022 tentang Pelindungan Data Pribadi, data kesehatan dan data anak adalah data pribadi spesifik); aksi peran lain (`403`); dashboard (`404`) |
| Superuser (bukan role) | dashboard PocketBase dari jaringan lokal: membuat akun admin, mengelola artikel dan fasilitas | tidak dibuka di gateway (`404`) |
| Semua peran yang login | `GET /api/ringkasan-saya` (angka sesuai peran); orang tua dan dokter menandai konsultasinya dibaca, orang tua menandai pengajuan faskes dan home service miliknya dilihat | menandai data pihak lain (`404`); semua `/api/admin/*` termasuk `/api/admin/pantau/*` dan `/api/admin/faskes` selain admin (`403`); `role: admin` saat daftar (`400`) |

Catatan penerapan:
- Pesanan home service yang ditolak dicatat di `rejected_by`, bukan `doctor`, jadi dokter yang
  menolak tetap bisa melihat pesanan itu tetapi tidak mendapat akses ke data anak.
- Field yang disembunyikan (data selain data dasar untuk petugas, alamat lengkap untuk dokter sebelum
  menerima) dihapus dari respons oleh hook `onRecordEnrich`.
- Perubahan rule ini ada di migrasi `1796601300_matriks_akses.js`, lalu diperbarui oleh migrasi
  `1796601500` sampai `1796602100` (status akun, penghubungan faskes, slot layanan, profil dokter,
  home service dan konsultasi memilih dokter, jadwal wajib). Semuanya punya fungsi down.
- Role admin ditambah migrasi `1796602400_peran_admin.js` tanpa mengubah rule collection mana pun:
  tidak ada rule yang menyebut role admin, sehingga admin otomatis tidak bisa membaca data anak,
  pengukuran, jadwal, konsultasi, atau pesanan. Fungsi down menghapus semua akun admin lalu nilai
  `admin` dari `users.role`.
- Data lama saat migrasi: anak yang dulu punya `facility_id` menjadi pengajuan `menunggu` dan
  `facility_id`-nya dikosongkan (anak demo Raka dan Salsa langsung `diterima` di UPTD Puskesmas Dago);
  home service `menunggu` tanpa dokter dibatalkan dengan catatan; konsultasi `terbuka` tanpa dokter
  ditutup dengan `catatan_sistem`; jadwal lama menjadi `tambahan` dan pengukuran lama
  `catatan_orang_tua`. Semua akun yang sudah ada menjadi `aktif`.

### Riwayat jajan dari CekJajan (MandaBita)

Hasil penilaian jajanan dari CekJajan (Kelompok MandaBita) bisa disimpan per anak di collection
`snack_logs` (migrasi `1796601400_riwayat_jajan.js`):

| Field | Isi |
|---|---|
| `child`, `eaten_at` | anak dan tanggal makan (tidak boleh di masa depan) |
| `name` | nama jajanan |
| `serving_size`, `serving_unit` | takaran saji dan satuannya (`g` atau `ml`), harus lebih dari 0 |
| `portions` | jumlah takaran saji yang dimakan, harus lebih dari 0 (boleh pecahan) |
| `gula_g`, `natrium_mg`, `lemak_g` | angka label gizi **per takaran saji**, sama dengan yang dikirim ke CekJajan; tidak boleh negatif |
| `cekjajan_result` | respons CekJajan apa adanya (JSON, wajib) |
| `nutri_level`, `ringkasan` | field ringkas dari respons CekJajan (diisi otomatis bila kosong) |
| `source` | selalu `CekJajan (MandaBita)` (diisi server) |

`GET /api/snack-summary?child=ID&from=YYYY-MM-DD&to=YYYY-MM-DD` (bawaan 7 hari terakhir sampai hari
ini, WIB) mengembalikan untuk gula, natrium, dan lemak:
- total dan rata-rata per hari (nilai per sajian dikali jumlah porsi; rata-rata = total dibagi jumlah
  hari dalam rentang),
- jajanan penyumbang terbesar (nama jajanan yang sama digabung),
- batas anjuran sesuai usia anak pada tanggal `to` dan jenis kelaminnya, beserta persentasenya,
- jumlah jajanan dan porsi, rekomendasi sederhana, dan label bahwa ini **perkiraan dari jajanan yang
  dicatat, bukan seluruh asupan anak**.

Batas anjuran ada di satu file, `growth-service/pb_hooks/batas_anjuran.js`, beserta sumber dan tahunnya:

| Zat | Sumber | Keterangan |
|---|---|---|
| Natrium | AKG, Permenkes RI No. 28 Tahun 2019, Lampiran I Tabel 3 | angka kecukupan per kelompok usia (misalnya 800 mg untuk 1-3 tahun, 900 mg untuk 4-6 tahun); **bukan batas maksimum** |
| Lemak total | AKG, Permenkes RI No. 28 Tahun 2019, Lampiran I Tabel 1 | angka kecukupan (misalnya 45 g untuk 1-3 tahun); bukan batas maksimum |
| Gula | WHO, Guideline: Sugars intake for adults and children (2015) | gula bebas kurang dari 10% energi; gram = energi AKG 2019 x 10% / 4 (misalnya 1400 kkal → 35 g untuk 4-6 tahun). Label gizi mencantumkan gula total, jadi ini perkiraan kasar |
| Gula, usia di bawah 2 tahun | tidak ada angka resmi yang dipakai | `null`, tidak dibandingkan |

Mulai usia 10 tahun angka AKG dibedakan menurut jenis kelamin. Usia di luar tabel (lebih dari
29 tahun) menghasilkan `null` untuk semua zat. Rekomendasi memakai ambang aturan aplikasi: di bawah
50%, 50% ke atas, dan 100% ke atas dari batas (ambang ini hanya untuk memilih kalimat, bukan angka
kesehatan).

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
menambah atau mengubah (klien publik mendapat `403`). Siapa yang boleh melihat dan mengubah data
lain mengikuti matriks akses di atas. Request ke `/api/children`, `/api/measurements`,
`/api/appointments`, `/api/home-visits`, `/api/consultations`, `/api/consultation-messages`,
`/api/snack-logs`, `/api/snack-summary`, profil akun (`GET`/`PATCH`/`DELETE /api/auth/records/:id`,
`GET /api/auth/records`), dan penulisan ke `/api/facility-services` tanpa header `Authorization`
langsung dibalas `401` oleh gateway (kecuali preflight `OPTIONS`). Endpoint ini tidak di-cache gateway.

Penjagaannya dua lapis: rule PocketBase menentukan siapa yang bisa **melihat** data (data milik akun
lain dibalas `404`), sedangkan hook (`growth-service/pb_hooks/akses.js` dan `aturan.js`) memeriksa
peran, kepemilikan anak, field yang boleh diubah, dan perpindahan status (dibalas `403` dengan pesan
berbahasa Indonesia).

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
| 401 | header `X-API-Key` berisi key yang tidak terdaftar atau sudah dicabut (dibalas gateway) | `API key tidak valid. Hubungi tim JejakTumbuh ...` |
| 403 | menambah artikel atau fasilitas tanpa hak admin, atau menghapus jadwal/pesanan/konsultasi | `Only superusers can perform this action.` |
| 403 | peran tidak sesuai, anak milik akun lain, field atau status yang tidak boleh diubah | `Hanya akun orang tua yang bisa membuat jadwal pemeriksaan.` |
| 409 | dua dokter membalas konsultasi yang sama bersamaan | `Konsultasi ini baru saja ditangani dokter lain.` |
| 503 | recommendation-service tidak bisa dihubungi saat mengecek `facility_id` | `Data fasilitas sedang tidak bisa dicek. Coba lagi sebentar.` |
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

Akun demo untuk pengujian (dibuat oleh migrasi `1796600100_akun_demo.js` dan `1796600800_peran_pengguna.js`):

| Email | Password | Peran | Isi |
|---|---|---|---|
| demo@jejaktumbuh.id | demo12345 | orang_tua | Raka (balita, lahir 1 Nov 2024) dan Salsa (8 tahun, lahir 15 Agu 2018), masing-masing dengan riwayat pengukuran |
| petugas.dago@jejaktumbuh.id | petugas12345 | petugas | terhubung ke UPTD Puskesmas Dago (`fspkmdago000001`) |
| dokter@jejaktumbuh.id | dokter12345 | dokter | "dr. Demo JejakTumbuh": home service dan konsultasi |
| dokter.kedua@jejaktumbuh.id | dokter12345 | dokter | "dr. Contoh Kedua": hanya konsultasi (migrasi `1796602300_profil_dokter_konsultasi.js`) |
| admin.demo@jejaktumbuh.id | admin12345 | admin | "Admin Demo JejakTumbuh (data contoh)", aktif (migrasi `1796602400_peran_admin.js`) |

Nama, akun, dan angka pengukuran akun demo adalah data contoh, bukan orang atau data anak sungguhan.
Akun petugas, dokter, dan admin lain dibuat superuser lewat dashboard PocketBase (isi `role` dan, untuk petugas,
`facility_id`).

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
| Fasilitas kesehatan | 12 fasilitas di Kota Bandung yang dikumpulkan tim (`recommendation-service/data/facilities.json`). Jadwal dan nomor telepon dapat berubah, jadi sebaiknya dikonfirmasi ke fasilitas. ID fasilitas tetap diberikan migrasi `1796600700_id_tetap_fasilitas.js` |
| Layanan fasilitas (`facility_services`) | Diisi petugas fasilitas lewat API. **Data contoh** (migrasi `1796601700_slot_layanan.js`): layanan rutin "Penimbangan dan pengukuran anak" UPTD Puskesmas Dago (`lydagorutin0001`), Sen-Kam 07:30-11:00 dan Jum-Sab 07:30-10:00, slot 30 menit, kuota 5, biaya belum dicantumkan. Angka ini disepakati tim sebagai contoh, bukan jadwal resmi puskesmas |
| Profil dan jadwal praktik dokter demo | **Data contoh** (migrasi `1796601800_profil_dokter.js`): "Dokter umum (data contoh)", Coblong, Kota Bandung, Rp150.000, Sen-Jum 15:00-18:00, slot 60 menit, kuota 1. Bukan dokter sungguhan |
| Tempat praktik, biaya konsultasi, dan jam konsultasi dokter contoh | **Data contoh** (migrasi `1796602300_profil_dokter_konsultasi.js`): dokter demo "Praktik dokter demo, Coblong, Kota Bandung (data contoh)", Rp50.000, konsultasi Sen-Jum 19:00-21:00 WIB; dokter contoh kedua "Klinik contoh JejakTumbuh, Kota Bandung (data contoh)", biaya belum dicantumkan, konsultasi Sen-Sab 07:00-12:00 WIB. Angka dan jam dibuat tim sebagai contoh, bukan tarif atau jadwal sungguhan |
| Jadwal, home service, konsultasi | Dibuat pengguna lewat API (jadwal wajib dibuat cron). Biaya home service dari profil dokter dan pembayarannya hanya simulasi |
| Frekuensi jadwal wajib | Keputusan tim (sebulan sekali), merujuk anjuran Buku KIA 2024, https://kesprimkom.kemkes.go.id/assets/uploads/contents/others/Buku_KIA_2024.pdf |
| Panduan ukur mandiri (`panduan_ukur.js`) | Permenkes RI No. 2 Tahun 2020 (Lampiran BAB II, posisi ukur dan koreksi 0,7 cm); Keputusan Dirjen Kesehatan Primer dan Komunitas No. HK.02.02/B/576/2025 tentang Petunjuk Teknis Pemantauan Pertumbuhan (Lampiran 1, langkah menimbang dan mengukur); Buku KIA 2024. URL lengkap ada di respons endpoint |
| Akun petugas dan dokter demo | Data contoh (fiktif) dari migrasi `1796600800_peran_pengguna.js` |
| Riwayat jajan | Dicatat orang tua dari hasil penilaian CekJajan (Kelompok MandaBita); `source` = `CekJajan (MandaBita)` |
| Batas anjuran natrium dan lemak (ringkasan jajan) | Permenkes RI No. 28 Tahun 2019 tentang Angka Kecukupan Gizi yang Dianjurkan untuk Masyarakat Indonesia, Lampiran I Tabel 1 dan 3, https://peraturan.go.id/files/bn956-2019.pdf |
| Batas anjuran gula (ringkasan jajan) | WHO (2015), Guideline: Sugars intake for adults and children, https://www.who.int/publications/i/item/9789241549028, dikonversi dengan energi AKG 2019 |

Perhitungan diuji dengan contoh dari dokumen perhitungan WHO dan nilai kolom SD tabel WHO. Aturan
peran, matriks akses, dan perpindahan status (`aturan.js`), ringkasan jajan (`jajan.js`), slot layanan
(`slot.js`), jadwal wajib (`jadwal_wajib.js`), dan panduan ukur (`panduan_ukur.js`: setiap bagian
punya sumber) diuji tanpa PocketBase:

```bash
node --test growth-service/tests/growth.test.js growth-service/tests/aturan.test.js growth-service/tests/jajan.test.js growth-service/tests/slot.test.js growth-service/tests/jadwal_wajib.test.js growth-service/tests/panduan_ukur.test.js growth-service/tests/ringkasan.test.js growth-service/tests/pantau.test.js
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

**CI:** setiap push dan pull request menjalankan `.github/workflows/ci.yml`: tes perhitungan dan
aturan peran (`node --test`), `docker compose config` (dengan dan tanpa tunnel), `nginx -t` memakai image
gateway yang sama, dan `shellcheck` untuk skrip deploy dan backup. Deploy hanya dilakukan kalau CI hijau.

Migrasi baru di `pb_migrations/` dijalankan otomatis saat container PocketBase dinyalakan ulang.

Akun admin dashboard (opsional, hanya dari jaringan lokal):

```bash
docker compose exec growth-service pocketbase superuser upsert admin@jejaktumbuh.id PasswordKuat123 --dir=/pb_data
docker compose exec recommendation-service pocketbase superuser upsert admin@jejaktumbuh.id PasswordKuat123 --dir=/pb_data
```

> Jangan commit `.env` atau `TUNNEL_TOKEN` ke GitHub.
