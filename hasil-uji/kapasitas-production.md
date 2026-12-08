## Proyeksi kapasitas JejakTumbuh

Target uji: http://192.168.1.100:8081/api

### Hasil uji beban

| Pengguna (VU) | Durasi | Request | Request/detik | Rata-rata respons (ms) | Ditolak 429 | Gagal lain |
|---|---|---|---|---|---|---|
| 1 | 60s | 180 | 2.91 | 9.7 | 0 | 0.00% |

### Waktu respons per endpoint (rata-rata / p95, ms)

| Endpoint | 1 VU |
|---|---|
| GET /api/articles | 5.9 / 7.6 |
| GET /api/facilities | 4.6 / 6.4 |
| POST /api/measurements | 18.6 / 27.6 |

### Parameter model

| Parameter | Nilai | Keterangan |
|---|---|---|
| S (waktu layanan) | 9.7 ms | rata-rata 3 endpoint, uji 1 pengguna |
| mu (laju layanan per server) | 103.30 request/detik | 1 / S |
| c (server paralel) | 1 | PocketBase dibatasi 0,5 CPU per container |
| lambda_1 (laju 1 pengguna aktif) | 0.1 request/detik | asumsi: satu request tiap 10 detik |
| Kedatangan | Poisson | lambda = N x lambda_1 |
| Batas utilisasi aman | 80% |  |

### Distribusi Poisson kedatangan per detik (N = 50, lambda = 5.00 request/detik)

| k request dalam 1 detik | P(X = k) | P(X <= k) | P(X > k) |
|---|---|---|---|
| 0 | 0.67% | 0.67% | 99.33% |
| 1 | 3.37% | 4.04% | 95.96% |
| 2 | 8.42% | 12.47% | 87.53% |
| 3 | 14.04% | 26.50% | 73.50% |
| 4 | 17.55% | 44.05% | 55.95% |
| 5 | 17.55% | 61.60% | 38.40% |
| 6 | 14.62% | 76.22% | 23.78% |
| 7 | 10.44% | 86.66% | 13.34% |
| 8 | 6.53% | 93.19% | 6.81% |
| 9 | 3.63% | 96.82% | 3.18% |
| 10 | 1.81% | 98.63% | 1.37% |
| 11 | 0.82% | 99.45% | 0.55% |
| 12 | 0.34% | 99.80% | 0.20% |
| 13 | 0.13% | 99.93% | 0.07% |

Dalam 1 detik server sanggup melayani kira-kira 103 request, di atas k terbesar pada tabel (13), jadi lonjakan acak dari 50 pengguna aktif masih terlayani.

### Proyeksi M/M/c (Erlang C)

| Pengguna aktif N | lambda (req/detik) | Utilisasi rho | Peluang antre (Erlang C) | Wq tunggu (ms) | W respons (ms) | Status |
|---|---|---|---|---|---|---|
| 1 | 0.10 | 0.1% | 0.1% | 0.0 | 9.7 | aman |
| 5 | 0.50 | 0.5% | 0.5% | 0.0 | 9.7 | aman |
| 10 | 1.00 | 1.0% | 1.0% | 0.1 | 9.8 | aman |
| 25 | 2.50 | 2.4% | 2.4% | 0.2 | 9.9 | aman |
| 50 | 5.00 | 4.8% | 4.8% | 0.5 | 10.2 | aman |
| 100 | 10.00 | 9.7% | 9.7% | 1.0 | 10.7 | aman |
| 200 | 20.00 | 19.4% | 19.4% | 2.3 | 12.0 | aman |
| 500 | 50.00 | 48.4% | 48.4% | 9.1 | 18.8 | aman |
| 826 (maks) | 82.60 | 80.0% | 80.0% | 38.6 | 48.3 | aman |
| 827 | 82.70 | 80.1% | 80.1% | 38.9 | 48.5 | waspada |

**Kesimpulan:** dengan waktu layanan 9.7 ms dan asumsi tiap pengguna aktif mengirim 0.1 request/detik, server melayani sampai **826 pengguna aktif bersamaan** sebelum utilisasi melewati 80%. Di atas itu antrean memanjang cepat; pembatas request di gateway (10 request/detik per IP, antrean 20) menahan lonjakan supaya PocketBase tidak kehabisan memori.

## Perbandingan production (STB) dan staging (WSL2 di laptop)

Production diuji dari laptop lewat jaringan lokal ke `http://192.168.1.100:8081/api` (tidak lewat
Cloudflare), 8 Desember 2026, 60 detik per skenario. Production hanya diuji sampai 10 pengguna
karena STB juga menjalankan KatalogKu. Angka staging dari `kapasitas-staging.md`.

### Hasil uji beban

| Skenario | Request | Request/detik | Rata-rata 3 endpoint (ms) | p95 semua request (ms) | 429 | Gagal lain |
|---|---|---|---|---|---|---|
| Staging 1 VU | 183 | 2.99 | 5.1 | 14.4 | 0 | 0.00% |
| Production 1 VU | 180 | 2.91 | 9.7 | 27.1 | 0 | 0.00% |
| Staging 10 VU | 1773 | 29.23 | 6.0 | 15.3 | 0 | 0.00% |
| Production 10 VU | 1746 | 27.43 | 14.4 | 38.4 | 0 | 0.00% |

### Waktu respons per endpoint (rata-rata / p95, ms)

| Endpoint | Staging 1 VU | Production 1 VU | Staging 10 VU | Production 10 VU |
|---|---|---|---|---|
| GET /api/articles | 3.8 / 5.4 | 5.9 / 7.6 | 4.1 / 8.3 | 6.5 / 13.0 |
| GET /api/facilities | 2.6 / 4.4 | 4.6 / 6.4 | 3.4 / 7.4 | 5.3 / 11.2 |
| POST /api/measurements | 8.8 / 15.6 | 18.6 / 27.6 | 10.5 / 22.2 | 31.3 / 89.7 |

### Kapasitas (M/M/1, lambda_1 = 0,1 request/detik, batas utilisasi 80%)

| Parameter | Staging | Production | Production / staging |
|---|---|---|---|
| S (waktu layanan, uji 1 VU) | 5.1 ms | 9.7 ms | 1,9x lebih lambat |
| mu = 1/S | 196 request/detik | 103 request/detik | 0,53x |
| Pengguna aktif maksimum | 1568 | 826 | 0,53x |
| Pengguna aktif maksimum bila semua request POST /api/measurements | sekitar 900 (S = 8,8 ms) | sekitar 430 (S = 18,6 ms) | 0,48x |

Catatan:

- S production sudah termasuk waktu jaringan lokal dari laptop ke STB, sedangkan staging diuji
  ke `localhost`. Bacaan yang di-cache Nginx hanya sekitar 2 ms lebih lambat di STB, jadi waktu
  jaringan ditambah Nginx di STB paling banyak sekitar 2 ms per request. Kapasitas production
  sebenarnya sedikit di atas 826.
- Endpoint yang paling melambat adalah POST /api/measurements (8,8 menjadi 18,6 ms). Endpoint ini
  menulis SQLite ke penyimpanan STB dan menghitung z-score dengan CPU STB yang lebih lemah.
- Pada 10 VU production, model M/M/1 memperkirakan utilisasi 27% dan W sekitar 13 ms; hasil uji
  14,4 ms. Model cukup cocok di STB. Di staging, model justru pesimis pada 50 VU (perkiraan
  sekitar 19 ms, hasil uji 5,4 ms).
- Pada 10 VU production, median POST /api/measurements tetap 15,0 ms, tetapi p95 naik ke 89,7 ms
  dan maksimumnya 817 ms. Sebagian kecil penulisan harus menunggu (SQLite hanya mengizinkan satu
  penulis sekaligus, dan STB berbagi CPU dengan KatalogKu). Masih jauh di bawah batas lulus
  p95 < 2 detik.
