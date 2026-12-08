#!/usr/bin/env bash
# Cadangan (backup) dan pemulihan database JejakTumbuh.
# Isi kedua volume PocketBase (growth_data dan recommendation_data) dikemas jadi satu file
# backups/jejaktumbuh-<tanggal>-<jam>-<commit>.tar.gz. Cara kerjanya sama di VM staging dan STB.
#
# Pemakaian (dari folder jejaktumbuh-backend):
#   bash scripts/backup.sh                    # buat cadangan baru
#   bash scripts/backup.sh daftar             # lihat cadangan yang ada
#   bash scripts/backup.sh pulihkan FILE      # kembalikan database dari FILE (minta konfirmasi)
#
# Variabel (opsional):
#   SIMPAN=7          jumlah cadangan terbaru yang disimpan, sisanya dihapus
#   FOLDER=backups    folder tujuan
#   YA=1              lewati konfirmasi saat pulihkan (hati-hati)
#   VERSI=a1b2c3d     commit di nama file (bawaan: HEAD). deploy.sh mengisinya dengan versi terpasang
#
# Selama pengemasan (beberapa detik), kedua PocketBase di-pause supaya tidak ada tulisan baru
# ke SQLite. Request yang datang saat itu hanya tertunda, tidak gagal. Hasilnya setara dengan
# keadaan database pada satu titik waktu, jadi aman dipulihkan.
#
# Simpan salinan cadangan di luar server juga (misalnya unduh ke laptop), karena kalau
# kartu memori STB rusak, folder backups ikut hilang.

set -euo pipefail

cd "$(dirname "$0")/.."

PROYEK="${PROYEK:-${COMPOSE_PROJECT_NAME:-jejaktumbuh}}"  # sama dengan "name:" di docker-compose.yml
FOLDER="${FOLDER:-backups}"
SIMPAN="${SIMPAN:-7}"
PORT="${PORT:-8081}"
VOLUME=(growth_data recommendation_data)

# Image untuk menjalankan tar: pakai image gateway yang sudah terunduh, jadi tidak perlu unduh lagi
IMAGE_ALAT="$(grep nginx <<<"$(docker compose config --images 2>/dev/null || true)" | head -n1 || true)"
IMAGE_ALAT="${IMAGE_ALAT:-nginx:1.28-alpine}"

langkah() { printf '==> %s\n' "$1"; }
gagal() { echo "GAGAL: $1" >&2; exit 1; }

command -v docker >/dev/null || gagal "Docker belum terpasang."

# Service yang sedang berjalan (hanya ini yang di-pause / dihentikan)
service_jalan() {
  docker compose ps --status running --services 2>/dev/null | grep -E '^(growth|recommendation)-service$' || true
}

# Argumen -v untuk memasang kedua volume di bawah folder $1 di dalam container
pasang_volume() {
  local dasar="$1" mode="$2" i
  for i in "${!VOLUME[@]}"; do
    echo "-v"
    echo "${PROYEK}_${VOLUME[$i]}:${dasar}/${VOLUME[$i]}${mode}"
  done
}

buat() {
  local v
  for v in "${VOLUME[@]}"; do
    docker volume inspect "${PROYEK}_${v}" >/dev/null 2>&1 || gagal "Volume ${PROYEK}_${v} belum ada. Jalankan deploy dulu."
  done
  mkdir -p "$FOLDER"

  local commit nama
  # VERSI diisi deploy.sh dengan versi yang sedang berjalan (bisa beda dengan HEAD setelah git pull)
  commit="${VERSI:-$(git rev-parse --short HEAD 2>/dev/null || echo tanpa-git)}"
  nama="${PROYEK}-$(date +%Y%m%d-%H%M%S)-${commit}.tar.gz"

  local jalan=()
  mapfile -t jalan < <(service_jalan)
  if [ "${#jalan[@]}" -gt 0 ]; then
    langkah "Pause sementara: ${jalan[*]}"
    docker compose pause "${jalan[@]}" >/dev/null
    # Apa pun yang terjadi (termasuk error atau Ctrl+C), service dilanjutkan lagi
    trap 'docker compose unpause "${jalan[@]}" >/dev/null 2>&1 || true' EXIT
  fi

  langkah "Mengemas database ke $FOLDER/$nama"
  local args=()
  mapfile -t args < <(pasang_volume /cadangan ":ro")
  docker run --rm "${args[@]}" -v "$PWD/$FOLDER:/keluar" "$IMAGE_ALAT" sh -c "
    tar -czf /keluar/$nama -C /cadangan --exclude='*/backups' ${VOLUME[*]} &&
    chown $(id -u):$(id -g) /keluar/$nama"

  if [ "${#jalan[@]}" -gt 0 ]; then
    docker compose unpause "${jalan[@]}" >/dev/null
    trap - EXIT
    langkah "Service dilanjutkan"
  fi

  # Hapus cadangan lama, sisakan SIMPAN file terbaru (nama file berurutan sesuai waktu)
  find "$FOLDER" -maxdepth 1 -name "${PROYEK}-*.tar.gz" | sort -r | tail -n +"$((SIMPAN + 1))" |
    while read -r lama; do
      rm -f -- "$lama"
      echo "    dihapus (lebih dari $SIMPAN cadangan): $lama"
    done

  echo "SELESAI: $FOLDER/$nama ($(du -h "$FOLDER/$nama" | cut -f1))"
}

daftar() {
  if [ ! -d "$FOLDER" ]; then
    echo "Belum ada cadangan di $FOLDER/."
    return
  fi
  find "$FOLDER" -maxdepth 1 -name "${PROYEK}-*.tar.gz" | sort -r | while read -r f; do
    printf '%s  %s\n' "$(du -h "$f" | cut -f1)" "$f"
  done
}

pulihkan() {
  local file="${1:-}"
  [ -n "$file" ] || gagal "Sebutkan file cadangan. Contoh: bash scripts/backup.sh pulihkan backups/NAMA.tar.gz"
  [ -f "$file" ] || gagal "File $file tidak ditemukan."

  local v isi
  isi="$(tar -tzf "$file")" || gagal "File $file rusak atau bukan arsip tar.gz."
  for v in "${VOLUME[@]}"; do
    grep -q "^${v}/" <<<"$isi" || gagal "File $file tidak berisi folder $v."
  done

  echo "Database saat ini akan DIGANTI dengan isi $file."
  echo "Sebelum itu, keadaan sekarang dicadangkan dulu supaya bisa dikembalikan."
  if [ "${YA:-0}" != 1 ]; then
    read -r -p "Ketik YA untuk lanjut: " jawab
    [ "$jawab" = YA ] || gagal "Dibatalkan."
  fi

  local semua_ada=1
  for v in "${VOLUME[@]}"; do
    docker volume inspect "${PROYEK}_${v}" >/dev/null 2>&1 || semua_ada=0
  done
  if [ "$semua_ada" = 1 ]; then
    langkah "Cadangan pengaman sebelum pulihkan"
    buat
  fi

  local jalan=()
  mapfile -t jalan < <(service_jalan)
  if [ "${#jalan[@]}" -gt 0 ]; then
    langkah "Menghentikan: ${jalan[*]}"
    docker compose stop "${jalan[@]}" >/dev/null
  fi

  langkah "Mengisi volume dari $file"
  local args=() asal nama
  asal="$(cd "$(dirname "$file")" && pwd)"
  nama="$(basename "$file")"
  mapfile -t args < <(pasang_volume /pulih "")
  docker run --rm "${args[@]}" -v "$asal:/masuk:ro" "$IMAGE_ALAT" sh -c "
    for v in ${VOLUME[*]}; do find /pulih/\$v -mindepth 1 -delete; done &&
    tar -xzf /masuk/$nama -C /pulih"

  if [ "${#jalan[@]}" -gt 0 ]; then
    langkah "Menyalakan lagi: ${jalan[*]}"
    docker compose start "${jalan[@]}" >/dev/null
    local i kode=000
    for ((i = 0; i < 60; i += 2)); do
      kode="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://localhost:${PORT}/api/articles?perPage=1" || true)"
      [ "$kode" = 200 ] && break
      sleep 2
    done
    echo "    /api/articles: $kode"
  fi

  echo "SELESAI: database dipulihkan dari $file"
}

case "${1:-buat}" in
  buat)     buat ;;
  daftar)   daftar ;;
  pulihkan) pulihkan "${2:-}" ;;
  *)
    echo "Pemakaian: bash scripts/backup.sh [buat|daftar|pulihkan FILE]" >&2
    exit 1
    ;;
esac
