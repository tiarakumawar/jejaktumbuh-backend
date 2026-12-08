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

Jalankan dari folder ini (`scripts/loadtest`). Ganti `IP_VM` dengan IP dari `multipass info jt-staging`.

### VM staging: 1, 10, dan 50 pengguna

```powershell
cd C:\Users\gisel\Documents\jejaktumbuh\jejaktumbuh-backend\scripts\loadtest
k6 run -e BASE_URL=http://IP_VM:8081/api -e VUS=1  -e DURASI=60s -e HASIL=hasil-vm-1vu.json  jejaktumbuh.js
k6 run -e BASE_URL=http://IP_VM:8081/api -e VUS=10 -e DURASI=60s -e HASIL=hasil-vm-10vu.json jejaktumbuh.js
k6 run -e BASE_URL=http://IP_VM:8081/api -e VUS=50 -e DURASI=60s -e HASIL=hasil-vm-50vu.json jejaktumbuh.js
```

Dari jaringan lokal, setiap pengguna virtual diberi IP berbeda lewat header `CF-Connecting-IP`
(`SIMULASI_IP=1`, bawaan). Dengan begitu pembatas request per IP di gateway memperlakukan mereka
sebagai pengguna berbeda, seperti di dunia nyata. Tanpa ini, 50 pengguna dari satu laptop akan
terhitung satu IP dan sebagian besar ditolak 429.

### Uji pembatas request (buffer dan 429)

Semua pengguna virtual memakai IP laptop yang sama, sehingga melewati batas 10 request/detik:

```powershell
k6 run -e BASE_URL=http://IP_VM:8081/api -e VUS=20 -e DURASI=20s -e SIMULASI_IP=0 -e HASIL=uji-limit-vm.json jejaktumbuh.js
```

Baris `ditolak 429` harus lebih dari 0, dan `gagal lain` tetap 0%. Artinya kelebihan request
ditolak rapi di gateway, bukan membuat server macet. Hasil ini tidak dipakai untuk menghitung
kapasitas.

### STB production: maksimal 10 pengguna

STB juga menjalankan KatalogKu, jadi cukup skenario ringan:

```powershell
k6 run -e BASE_URL=https://jejaktumbuh.stei.fun/api -e VUS=1  -e DURASI=30s -e HASIL=hasil-stb-1vu.json  jejaktumbuh.js
k6 run -e BASE_URL=https://jejaktumbuh.stei.fun/api -e VUS=10 -e DURASI=30s -e HASIL=hasil-stb-10vu.json jejaktumbuh.js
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
python scripts/kapasitas.py scripts/loadtest/hasil-vm-1vu.json scripts/loadtest/hasil-vm-10vu.json scripts/loadtest/hasil-vm-50vu.json
```

Hasilnya berupa tabel Markdown yang bisa langsung disalin ke laporan:

1. hasil uji beban tiap skenario,
2. waktu respons per endpoint,
3. parameter model: waktu layanan S dari uji 1 pengguna, laju layanan mu = 1/S, jumlah server c,
   dan laju request per pengguna,
4. proyeksi untuk N pengguna aktif: laju kedatangan Poisson lambda = N x lambda_1, utilisasi,
   peluang antre (Erlang C), waktu tunggu, dan waktu respons,
5. jumlah pengguna bersamaan maksimum sebelum utilisasi melewati 80%.

Asumsi bisa diubah:

```powershell
python scripts/kapasitas.py scripts/loadtest/hasil-vm-*.json --laju-pengguna 0.2 --server 1 --batas 0.8
```

- `--laju-pengguna`: request per detik dari satu pengguna aktif. Bawaan 0,1 (satu request tiap
  10 detik, kira-kira satu layar dibuka lalu dibaca).
- `--server`: jumlah server paralel. Bawaan 1 karena setiap PocketBase dibatasi 0,5 CPU.
- `--batas`: batas utilisasi aman. Bawaan 0,8.

Simpan output ke file untuk laporan:

```powershell
python scripts/kapasitas.py scripts/loadtest/hasil-vm-*.json > scripts/loadtest/kapasitas-vm.md
```
