# Uji beban dan proyeksi kapasitas

Skrip `jejaktumbuh.js` (k6) mensimulasikan orang tua yang memakai aplikasi: membaca artikel,
mencari fasilitas, dan mencatat pengukuran anak, lalu jeda 1 detik. Login memakai akun demo.
Pengukuran dicatat ke anak khusus "Uji Beban" (8 tahun) yang dibuat di awal dan dihapus di akhir
uji, jadi data akun demo tetap bersih.

Hanya uji API JejakTumbuh sendiri. Jangan arahkan skrip ini ke API kelompok lain.

## Memasang k6 (laptop Windows)

```powershell
winget install k6 --source winget
k6 version
```

Kalau `winget` tidak ada, unduh file zip Windows dari https://github.com/grafana/k6/releases
dan jalankan `k6.exe` dari folder hasil ekstrak.

## Skenario

Kalau staging berada di VM terpisah, ganti `localhost` dengan IP VM.

### Staging (WSL2 di laptop): 1, 10, dan 50 pengguna

Jalankan dari folder `jejaktumbuh-backend` di PowerShell. Hasil disimpan di `hasil-uji/`.

```powershell
mkdir hasil-uji -Force
k6 run -e BASE_URL=http://localhost:8081/api -e VUS=1  -e DURASI=60s -e HASIL=hasil-uji/hasil-staging-1vu.json  scripts/loadtest/jejaktumbuh.js
k6 run -e BASE_URL=http://localhost:8081/api -e VUS=10 -e DURASI=60s -e HASIL=hasil-uji/hasil-staging-10vu.json scripts/loadtest/jejaktumbuh.js
k6 run -e BASE_URL=http://localhost:8081/api -e VUS=50 -e DURASI=60s -e HASIL=hasil-uji/hasil-staging-50vu.json scripts/loadtest/jejaktumbuh.js
```

Uji ke `localhost` tidak melewati jaringan sungguhan dan memakai CPU laptop, jadi waktu responsnya
lebih kecil dari STB. Angka kapasitas dari staging adalah batas atas.

Dari jaringan lokal, setiap pengguna virtual diberi IP berbeda lewat header `CF-Connecting-IP`
(`SIMULASI_IP=1`, bawaan). Dengan begitu pembatas request per IP di gateway memperlakukan mereka
sebagai pengguna berbeda, seperti di dunia nyata. Tanpa ini, 50 pengguna dari satu laptop akan
terhitung satu IP dan sebagian besar ditolak 429.

### Uji pembatas request (buffer dan 429)

Semua pengguna virtual memakai IP laptop yang sama, sehingga melewati batas 10 request/detik:

```powershell
k6 run -e BASE_URL=http://localhost:8081/api -e VUS=20 -e DURASI=20s -e SIMULASI_IP=0 -e HASIL=hasil-uji/uji-limit-staging.json scripts/loadtest/jejaktumbuh.js
```

Baris `ditolak 429` harus lebih dari 0, dan `gagal lain` tetap 0%. Artinya kelebihan request
ditolak rapi di gateway, bukan membuat server macet. Hasil ini tidak dipakai untuk menghitung
kapasitas.

### STB production: maksimal 10 pengguna

STB juga menjalankan KatalogKu, jadi cukup skenario ringan:

```powershell
k6 run -e BASE_URL=https://jejaktumbuh.stei.fun/api -e VUS=1  -e DURASI=30s -e HASIL=hasil-uji/hasil-stb-1vu.json  scripts/loadtest/jejaktumbuh.js
k6 run -e BASE_URL=https://jejaktumbuh.stei.fun/api -e VUS=10 -e DURASI=30s -e HASIL=hasil-uji/hasil-stb-10vu.json scripts/loadtest/jejaktumbuh.js
```

Lewat Cloudflare, header `CF-Connecting-IP` diisi Cloudflare dengan IP laptop, jadi semua VU
terhitung satu IP. Pada 10 VU lajunya sekitar 25 request/detik, sehingga sebagian request bisa
ditolak 429. Itu perilaku yang diharapkan dari pembatas request. Waktu respons lewat internet juga
termasuk waktu jaringan (Cloudflare), jadi lebih besar daripada di VM.

## Membaca hasil

Setiap uji menampilkan rata-rata, median, dan p95 waktu respons per endpoint, jumlah request,
jumlah 429, dan persentase gagal lain, lalu menyimpan ringkasan lengkap ke file `HASIL`.
Uji dianggap lulus kalau gagal selain 429 di bawah 1% dan 95% request selesai di bawah 2 detik.

## Proyeksi kapasitas

Dari folder `jejaktumbuh-backend`:

```powershell
python scripts/kapasitas.py hasil-uji/hasil-staging-1vu.json hasil-uji/hasil-staging-10vu.json hasil-uji/hasil-staging-50vu.json
```

Hasilnya berupa tabel Markdown yang bisa langsung disalin ke laporan:

1. hasil uji beban tiap skenario,
2. waktu respons per endpoint,
3. parameter model: waktu layanan S dari uji 1 pengguna, laju layanan mu = 1/S, jumlah server c,
   dan laju request per pengguna,
4. distribusi Poisson jumlah request per detik untuk N pengguna aktif (bawaan N = 50),
5. proyeksi untuk N pengguna aktif: laju kedatangan Poisson lambda = N x lambda_1, utilisasi,
   peluang antre (Erlang C), waktu tunggu, dan waktu respons,
6. jumlah pengguna bersamaan maksimum sebelum utilisasi melewati 80%.

Asumsi bisa diubah:

```powershell
python scripts/kapasitas.py hasil-uji/hasil-staging-*.json --laju-pengguna 0.2 --server 1 --batas 0.8 --poisson-n 100
```

- `--laju-pengguna`: request per detik dari satu pengguna aktif. Bawaan 0,1 (satu request tiap
  10 detik, kira-kira satu layar dibuka lalu dibaca).
- `--server`: jumlah server paralel. Bawaan 1 karena setiap PocketBase dibatasi 0,5 CPU.
- `--batas`: batas utilisasi aman. Bawaan 0,8.
- `--poisson-n`: jumlah pengguna aktif untuk tabel distribusi Poisson. Bawaan 50.

Simpan output ke file untuk laporan:

```powershell
python scripts/kapasitas.py hasil-uji/hasil-staging-*.json > hasil-uji/kapasitas-staging.md
```
