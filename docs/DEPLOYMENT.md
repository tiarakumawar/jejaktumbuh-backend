# Panduan Deployment JejakTumbuh (4 tier)

Kode tidak pernah dikirim langsung dari laptop ke STB. Setiap perubahan harus lolos pemeriksaan
di setiap tier secara berurutan:

```
 1. Development (laptop)          tulis kode, SonarQube for IDE, node --test, Expo Go
        |  git push
        v
    GitHub Actions (CI)            tes otomatis, docker compose config, nginx -t, shellcheck
        |  CI hijau
        v
 2. Testing  (VM di laptop)        bash scripts/deploy.sh staging, uji fungsi (curl) dan uji beban
        |  semua uji lolos
        v
 3. Staging  (VM di laptop)        salinan production tanpa tunnel, dicoba dari aplikasi di HP
        |  disetujui
        v
 4. Production (STB)               bash scripts/deploy.sh production, https://jejaktumbuh.stei.fun
```

| Tier | Tempat | Isi | Alamat API |
|---|---|---|---|
| Development | laptop (Windows) | kode backend dan aplikasi, tes Node, SonarQube for IDE, Expo Go | memakai API staging atau production |
| Testing | VM `jt-staging` (Multipass) | stack Docker lengkap, diuji dengan curl dan uji beban | `http://IP_VM:8081/api` |
| Staging | VM `jt-staging` (Multipass) | stack yang sudah lolos testing, dicoba dari aplikasi seperti pengguna asli | `http://IP_VM:8081/api` |
| Production | STB (Armbian, `/root/jejaktumbuh-backend`) | stack yang sama ditambah Cloudflare Tunnel | `https://jejaktumbuh.stei.fun/api` |

Testing dan staging memakai VM yang sama, karena laptop hanya sanggup menjalankan satu VM 2 GB
dengan nyaman. Bedanya ada pada tahapnya: pada tahap testing VM diuji otomatis (curl dan uji beban);
setelah lolos, VM yang sama dipakai sebagai staging untuk dicoba dari aplikasi di HP. Kalau ingin
dua VM terpisah, ulangi langkah VM di bawah dengan nama `jt-testing`; perintahnya sama persis.

Skrip `scripts/deploy.sh` menjalankan urutan yang sama di VM dan STB (lihat README bagian
Menjalankan). Satu-satunya beda: tunnel hanya dinyalakan di production.

---

## Tier 1: Development (laptop)

Backend:

```powershell
cd C:\Users\gisel\Documents\jejaktumbuh\jejaktumbuh-backend
node --test growth-service/tests/growth.test.js   # harus 16 pass, 0 fail
```

Aplikasi:

```powershell
cd C:\Users\gisel\Documents\jejaktumbuh\jejaktumbuh-app
npx expo start -c        # scan QR dengan Expo Go
```

Sebelum push, jalankan cek kualitas kode (bagian "Cek kualitas kode" di bawah).
Setelah push, buka tab **Actions** di GitHub. Lanjut ke tier berikutnya hanya kalau CI hijau.

---

## Tier 2 dan 3: Testing dan Staging (VM Multipass di laptop)

### Persiapan sekali saja (Windows 11 Home)

Windows Home tidak punya Hyper-V, jadi Multipass memakai VirtualBox.

1. Pastikan virtualisasi aktif: Task Manager, tab Performance, CPU, baris **Virtualization: Enabled**.
   Kalau Disabled, aktifkan Intel VT-x / AMD-V di BIOS.
2. Pasang **VirtualBox** dari https://www.virtualbox.org/wiki/Downloads
3. Pasang **Multipass** dari https://multipass.run/install. Saat instalasi pilih **VirtualBox**.
   Kalau sudah terpasang, jalankan PowerShell sebagai Administrator:
   ```powershell
   multipass set local.driver=virtualbox
   ```

### Membuat VM

VM perlu tersambung ke jaringan yang sama dengan HP (mode bridged), supaya aplikasi di HP bisa
memanggil API di VM. Lihat nama adaptor jaringan laptop:

```powershell
multipass networks
```

Buat VM (ganti `Wi-Fi` dengan nama adaptor dari perintah di atas):

```powershell
multipass launch 24.04 --name jt-staging --memory 2G --cpus 2 --disk 12G --network Wi-Fi
multipass info jt-staging          # catat IPv4 yang berawalan 192.168. (itu IP_VM)
```

Ukuran 2 GB RAM dan 2 CPU dipilih supaya mendekati STB, sehingga hasil uji di VM bisa dipakai
untuk memperkirakan perilaku di STB.

### Memasang Docker dan menjalankan stack (di dalam VM)

```powershell
multipass shell jt-staging
```

Perintah di dalam VM:

```bash
sudo apt update && sudo apt install -y git curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit
```

Masuk lagi supaya grup docker aktif, lalu clone dan deploy:

```bash
multipass shell jt-staging
git clone https://github.com/tiarakumawar/jejaktumbuh-backend.git
cd jejaktumbuh-backend
bash scripts/deploy.sh staging
```

Skrip berakhir dengan `SELESAI: deploy staging berhasil`. VM tidak butuh `.env` karena tunnel
tidak dinyalakan. Database VM terpisah dari STB; akun demo, artikel, dan fasilitas dibuat otomatis
oleh migrasi.

Memperbarui VM setelah ada push baru (CI harus hijau dulu):

```bash
multipass shell jt-staging
cd jejaktumbuh-backend
bash scripts/deploy.sh staging
```

### Tahap testing: uji dari laptop

Ganti `IP_VM` dengan IP dari `multipass info jt-staging`:

```powershell
curl.exe http://IP_VM:8081/api/health
curl.exe "http://IP_VM:8081/api/articles?perPage=1"
curl.exe "http://IP_VM:8081/api/facilities?perPage=1"
```

Lalu jalankan seluruh request di `api.http` dengan `@baseUrl = http://IP_VM:8081/api`
dan uji beban di `scripts/loadtest/` (lihat README di folder tersebut).

### Tahap staging: aplikasi diarahkan ke VM

Di repo `jejaktumbuh-app`, ubah `.env`:

```
EXPO_PUBLIC_API_URL=http://IP_VM:8081/api
```

Lalu `npx expo start -c` dan coba aplikasi di HP (HP harus di jaringan yang sama dengan laptop).
Setelah selesai, kembalikan ke `EXPO_PUBLIC_API_URL=https://jejaktumbuh.stei.fun/api`.
APK yang dikumpulkan selalu memakai URL production (HTTPS).

Catatan: kalau HP tidak bisa membuka `http://IP_VM:8081/api/health` dari browser, biasanya
jaringan WiFi memblokir koneksi antarperangkat. Pakai hotspot HP untuk laptop dan HP sekaligus,
lalu buat ulang VM dengan `--network` yang sesuai.

### Perintah VM lain

```powershell
multipass list                 # status VM (Running / Stopped)
multipass stop jt-staging      # matikan VM
multipass start jt-staging     # nyalakan lagi; container ikut hidup (restart: unless-stopped)
multipass delete jt-staging; multipass purge    # hapus VM
```

---

## Tier 4: Production (STB)

Hanya dijalankan setelah testing dan staging lolos. Masuk ke STB sebagai root:

```bash
ssh root@IP_STB
cd /root/jejaktumbuh-backend
bash scripts/deploy.sh production
```

Pertama kali (sebelum `scripts/deploy.sh` ada di STB), jalankan dulu `git pull --ff-only`
supaya skripnya terunduh. `.env` berisi `TUNNEL_TOKEN` sudah ada di STB dan tidak boleh
di-commit.

Cek dari laptop:

```powershell
curl.exe https://jejaktumbuh.stei.fun/api/health
```

Aturan production:
- Jangan mengubah file langsung di STB (misalnya lewat `nano` atau `scp`). Semua perubahan
  lewat commit, CI, dan VM dulu.
- Kalau versi baru bermasalah, perbaiki atau batalkan (revert) commit-nya di laptop, push,
  tunggu CI hijau, uji di VM, lalu jalankan lagi `deploy.sh production`.
- STB juga menjalankan KatalogKu, jadi uji beban ke STB maksimal skenario 10 pengguna.

---

## Cek kualitas kode (SonarQube for IDE)

SonarQube for IDE (dulu bernama SonarLint) memeriksa kode langsung di VS Code: bug, celah
keamanan, dan code smell. Pemeriksaan dilakukan di tier development sebelum kode di-push.

### Memasang

1. Buka VS Code, tab **Extensions** (Ctrl+Shift+X).
2. Cari **SonarQube for IDE** dari penerbit **SonarSource**, klik **Install**.
   Versi terbaru sudah membawa Java sendiri, jadi tidak perlu memasang Java.
3. Buka folder `jejaktumbuh-backend` (lalu ulangi untuk `jejaktumbuh-app`) dengan
   **File, Open Folder**.

### Memakai

1. Buka file yang ingin diperiksa. Analisis berjalan otomatis setiap file dibuka atau disimpan.
   File yang penting diperiksa:
   - backend: `growth-service/pb_hooks/growth.js`, `handler.js`, `main.pb.js`, dan file di
     `growth-service/pb_migrations/` serta `recommendation-service/pb_migrations/`
   - aplikasi: `App.js`, `src/services/ApiService.js`, dan file di `src/screens/`
2. Buka panel **Problems** (Ctrl+Shift+M). Temuan SonarQube ditandai sumber `sonarqube`
   dan garis bawah berwarna di kode.
3. Klik temuan, lalu pilih **Show rule description** (ikon lampu atau klik kanan) untuk melihat
   penjelasan aturan dan contoh perbaikannya.
4. Perbaiki temuan berkategori Bug dan Vulnerability. Code smell diperbaiki kalau masuk akal;
   kalau sengaja dibiarkan (misalnya tabel data WHO yang panjang di `who_lms.js`), catat alasannya.
5. Simpan file, pastikan temuan hilang, jalankan `node --test`, lalu commit dan push.

### Screenshot yang perlu disimpan sebagai bukti

1. Halaman extension **SonarQube for IDE** yang sudah terpasang (terlihat nama dan versinya).
2. Panel **Problems** berisi temuan SonarQube pada satu file, sebelum diperbaiki.
3. Penjelasan aturan (rule description) untuk salah satu temuan.
4. Panel **Problems** pada file yang sama setelah diperbaiki (temuan berkurang atau nol).
5. Tab **Actions** di GitHub yang hijau untuk commit perbaikan tersebut, sebagai bukti kode
   naik tier setelah lolos pemeriksaan.

Catat juga di laporan: tanggal, nama file, jumlah temuan sebelum dan sesudah, dan temuan yang
sengaja dibiarkan beserta alasannya.
