#!/usr/bin/env bash
# Deploy JejakTumbuh. Urutan langkahnya sama persis untuk staging (WSL2/VM di laptop) dan STB
# production; bedanya hanya: tunnel Cloudflare dinyalakan di production saja.
#
# Pemakaian (dari folder jejaktumbuh-backend):
#   bash scripts/deploy.sh staging                     # staging di laptop, tanpa tunnel
#   bash scripts/deploy.sh production                  # STB, dengan tunnel ke https://jejaktumbuh.stei.fun
#   bash scripts/deploy.sh staging rollback            # kembali ke versi sebelum yang sekarang
#   bash scripts/deploy.sh production rollback a1b2c3d # kembali ke commit tertentu
#   bash scripts/deploy.sh production riwayat          # lihat versi yang pernah di-deploy
#   bash scripts/deploy.sh staging --restart           # paksa restart kedua PocketBase
#                                                      # (sama dengan FORCE_RESTART=1)
#
# Setiap deploy:
#   - membuat cadangan database dulu (scripts/backup.sh) sebelum container diganti;
#   - me-restart PocketBase yang folder pb_migrations/pb_hooks-nya berubah sejak versi terpasang,
#     karena "docker compose up -d" tidak me-restart container kalau image tidak berubah, padahal
#     migrasi hanya dijalankan PocketBase saat menyala;
#   - memberi tag commit pada image (contoh jejaktumbuh-growth-service:a1b2c3d);
#   - mencatat versi yang berhasil di .deploy/riwayat-<tier>.log (dipakai rollback).
#
# Rollback mengembalikan kode (hook, migrasi, nginx.conf) ke commit lama dalam keadaan
# "detached HEAD". Deploy biasa berikutnya otomatis kembali ke cabang main lalu git pull,
# jadi perbaiki atau revert commit yang bermasalah di main dulu sebelum deploy lagi.
# Rollback tidak mengubah isi database. Kalau versi baru sempat menjalankan migrasi yang
# mengubah data, pulihkan juga cadangan yang dibuat sebelum deploy itu:
#   bash scripts/backup.sh pulihkan backups/NAMA.tar.gz
#
# Jalankan hanya setelah CI di GitHub hijau dan (untuk production) setelah lolos uji di staging.

set -euo pipefail

# Seluruh skrip dibungkus { ... } supaya bash membacanya utuh sebelum mulai menjalankan,
# karena git pull / checkout di langkah 2 bisa mengganti file ini saat sedang berjalan.
{

FORCE_RESTART="${FORCE_RESTART:-0}"           # 1 = restart kedua PocketBase walau tidak ada perubahan
ARG=()
for a in "$@"; do
  case "$a" in
    --restart) FORCE_RESTART=1 ;;
    *)         ARG+=("$a") ;;
  esac
done
TIER="${ARG[0]:-}"
AKSI="${ARG[1]:-deploy}"
TARGET="${ARG[2]:-}"
PORT="${PORT:-8081}"                         # port gateway, sama dengan docker-compose.yml
URL_PUBLIK="https://jejaktumbuh.stei.fun/api"
BATAS_TUNGGU="${BATAS_TUNGGU:-120}"          # detik menunggu service siap
CABANG="${CABANG:-main}"
LEWATI_BACKUP="${LEWATI_BACKUP:-0}"          # 1 = jangan buat cadangan sebelum deploy
PROYEK="${COMPOSE_PROJECT_NAME:-jejaktumbuh}" # sama dengan "name:" di docker-compose.yml
export PROYEK                                # dipakai juga oleh scripts/backup.sh

pemakaian() {
  echo "Pemakaian: bash scripts/deploy.sh staging|production [rollback [COMMIT] | riwayat] [--restart]" >&2
  exit 1
}

case "$TIER" in
  staging)    PROFIL=() ;;
  production) PROFIL=(--profile tunnel) ;;
  *)          pemakaian ;;
esac
case "$AKSI" in
  deploy | rollback | riwayat) ;;
  *) pemakaian ;;
esac

# Pindah ke folder repo (satu tingkat di atas folder scripts)
cd "$(dirname "$0")/.."

RIWAYAT=".deploy/riwayat-${TIER}.log"

langkah() { printf '\n==> %s\n' "$1"; }

# Ambil kode status HTTP sebuah URL (000 kalau tidak bisa terhubung)
# Argumen tambahan diteruskan ke curl (misalnya header).
kode_http() {
  curl -s -o /dev/null -m 5 -w '%{http_code}' "$@" 2>/dev/null || true
}

# Cek growth-service: tanpa Authorization, gateway sendiri yang membalas 401 (tidak sampai ke
# PocketBase). Token palsu diteruskan ke PocketBase dan dibalas 200 dengan daftar kosong.
cek_growth() {
  kode_http -H 'Authorization: Bearer cek-deploy' "$BASE/measurements?perPage=1"
}

# Cek recommendation-service: articles di-cache gateway dan salinan lama tetap disajikan kalau
# PocketBase mati (use_stale). Request ber-Authorization melewati cache, jadi yang dicek benar-benar
# PocketBase-nya. Token palsu tetap dibalas 200 karena articles publik.
cek_rekomendasi() {
  kode_http -H 'Authorization: Bearer cek-deploy' "$BASE/articles?perPage=1"
}

if [ "$AKSI" = riwayat ]; then
  if [ -f "$RIWAYAT" ]; then
    echo "Versi yang pernah berhasil di-deploy ke $TIER (terbaru di bawah):"
    cat "$RIWAYAT"
  else
    echo "Belum ada riwayat deploy $TIER di $RIWAYAT."
  fi
  exit 0
fi

langkah "Tier: $TIER ($AKSI)"
command -v docker >/dev/null || { echo "Docker belum terpasang." >&2; exit 1; }
command -v curl >/dev/null || { echo "curl belum terpasang (sudo apt install curl)." >&2; exit 1; }

if [ "$TIER" = production ]; then
  # Hanya mengecek token ada; isinya tidak pernah ditampilkan
  if [ ! -f .env ] || ! grep -q '^TUNNEL_TOKEN=..*' .env; then
    echo "File .env dengan TUNNEL_TOKEN belum ada. Tunnel tidak bisa dinyalakan." >&2
    exit 1
  fi
fi

# Versi yang sedang berjalan. Jangan pakai HEAD begitu saja: kalau "git pull" sudah dijalankan
# manual sebelum skrip ini, HEAD sudah menunjuk versi baru padahal container masih versi lama.
#   1. Ada riwayat: versi terakhir yang berhasil di-deploy.
#   2. Belum ada riwayat (deploy pertama dengan skrip ini, misalnya di STB): commit HEAD pada saat
#      container gateway terakhir dibuat, dicari di reflog. Setiap deploy membuat ulang gateway,
#      jadi waktu pembuatannya sama dengan waktu deploy terakhir.
#   3. Kalau keduanya tidak ada (instalasi pertama), HEAD.
versi_terpasang() {
  if [ -s "$RIWAYAT" ]; then
    awk 'END { print $3 }' "$RIWAYAT"
    return
  fi
  local id dibuat hasil=""
  id="$(docker compose ps -q gateway 2>/dev/null | head -n1 || true)"
  if [ -n "$id" ]; then
    dibuat="$(date -d "$(docker inspect -f '{{.Created}}' "$id" 2>/dev/null)" +%s 2>/dev/null || true)"
    if [ -n "$dibuat" ]; then
      # Format reflog: "<commit> HEAD@{<detik unix>}", terbaru di atas
      hasil="$(git reflog --date=unix --format='%h %gd' |
        awk -v t="$dibuat" '{ w = $2; gsub(/^.*@\{|\}$/, "", w); if (w + 0 <= t + 0) { print $1; exit } }')"
    fi
  fi
  if [ -n "$hasil" ]; then
    git rev-parse --short "$hasil"
  else
    git rev-parse --short HEAD
  fi
}
VERSI_LAMA="$(versi_terpasang)"
# Kode yang ada di folder sekarang (bisa beda dengan VERSI_LAMA setelah git pull manual atau
# deploy yang gagal). Dipakai di langkah 4 untuk mengecek perubahan migrasi/hook.
HEAD_AWAL="$(git rev-parse --short HEAD)"
echo "Versi terpasang sekarang: $VERSI_LAMA"

langkah "1. Cadangkan database (sebelum kode dan container diganti)"
CADANGAN="-"
if [ "$LEWATI_BACKUP" = 1 ]; then
  echo "Dilewati (LEWATI_BACKUP=1)."
elif [ ! -f scripts/backup.sh ]; then
  echo "scripts/backup.sh belum ada di versi ini, cadangan dilewati."
elif docker volume inspect "${PROYEK}_growth_data" >/dev/null 2>&1; then
  # Nama cadangan memakai versi yang sedang berjalan, bukan HEAD
  VERSI="$VERSI_LAMA" bash scripts/backup.sh
  CADANGAN="$(find backups -maxdepth 1 -name "${PROYEK}-*.tar.gz" | sort | tail -n1)"
else
  echo "Belum ada database (deploy pertama), tidak ada yang dicadangkan."
fi

# Riwayat masih kosong tetapi sudah ada versi yang berjalan: catat dulu sebagai titik awal,
# supaya "rollback" tanpa argumen setelah deploy ini bisa kembali ke versi tersebut.
if [ ! -s "$RIWAYAT" ] && [ -n "$(docker compose ps -q gateway 2>/dev/null || true)" ]; then
  mkdir -p .deploy
  printf '%s %s %s %s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" awal "$VERSI_LAMA" "$CADANGAN" \
    "$(git log -1 --format='%s' "$VERSI_LAMA")" >>"$RIWAYAT"
  echo "Riwayat dimulai dengan versi yang sedang berjalan: $VERSI_LAMA"
fi

if [ "$AKSI" = rollback ]; then
  langkah "2. Tentukan versi tujuan rollback"
  if [ -z "$TARGET" ]; then
    # Versi terakhir yang berhasil di-deploy dan berbeda dari versi yang sedang terpasang
    if [ -f "$RIWAYAT" ]; then
      TARGET="$(awk -v kini="$VERSI_LAMA" '$3 != kini { t = $3 } END { print t }' "$RIWAYAT")"
    fi
    if [ -z "$TARGET" ]; then
      echo "Belum ada versi sebelumnya di $RIWAYAT. Sebutkan commit-nya:" >&2
      echo "  bash scripts/deploy.sh $TIER rollback COMMIT   (lihat: git log --oneline)" >&2
      exit 1
    fi
  fi
  git cat-file -e "${TARGET}^{commit}" 2>/dev/null || { echo "Commit $TARGET tidak ditemukan." >&2; exit 1; }
  echo "Dari $VERSI_LAMA ke $(git log -1 --format='%h %s' "$TARGET")"
  git -c advice.detachedHead=false checkout --detach "$TARGET"
else
  langkah "2. Ambil kode terbaru (git pull)"
  # Setelah rollback, HEAD terlepas dari cabang. Kembali ke cabang dulu supaya git pull jalan.
  if ! git symbolic-ref -q HEAD >/dev/null; then
    echo "Sebelumnya rollback ke $VERSI_LAMA. Kembali ke cabang $CABANG."
    git checkout "$CABANG"
  fi
  git pull --ff-only
fi
VERSI="$(git rev-parse --short HEAD)"
echo "Versi kode: $(git log -1 --format='%h %s')"

langkah "3. Cek file docker compose"
docker compose "${PROFIL[@]}" config --quiet

langkah "4. Bangun dan nyalakan container"
docker compose "${PROFIL[@]}" up -d --build

# PocketBase hanya menjalankan migrasi (dan memuat hook) saat menyala, sedangkan "up -d" di atas
# tidak me-restart container kalau image dan konfigurasi compose tidak berubah. Service yang folder
# pb_migrations/pb_hooks-nya berubah di-restart di sini, setelah cadangan di langkah 1.
# Dibandingkan dengan versi terpasang (riwayat) dan dengan kode di folder saat skrip mulai, supaya
# git pull manual sebelum deploy, atau rollback setelah deploy gagal, tetap terdeteksi.
echo
if [ "$HEAD_AWAL" = "$VERSI_LAMA" ]; then
  echo "Perubahan migrasi/hook ($VERSI_LAMA -> $VERSI):"
else
  echo "Perubahan migrasi/hook ($VERSI_LAMA dan $HEAD_AWAL -> $VERSI):"
fi
POCKETBASE=(growth-service recommendation-service)
RESTART=()
for svc in "${POCKETBASE[@]}"; do
  alasan=""
  if [ "$FORCE_RESTART" = 1 ]; then
    alasan="dipaksa (FORCE_RESTART=1 atau --restart)"
  else
    berubah=""
    for dari in "$VERSI_LAMA" "$HEAD_AWAL"; do
      [ "$dari" = "$VERSI" ] && continue
      if ! d="$(git diff --name-only "$dari" "$VERSI" -- "$svc/pb_migrations" "$svc/pb_hooks" 2>/dev/null)"; then
        alasan="perubahan tidak bisa dicek (commit $dari tidak ditemukan), restart untuk amannya"
        break
      fi
      berubah="$(printf '%s\n%s\n' "$berubah" "$d" | sed '/^$/d' | sort -u)"
    done
    if [ -z "$alasan" ] && [ -n "$berubah" ]; then
      alasan="berubah: $(echo "$berubah" | paste -sd ' ' -)"
    fi
  fi
  if [ -n "$alasan" ]; then
    RESTART+=("$svc")
    echo "  $svc: RESTART, $alasan"
  else
    echo "  $svc: tidak di-restart (pb_migrations dan pb_hooks tidak berubah)"
  fi
done
MULAI_RESTART="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [ "${#RESTART[@]}" -gt 0 ]; then
  docker compose "${PROFIL[@]}" restart "${RESTART[@]}"
fi

# Baris log penting (error/migrasi) sejak restart, dari service yang di-restart
# (atau kedua PocketBase kalau tidak ada yang di-restart).
tampilkan_log() {
  local svc_log=("${RESTART[@]}")
  [ "${#svc_log[@]}" -gt 0 ] || svc_log=("${POCKETBASE[@]}")
  echo
  echo "Log sejak restart (${svc_log[*]}), baris error/migrasi:"
  local log_penting
  log_penting="$(docker compose logs --no-color --since "$MULAI_RESTART" "${svc_log[@]}" 2>/dev/null |
    grep -iE 'error|fail|panic|migrat' | tail -n 20 || true)"
  echo "${log_penting:-  (tidak ada baris error)}"
}

laporkan_gagal() {
  echo
  echo "GAGAL: $1. Lihat log:" >&2
  echo "  docker compose logs --tail=80 growth-service recommendation-service gateway" >&2
  echo "Untuk kembali ke versi sebelumnya ($VERSI_LAMA):" >&2
  echo "  bash scripts/deploy.sh $TIER rollback $VERSI_LAMA" >&2
  if [ "$CADANGAN" != "-" ]; then
    echo "Cadangan database sebelum deploy ini: $CADANGAN" >&2
  fi
  if [ "${#RESTART[@]}" -gt 0 ]; then
    echo "Service yang di-restart di deploy ini: ${RESTART[*]}. Kalau ada migrasi yang gagal, pesannya" >&2
    echo "ada di log di atas (migrasi yang gagal dibatalkan PocketBase dan tidak tercatat)." >&2
  fi
  echo "Catatan: rollback hanya mengembalikan KODE, bukan data. Migrasi yang sudah berhasil jalan" >&2
  echo "tetap ada di database. Untuk membatalkan datanya, sebelum rollback (selagi file migrasinya" >&2
  echo "masih ada dan service masih jalan):" >&2
  echo "  docker compose exec SERVICE pocketbase migrate down 1 --dir=/pb_data --migrationsDir=/pb_migrations" >&2
  echo "atau pulihkan cadangan: bash scripts/backup.sh pulihkan ${CADANGAN/#-/backups/NAMA.tar.gz}" >&2
  exit 1
}

# Tunggu kedua PocketBase sehat sebelum gateway dibuat ulang. Nginx membaca alamat IP service hanya
# saat menyala, jadi gateway harus dibuat ulang SETELAH restart. Kalau PocketBase gagal menyala
# (misalnya migrasi error), gateway lama dibiarkan jalan dan deploy dihentikan dengan GAGAL.
# Pengecekan dari dalam container (wget ada di image PocketBase), tidak lewat gateway.
pb_sehat() {
  docker compose exec -T "$1" wget -q -O /dev/null http://127.0.0.1:8090/api/health >/dev/null 2>&1
}
pb_siap=0
for ((i = 0; i < BATAS_TUNGGU; i += 3)); do
  semua=1
  for svc in "${POCKETBASE[@]}"; do
    pb_sehat "$svc" || semua=0
  done
  if [ "$semua" = 1 ]; then
    pb_siap=1
    break
  fi
  sleep 3
done
if [ "$pb_siap" -ne 1 ]; then
  for svc in "${POCKETBASE[@]}"; do
    if pb_sehat "$svc"; then echo "  $svc: sehat"; else echo "  $svc: TIDAK sehat"; fi
  done
  tampilkan_log
  echo
  docker compose "${PROFIL[@]}" ps
  laporkan_gagal "PocketBase tidak sehat setelah ${BATAS_TUNGGU} detik (gateway tidak diganti)"
fi

# nginx.conf dipasang sebagai satu file. Setelah git pull, file itu diganti file baru sehingga
# container lama masih membaca versi lama. Gateway dibuat ulang supaya konfigurasi baru terbaca.
docker compose up -d --no-deps --force-recreate gateway
docker compose exec -T gateway nginx -t

# Tag versi: image PocketBase diberi nama commit supaya terlihat versi mana yang terpasang
# (docker image ls jejaktumbuh-*). Hook dan migrasi tidak ada di image (dipasang dari folder repo),
# jadi yang menentukan versi aplikasi tetap commit git; tag ini sebagai penanda saja.
for svc in "${POCKETBASE[@]}"; do
  docker tag "${PROYEK}-${svc}:latest" "${PROYEK}-${svc}:${VERSI}" 2>/dev/null || true
done

langkah "5. Tunggu service siap (maksimal ${BATAS_TUNGGU} detik)"
BASE="http://localhost:${PORT}/api"
siap=0
for ((i = 0; i < BATAS_TUNGGU; i += 3)); do
  h=$(kode_http "$BASE/health")
  a=$(cek_rekomendasi)
  m=$(cek_growth)
  if [ "$h" = 200 ] && [ "$a" = 200 ] && [ "$m" = 200 ]; then
    siap=1
    break
  fi
  sleep 3
done

langkah "6. Cek /api/health"
echo "health:       $(kode_http "$BASE/health")  $(curl -s -m 5 "$BASE/health" || true)"
echo "articles:     $(cek_rekomendasi)  (recommendation-service, tanpa cache)"
echo "measurements: $(cek_growth)  (growth-service)"
echo "tanpa token:  $(kode_http "$BASE/measurements?perPage=1")  (harus 401 dari gateway)"
if [ "$TIER" = production ]; then
  echo "publik:       $(kode_http "$URL_PUBLIK/health")  $URL_PUBLIK/health (lewat tunnel, bisa butuh beberapa detik)"
fi
if [ "${#RESTART[@]}" -gt 0 ]; then
  tampilkan_log
fi

langkah "7. Status container"
docker compose "${PROFIL[@]}" ps

if [ "$siap" -ne 1 ]; then
  laporkan_gagal "service belum siap setelah ${BATAS_TUNGGU} detik"
fi

mkdir -p .deploy
printf '%s %s %s %s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$AKSI" "$VERSI" "$CADANGAN" \
  "$(git log -1 --format='%s')" >>"$RIWAYAT"

echo
echo "SELESAI: $AKSI $TIER berhasil. Versi $VERSI (sebelumnya $VERSI_LAMA). API: $BASE"
if [ "$CADANGAN" != "-" ]; then
  echo "Cadangan database sebelum deploy: $CADANGAN"
fi
if [ "$AKSI" = rollback ]; then
  echo "Kode sekarang di commit $VERSI (detached). Perbaiki main dulu sebelum deploy biasa lagi."
fi
exit 0
}
