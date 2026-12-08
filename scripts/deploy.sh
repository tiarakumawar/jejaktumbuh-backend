#!/usr/bin/env bash
# Deploy JejakTumbuh. Urutan langkahnya sama persis untuk VM staging dan STB production;
# bedanya hanya: tunnel Cloudflare dinyalakan di production saja.
#
# Pemakaian (dari folder jejaktumbuh-backend):
#   bash scripts/deploy.sh staging      # VM staging di laptop, tanpa tunnel
#   bash scripts/deploy.sh production   # STB, dengan tunnel ke https://jejaktumbuh.stei.fun
#
# Jalankan hanya setelah CI di GitHub hijau dan (untuk production) setelah lolos uji di staging.

set -euo pipefail

TIER="${1:-}"
PORT="${PORT:-8081}"                         # port gateway, sama dengan docker-compose.yml
URL_PUBLIK="https://jejaktumbuh.stei.fun/api"
BATAS_TUNGGU="${BATAS_TUNGGU:-120}"          # detik menunggu service siap

case "$TIER" in
  staging)    PROFIL=() ;;
  production) PROFIL=(--profile tunnel) ;;
  *)
    echo "Pemakaian: bash scripts/deploy.sh staging|production" >&2
    exit 1
    ;;
esac

# Pindah ke folder repo (satu tingkat di atas folder scripts)
cd "$(dirname "$0")/.."

langkah() { printf '\n==> %s\n' "$1"; }

# Ambil kode status HTTP sebuah URL (000 kalau tidak bisa terhubung)
kode_http() {
  curl -s -o /dev/null -m 5 -w '%{http_code}' "$1" 2>/dev/null || true
}

langkah "Tier: $TIER"
command -v docker >/dev/null || { echo "Docker belum terpasang." >&2; exit 1; }
command -v curl >/dev/null || { echo "curl belum terpasang (sudo apt install curl)." >&2; exit 1; }

if [ "$TIER" = production ]; then
  # Hanya mengecek token ada; isinya tidak pernah ditampilkan
  if [ ! -f .env ] || ! grep -q '^TUNNEL_TOKEN=..*' .env; then
    echo "File .env dengan TUNNEL_TOKEN belum ada. Tunnel tidak bisa dinyalakan." >&2
    exit 1
  fi
fi

langkah "1. Ambil kode terbaru (git pull)"
git pull --ff-only
echo "Versi kode: $(git log -1 --format='%h %s')"

langkah "2. Cek file docker compose"
docker compose "${PROFIL[@]}" config --quiet

langkah "3. Bangun dan nyalakan container"
docker compose "${PROFIL[@]}" up -d --build
# nginx.conf dipasang sebagai satu file. Setelah git pull, file itu diganti file baru sehingga
# container lama masih membaca versi lama. Gateway dibuat ulang supaya konfigurasi baru terbaca.
docker compose up -d --no-deps --force-recreate gateway
docker compose exec -T gateway nginx -t

langkah "4. Tunggu service siap (maksimal ${BATAS_TUNGGU} detik)"
BASE="http://localhost:${PORT}/api"
siap=0
for ((i = 0; i < BATAS_TUNGGU; i += 3)); do
  h=$(kode_http "$BASE/health")
  a=$(kode_http "$BASE/articles?perPage=1")
  m=$(kode_http "$BASE/measurements?perPage=1")
  if [ "$h" = 200 ] && [ "$a" = 200 ] && [ "$m" = 200 ]; then
    siap=1
    break
  fi
  sleep 3
done

langkah "5. Cek /api/health"
echo "health:       $(kode_http "$BASE/health")  $(curl -s -m 5 "$BASE/health" || true)"
echo "articles:     $(kode_http "$BASE/articles?perPage=1")  (recommendation-service)"
echo "measurements: $(kode_http "$BASE/measurements?perPage=1")  (growth-service)"
if [ "$TIER" = production ]; then
  echo "publik:       $(kode_http "$URL_PUBLIK/health")  $URL_PUBLIK/health (lewat tunnel, bisa butuh beberapa detik)"
fi

langkah "6. Status container"
docker compose "${PROFIL[@]}" ps

if [ "$siap" -ne 1 ]; then
  echo
  echo "GAGAL: service belum siap setelah ${BATAS_TUNGGU} detik. Lihat log:" >&2
  echo "  docker compose logs --tail=80 growth-service recommendation-service gateway" >&2
  exit 1
fi

echo
echo "SELESAI: deploy $TIER berhasil. API: $BASE"
