"""Proyeksi kapasitas JejakTumbuh dari hasil uji beban k6.

Model antrean M/M/c:
- Kedatangan request diasumsikan proses Poisson. Kalau N pengguna aktif masing-masing mengirim
  request secara acak dengan laju lambda_1 (request/detik), gabungannya juga Poisson dengan
  laju lambda = N x lambda_1.
- Waktu layanan S diambil dari rata-rata waktu respons uji 1 pengguna (tanpa antrean),
  sehingga laju layanan satu server mu = 1 / S.
- c = jumlah server paralel. Default 1 karena setiap PocketBase dibatasi 0,5 CPU (perkiraan aman).
- Utilisasi rho = lambda / (c x mu). Peluang request harus antre dihitung dengan rumus Erlang C,
  lalu waktu tunggu rata-rata Wq = C / (c x mu - lambda) dan waktu respons W = Wq + S.
- Jumlah pengguna bersamaan maksimum adalah N terbesar dengan rho <= batas utilisasi (default 80%).

Catatan: waktu respons yang diukur dari laptop sudah termasuk waktu jaringan, jadi S sedikit
lebih besar dari waktu kerja server yang sebenarnya. Hasilnya cenderung aman (meremehkan kapasitas).

Pemakaian (dari folder jejaktumbuh-backend):
  python scripts/kapasitas.py scripts/loadtest/hasil-1vu.json scripts/loadtest/hasil-10vu.json scripts/loadtest/hasil-50vu.json
  python scripts/kapasitas.py hasil-*.json --laju-pengguna 0.1 --server 1 --batas 0.8
"""

import argparse
import glob
import json
import math
import sys

ENDPOINT = [
    ("waktu_articles", "GET /api/articles"),
    ("waktu_facilities", "GET /api/facilities"),
    ("waktu_measurements", "POST /api/measurements"),
]


def nilai(data, metrik, kunci, bawaan=0.0):
    m = data.get("metrics", {}).get(metrik)
    if not m:
        return bawaan
    # k6 baru menyimpan angka di "values", versi lama langsung di objek metrik
    v = m.get("values", m)
    return float(v.get(kunci, bawaan))


def baca(path):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    info = data.get("jejaktumbuh", {})
    per_endpoint = {nama: nilai(data, nama, "avg") for nama, _ in ENDPOINT}
    return {
        "file": path,
        "vus": int(info.get("vus", 0)),
        "durasi": info.get("durasi", "-"),
        "target": info.get("base_url", "-"),
        "per_endpoint": per_endpoint,
        "p95": {nama: nilai(data, nama, "p(95)") for nama, _ in ENDPOINT},
        "rata_ms": sum(per_endpoint.values()) / len(per_endpoint),
        "laju_req": nilai(data, "http_reqs", "rate"),
        "jumlah_req": int(nilai(data, "http_reqs", "count")),
        "ditolak_429": int(nilai(data, "ditolak_429", "count")),
        "gagal_lain": nilai(data, "gagal_selain_429", "rate"),
    }


def erlang_c(c, a):
    """Peluang request harus menunggu (Erlang C) untuk c server dan beban a = lambda/mu."""
    if a >= c:
        return 1.0
    jumlah = sum(a**k / math.factorial(k) for k in range(c))
    ekor = a**c / math.factorial(c) * c / (c - a)
    return ekor / (jumlah + ekor)


def proyeksi(n, laju_pengguna, s_detik, c):
    lam = n * laju_pengguna
    mu = 1.0 / s_detik
    a = lam / mu
    rho = a / c
    if rho >= 1:
        return lam, rho, 1.0, math.inf, math.inf
    pw = erlang_c(c, a)
    wq = pw / (c * mu - lam)
    return lam, rho, pw, wq, wq + s_detik


def poisson(k, lam):
    """Peluang tepat k kedatangan dalam satu detik bila rata-ratanya lam."""
    return math.exp(-lam) * lam**k / math.factorial(k)


def ms(x):
    return "tak hingga" if math.isinf(x) else f"{x * 1000:.1f}"


def tabel(judul, kolom, baris):
    print(f"\n### {judul}\n")
    print("| " + " | ".join(kolom) + " |")
    print("|" + "|".join("---" for _ in kolom) + "|")
    for b in baris:
        print("| " + " | ".join(str(x) for x in b) + " |")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    p = argparse.ArgumentParser(description="Proyeksi kapasitas JejakTumbuh (Poisson + Erlang C)")
    p.add_argument("file", nargs="+", help="file hasil k6 (hasil-1vu.json dan lainnya)")
    p.add_argument("--laju-pengguna", type=float, default=0.1,
                   help="request per detik dari satu pengguna aktif (default 0.1 = satu request tiap 10 detik)")
    p.add_argument("--server", type=int, default=1, help="jumlah server paralel c (default 1)")
    p.add_argument("--batas", type=float, default=0.8, help="batas utilisasi aman (default 0.8)")
    p.add_argument("--n", default="1,5,10,25,50,100,200,500",
                   help="daftar jumlah pengguna aktif yang diproyeksikan")
    p.add_argument("--poisson-n", type=int, default=50,
                   help="jumlah pengguna aktif untuk tabel distribusi Poisson (default 50)")
    arg = p.parse_args()

    files = []
    for pola in arg.file:
        files.extend(sorted(glob.glob(pola)) or [pola])
    hasil = sorted((baca(f) for f in files), key=lambda h: h["vus"])
    if not hasil:
        sys.exit("Tidak ada file hasil.")

    dasar = hasil[0]
    if dasar["vus"] != 1:
        print(f"Peringatan: tidak ada hasil uji 1 pengguna. Waktu layanan diambil dari uji {dasar['vus']} pengguna,"
              " yang mungkin sudah termasuk waktu antre.")
    s = dasar["rata_ms"] / 1000.0
    mu = 1.0 / s
    c = arg.server

    print("## Proyeksi kapasitas JejakTumbuh")
    print(f"\nTarget uji: {dasar['target']}")

    tabel("Hasil uji beban", ["Pengguna (VU)", "Durasi", "Request", "Request/detik",
                              "Rata-rata respons (ms)", "Ditolak 429", "Gagal lain"],
          [[h["vus"], h["durasi"], h["jumlah_req"], f"{h['laju_req']:.2f}", f"{h['rata_ms']:.1f}",
            h["ditolak_429"], f"{h['gagal_lain'] * 100:.2f}%"] for h in hasil])

    tabel("Waktu respons per endpoint (rata-rata / p95, ms)", ["Endpoint"] + [f"{h['vus']} VU" for h in hasil],
          [[label] + [f"{h['per_endpoint'][nama]:.1f} / {h['p95'][nama]:.1f}" for h in hasil]
           for nama, label in ENDPOINT])

    tabel("Parameter model", ["Parameter", "Nilai", "Keterangan"], [
        ["S (waktu layanan)", f"{s * 1000:.1f} ms", f"rata-rata 3 endpoint, uji {dasar['vus']} pengguna"],
        ["mu (laju layanan per server)", f"{mu:.2f} request/detik", "1 / S"],
        ["c (server paralel)", c, "PocketBase dibatasi 0,5 CPU per container"],
        ["lambda_1 (laju 1 pengguna aktif)", f"{arg.laju_pengguna} request/detik",
         f"asumsi: satu request tiap {1 / arg.laju_pengguna:.0f} detik"],
        ["Kedatangan", "Poisson", "lambda = N x lambda_1"],
        ["Batas utilisasi aman", f"{arg.batas * 100:.0f}%", ""],
    ])

    # Distribusi Poisson: berapa request datang dalam satu detik untuk poisson_n pengguna aktif.
    # Baris ditampilkan sampai peluang kumulatif mencapai 99,9%.
    lam_p = arg.poisson_n * arg.laju_pengguna
    baris_p, kumulatif, k = [], 0.0, 0
    while kumulatif < 0.999 and k <= 1000:
        pk = poisson(k, lam_p)
        kumulatif += pk
        baris_p.append([k, f"{pk * 100:.2f}%", f"{kumulatif * 100:.2f}%", f"{max(0.0, 1 - kumulatif) * 100:.2f}%"])
        k += 1
    tabel(f"Distribusi Poisson kedatangan per detik (N = {arg.poisson_n}, lambda = {lam_p:.2f} request/detik)",
          ["k request dalam 1 detik", "P(X = k)", "P(X <= k)", "P(X > k)"], baris_p)
    if c * mu > k - 1:
        print(f"\nDalam 1 detik server sanggup melayani kira-kira {c * mu:.0f} request, di atas k terbesar pada "
              f"tabel ({k - 1}), jadi lonjakan acak dari {arg.poisson_n} pengguna aktif masih terlayani.")
    else:
        print(f"\nDalam 1 detik server hanya sanggup melayani kira-kira {c * mu:.0f} request, kurang dari k terbesar "
              f"pada tabel ({k - 1}), jadi lonjakan acak dari {arg.poisson_n} pengguna aktif akan membuat antrean.")

    n_maks = math.floor(arg.batas * c * mu / arg.laju_pengguna)
    daftar_n = sorted({int(x) for x in arg.n.split(",") if x.strip()} | {n_maks, n_maks + 1})
    baris = []
    for n in daftar_n:
        lam, rho, pw, wq, w = proyeksi(n, arg.laju_pengguna, s, c)
        if rho >= 1:
            status = "kelebihan beban"
        elif rho > arg.batas:
            status = "waspada"
        else:
            status = "aman"
        tanda = " (maks)" if n == n_maks else ""
        baris.append([f"{n}{tanda}", f"{lam:.2f}", f"{rho * 100:.1f}%", f"{pw * 100:.1f}%", ms(wq), ms(w), status])
    tabel("Proyeksi M/M/c (Erlang C)", ["Pengguna aktif N", "lambda (req/detik)", "Utilisasi rho",
                                        "Peluang antre (Erlang C)", "Wq tunggu (ms)", "W respons (ms)", "Status"],
          baris)

    print(f"\n**Kesimpulan:** dengan waktu layanan {s * 1000:.1f} ms dan asumsi tiap pengguna aktif mengirim "
          f"{arg.laju_pengguna} request/detik, server melayani sampai **{n_maks} pengguna aktif bersamaan** "
          f"sebelum utilisasi melewati {arg.batas * 100:.0f}%. Di atas itu antrean memanjang cepat; "
          "pembatas request di gateway (10 request/detik per IP, antrean 20) menahan lonjakan "
          "supaya PocketBase tidak kehabisan memori.")


if __name__ == "__main__":
    main()
