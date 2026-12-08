## Proyeksi kapasitas JejakTumbuh

Target uji: http://localhost:8081/api

### Hasil uji beban

| Pengguna (VU) | Durasi | Request | Request/detik | Rata-rata respons (ms) | Ditolak 429 | Gagal lain |
|---|---|---|---|---|---|---|
| 1 | 60s | 180 | 2.98 | 5.7 | 0 | 0.00% |
| 10 | 60s | 1773 | 29.27 | 6.1 | 0 | 0.00% |
| 50 | 60s | 8817 | 142.12 | 8.3 | 0 | 0.00% |

### Waktu respons per endpoint (rata-rata / p95, ms)

| Endpoint | 1 VU | 10 VU | 50 VU |
|---|---|---|---|
| GET /api/articles | 5.8 / 8.2 | 6.0 / 13.2 | 8.9 / 18.4 |
| GET /api/facilities | 4.9 / 7.6 | 5.5 / 11.6 | 7.8 / 14.7 |
| POST /api/measurements | 6.2 / 9.2 | 6.7 / 12.6 | 8.3 / 17.0 |

### Parameter model

| Parameter | Nilai | Keterangan |
|---|---|---|
| S (waktu layanan) | 5.7 ms | rata-rata 3 endpoint, uji 1 pengguna |
| mu (laju layanan per server) | 176.69 request/detik | 1 / S |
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

Dalam 1 detik server sanggup melayani kira-kira 177 request, di atas k terbesar pada tabel (13), jadi lonjakan acak dari 50 pengguna aktif masih terlayani.

### Proyeksi M/M/c (Erlang C)

| Pengguna aktif N | lambda (req/detik) | Utilisasi rho | Peluang antre (Erlang C) | Wq tunggu (ms) | W respons (ms) | Status |
|---|---|---|---|---|---|---|
| 1 | 0.10 | 0.1% | 0.1% | 0.0 | 5.7 | aman |
| 5 | 0.50 | 0.3% | 0.3% | 0.0 | 5.7 | aman |
| 10 | 1.00 | 0.6% | 0.6% | 0.0 | 5.7 | aman |
| 25 | 2.50 | 1.4% | 1.4% | 0.1 | 5.7 | aman |
| 50 | 5.00 | 2.8% | 2.8% | 0.2 | 5.8 | aman |
| 100 | 10.00 | 5.7% | 5.7% | 0.3 | 6.0 | aman |
| 200 | 20.00 | 11.3% | 11.3% | 0.7 | 6.4 | aman |
| 500 | 50.00 | 28.3% | 28.3% | 2.2 | 7.9 | aman |
| 1413 (maks) | 141.30 | 80.0% | 80.0% | 22.6 | 28.3 | aman |
| 1414 | 141.40 | 80.0% | 80.0% | 22.7 | 28.3 | waspada |

**Kesimpulan:** dengan waktu layanan 5.7 ms dan asumsi tiap pengguna aktif mengirim 0.1 request/detik, server melayani sampai **1413 pengguna aktif bersamaan** sebelum utilisasi melewati 80%. Di atas itu antrean memanjang cepat; pembatas request di gateway (10 request/detik per IP, antrean 20) menahan lonjakan supaya PocketBase tidak kehabisan memori.
