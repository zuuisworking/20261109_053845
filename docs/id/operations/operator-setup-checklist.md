# Checklist persiapan operator — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Operator setup checklist — SIGAP ULP Labuhan](../../operations/operator-setup-checklist.md).

Tidak ada apa pun di repositori ini yang mengonfigurasi GitHub, host
deployment, zona DNS, atau certificate authority. Checklist ini adalah bentuk
yang dapat dieksekusi dari kewajiban-kewajiban itu.

Repositori ini **tidak** mengklaim bahwa salah satu item di bawah ini sudah
dikonfigurasi. `scripts/check-github-release-controls.sh` memverifikasi
item-item GitHub dan fail closed ketika salah satunya tidak ada atau tidak
dapat diverifikasi; item-item host diverifikasi oleh preflight rilis dan oleh
deployment smoke check.

## 0. State terverifikasi dari repository remote

Repository remote `zuuisworking/20261109_053845` diinspeksi pada
**2026-11-27** dengan panggilan GitHub API read-only yang terautentikasi.
State yang teramati dicatat di sini apa adanya.

| Kontrol | Hasil teramati | Kesimpulan |
|---|---|---|
| Workflow terpublikasi | Daftar workflow **kosong** | **Belum ditetapkan.** Workflow CI dan deploy di repositori ini tidak dipublikasikan di remote, karena change set-nya belum di-commit. Oleh karena itu tidak ada CI run yang dapat ada untuk revisi mana pun. |
| Rulesets | API rulesets mengembalikan daftar dengan panjang **0** | **Belum ditetapkan.** Tidak ada ruleset yang melindungi `main`. |
| Environments | API environments mengembalikan `total_count: 0` | **Belum ditetapkan.** Tidak ada environment `production`, dan karenanya tidak ada environment reviewer maupun deployment approval. |
| Branch protection untuk `main` | Endpoint branch protection mengembalikan **404 / tidak tersedia** | **Belum ditetapkan.** `main` tidak memiliki branch protection. |
| Repository variables | Endpoint daftar variables mengembalikan **403** untuk token yang aktif | **Tidak dapat diverifikasi.** Inventaris variable yang diperlukan tidak dapat dibaca dan karenanya tidak diketahui. |
| Repository secrets | Endpoint daftar secrets mengembalikan **403** untuk token yang aktif | **Tidak dapat diverifikasi.** Inventaris secret yang diperlukan tidak dapat dibaca dan karenanya tidak diketahui. |

Menjalankan fail-closed check terhadap remote mengonfirmasi kesimpulan yang
sama: script melaporkan environment sebagai tidak dapat dibaca, tidak
menemukan reviewer yang wajib, tidak menemukan ruleset aktif maupun branch
protection untuk `main`, dan tidak dapat membaca inventaris variable atau
secret. Ia keluar dengan kode non-zero beserta ringkasan
`The remote release controls are incomplete (N failed check(s)). See
docs/operations/operator-setup-checklist.md.`, tempat `N` adalah jumlah
check yang gagal atau tidak dapat dilakukan. Baris error individualnya
disebutkan di script dan dapat direproduksi dengan menjalankan ulang
perintah; mereka tidak ditranskripsi di sini agar dokumen ini tidak
menyimpang dari output yang sebenarnya.

**Konsekuensi untuk sebuah rollout, dinyatakan secara terbuka:**

1. Gate milik workflow deploy sendiri — "harus ada CI run yang berhasil untuk
   revisi persis ini" — tidak dapat dipenuhi hari ini, karena tidak ada
   workflow yang dipublikasikan dan tidak ada CI run yang ada. Workflow
   deploy karenanya menolak setiap deployment sampai workflow di-commit dan
   di-push.
2. Deklarasi `environment: production` di workflow deploy tidak dapat
   meminta reviewer hari ini, karena environment-nya tidak ada. GitHub
   membuat environment yang direferensikan secara implisit, tanpa aturan
   perlindungan apa pun, sehingga tidak ada gate persetujuan manusia untuk
   rollout tersebut.
3. Respons 403 berarti inventaris variable dan secret **tidak diketahui**,
   bukan kosong. Mereka harus diperiksa ulang dengan token yang memiliki
   akses administrasi repository sebelum rollout; `GITHUB_TOKEN` built-in
   tidak dapat membacanya.
4. Tidak ada apa pun di repositori ini yang dapat mengubah salah satu dari
   hal di atas. Workflow, script, dan dokumen ini hanya dapat
   *mendeteksi* kontrol yang hilang dan menolak untuk melanjutkan.
   Mengonfigurasinya adalah tindakan eksplisit operator pada repository
   remote.

Repository remote **tidak** dimodifikasi selama inspeksi ini.

### 0.1 Token yang digunakan oleh job CI release-controls

Job `release-controls` di workflow CI menjalankan
`scripts/check-github-release-controls.sh` dengan `GH_TOKEN` disetel ke
`GITHUB_TOKEN` built-in. Membaca sebuah environment, ruleset, branch
protection rule, serta inventaris variable dan secret membutuhkan akses
administrasi repository yang tidak reliably dimiliki oleh token built-in,
sehingga job akan melaporkan kontrol-kontrol itu sebagai tidak dapat dibaca
dan gagal.

Agar job ini bermakna, simpan token dengan akses administrasi repository
sebagai repository secret `RELEASE_CONTROLS_TOKEN` dan biarkan job
menggunakannya. Pemeriksaan inventaris `secrets` tetap merupakan langkah
operator dalam kasus apa pun, karena mencantumkan repository secrets adalah
privilege terpisah. Perilaku fail-closed adalah disengaja: kontrol yang
tidak dapat dibuktikan diperlakukan sebagai tidak ada.

## 1. Pengaturan repository GitHub

| # | Item | Cara mengonfigurasi | Cara memverifikasi |
|---|---|---|---|
| 1.1 | Environment `production` ada | Settings → Environments → New environment | `scripts/check-github-release-controls.sh` membaca environment dan gagal ketika environment itu tidak ada |
| 1.2 | Environment membutuhkan reviewer | Environment → Deployment protection rules → Required reviewers | Script yang sama gagal ketika jumlah reviewer nol |
| 1.3 | Environment membatasi branch deployment | Environment → Deployment branches | Workflow deploy tambahan lagi menolak revisi yang tidak berasal dari protected branch atau dari tag |
| 1.4 | Protected branch (`main`) memiliki ruleset atau branch protection yang membutuhkan CI check | Settings → Rules → Rulesets, atau Settings → Branches | Script gagal ketika tidak ditemukan ruleset aktif maupun branch protection |
| 1.5 | Status check yang wajib adalah nama-nama job CI | Branch protection → Require status checks | Workflow deploy menolak untuk deploy tanpa CI run yang berhasil untuk revisi persis itu, sehingga branch protection menjadi gate kedua yang independen |

### 1.5.1 Ref rilis

| # | Item | Persyaratan | Cara memverifikasi |
|---|---|---|---|
| 1.5.1.1 | Nama protected branch | Repository variable `RELEASE_PROTECTED_BRANCH` menyebutnya; default-nya `main` | Workflow deploy menolak revisi yang CI run berhasilnya tidak berada di branch ini |
| 1.5.1.2 | Pola tag rilis | Repository variable `RELEASE_TAG_PATTERN` menyebutnya; default-nya `v*` | Workflow deploy menolak tag yang tidak cocok dengannya |
| 1.5.1.3 | Workflow CI berjalan untuk tag rilis | Workflow CI trigger pada `push` dari tag `v*`, sehingga deployment tag memiliki CI run yang bisa ditunjuk | Workflow deploy mencari CI run yang berhasil pada tag tersebut |

Hanya CI run `push` atau `workflow_dispatch` pada protected branch atau pada
tag rilis yang mengotorisasi sebuah deployment. CI run `pull_request` tidak
pernah, apa pun kata input `source_sha`.

### 1.6 Variable repository

Buat ini sebagai repository variables atau environment variables:

| Variable | Contoh | Digunakan oleh |
|---|---|---|
| `PUBLIC_APP_URL` | `https://app.example.com` | Validator dan smoke check |
| `PUBLIC_HOST` | `app.example.com` | Validator, Caddyfile, dan TLS smoke check |
| `CLIENT_URLS` | `https://app.example.com` | Origin allowlist backend |
| `ACME_EMAIL` | `operations@example.com` | Kontak ACME Caddy |
| `MONGO_IMAGE` | `docker.io/library/mongo@sha256:<64 hex>` | File compose |
| `CADDY_IMAGE` | `docker.io/library/caddy@sha256:<64 hex>` | File compose |
| `RELEASE_PROTECTED_BRANCH` | `main` | Workflow deploy: satu-satunya branch yang boleh mengotorisasi deployment |
| `RELEASE_TAG_PATTERN` | `v*` | Workflow deploy: tag-tag yang boleh mengotorisasi deployment |
| `TRIVY_IMAGE` | `aquasec/trivy:0.58.1@sha256:<64 hex>` | Scan image CI dan publish; opsional, default workflow di-pin ke digest |

Nilai variable harus berupa referensi digest yang persis untuk image-image
tersebut.

Variable `MONGO_IMAGE` dan `CADDY_IMAGE` harus berupa digest yang **sama**
dengan yang digunakan oleh file environment host. Sebelum rollout workflow
deploy membandingkan set image yang di-resolve Compose di host dengan empat
digest dalam approved release manifest, dan sebuah perbedaan menghentikan
rollout. File environment host yang masih menyebut image MongoDB atau Caddy
yang lebih lama harus diperbarui sebelum rollout berikutnya.

### 1.7 Repository secrets

| Secret | Tujuan |
|---|---|
| `VPS_HOST`, `VPS_USER`, `VPS_SSH_PORT` | Host deployment |
| `VPS_SSH_KEY` | Private key yang digunakan untuk deployment |
| `VPS_SSH_HOST_KEY` | Host key yang di-pin dari host deployment, dalam format `known_hosts` |
| `VPS_DEPLOY_PATH` | Direktori deployment, misalnya `/opt/sigap` |
| `VPS_GHCR_USERNAME`, `VPS_GHCR_TOKEN` | Credential registry yang digunakan host untuk pull image |
| `SESSION_SECRET` | Secret penandatanganan session; satu-satunya secret aplikasi yang dibaca runtime |
| `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD` | Identitas root bootstrap |
| `MONGO_APP_USERNAME`, `MONGO_APP_PASSWORD` | Identitas aplikasi |
| `MONGO_BACKUP_USERNAME`, `MONGO_BACKUP_PASSWORD` | Identitas cadangan |
| `MONGO_RESTORE_USERNAME`, `MONGO_RESTORE_PASSWORD` | Identitas pemulihan |
| `COMPOSE_MONGODB_URI` | URI aplikasi; ia harus mengautentikasi sebagai identitas aplikasi dan menggunakan `authSource=<application database>` |
| `RELEASE_MANIFEST_SIGNING_KEY_B64` | Signing key yang di-encode base64. **Wajib**: job publish menolak membuat release manifest tanpa tanda tangan, sehingga rollout mustahil tanpanya. |
| `RELEASE_MANIFEST_PUBLIC_KEY_B64` | Public key yang di-encode base64. **Wajib**: job deploy menolak roll out tanpanya, selalu menetapkan `REQUIRE_RELEASE_MANIFEST_SIGNATURE=true`, dan karenanya gagal pada manifest yang tidak ditandatangani, hilang, atau dimodifikasi. |
| `RELEASE_CONTROLS_TOKEN` | Token dengan akses administrasi repository; job CI `release-controls` menggunakannya untuk membaca environment, rulesets, branch protection, dan inventaris variable |
| `GOOGLE_FORM_APPS_SCRIPT_URL` | URL `https://script.google.com/macros/s/<deployment-id>/exec` yang stabil dari deployment Apps Script yang dilindungi; jangan pernah menyimpan URL redirect `script.googleusercontent.com/macros/echo` yang ephemeral |
| `GOOGLE_FORM_LIST_TOKEN` | **Wajib** canonical guest-list token, minimal 32 karakter. Ia harus sama dengan Script Property Apps Script `GOOGLE_FORM_LIST_TOKEN` dan token deployment-host yang efektif. |
| `GOOGLE_FORM_IMAGE_RELAY_TOKEN` | Canonical relay token foto tamu, opsional, minimal 32 karakter dan berbeda dari list token. Ketika ada, ia harus sama dengan Script Property Apps Script `GOOGLE_FORM_IMAGE_RELAY_TOKEN` dan token deployment-host yang efektif. Ketika tidak ada, cabang relay Apps Script yang dilindungi harus melaporkan `IMAGE_RELAY_NOT_CONFIGURED`. |

Tidak ada **CSRF secret** yang perlu disediakan. Sesuai ADR-0005 runtime API
tidak membacanya: setiap session menerima CSRF token acak yang independen
yang hash SHA-256-nya disimpan di sisi server, dan browser mengirim token
itu kembali di header `x-csrf-token`. File Compose, workflow CI, validator
rilis, dan template environment karenanya tidak mendefinisikan atau
mensyaratkan variable `CSRF_SECRET`, dan menyediakan satu hanya akan
mengimplikasikan dependensi runtime yang tidak ada.

`scripts/check-github-release-controls.sh` memverifikasi keberadaan
secret `VPS_*`. `GITHUB_TOKEN` built-in tidak dapat mencantumkan repository
secrets, sehingga pemeriksaan inventaris secret dilewati oleh job CI dan
harus dijalankan oleh operator dengan token administrasi:

```bash
GH_TOKEN=<administration token> \
  scripts/check-github-release-controls.sh --repository <owner>/<repository>
```

## 2. Host deployment

| # | Item | Persyaratan | Cara memverifikasi |
|---|---|---|---|
| 2.1 | Docker Engine dan plugin Compose | `docker compose version` harus berhasil | Preflight menjalankan `docker compose config` |
| 2.2 | User deployment khusus | Bukan `root`; memiliki `<deploy-path>` | Operator |
| 2.3 | Path deployment | `<deploy-path>` berisi `docker-compose.prod.yml`, `Caddyfile`, `.env`, `mongo/init/`, dan `scripts/` | Workflow deploy menyalin file-file tersebut |
| 2.4 | File environment | `<deploy-path>/.env`, mode `600`, diisi dari `deploy/production.env.example` | Preflight membaca variable-variable-nya |
| 2.4.1 | File environment host menyebut image yang disetujui | `<deploy-path>/.env` mendefinisikan `MONGO_IMAGE` dan `CADDY_IMAGE` dengan digest yang disetujui yang sama seperti repository variables | `scripts/verify-host-image-set.sh` membandingkan set image Compose yang efektif dengan digest yang disetujui sebelum rollout dan menolak sebuah perbedaan |
| 2.4.2 | File environment rilis | `<deploy-path>/.release.env` ditulis oleh workflow deploy dengan `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `MONGO_IMAGE`, `CADDY_IMAGE`, dan `SOURCE_SHA` | `scripts/prepare-release-env.sh --verify` menolak referensi yang tidak mendeklarasikan set empat-image lengkap |
| 2.4.3 | Referensi rollback | `<deploy-path>/rollback/<sha>.env` menyimpan set empat-image lengkap dari rilis sebelumnya; instalasi awal dicatat sebagai `<deploy-path>/rollback/<sha>.no-previous-release` | Workflow deploy memverifikasi referensi sebelum rollout dan menolak rollout yang tidak memilikinya |
| 2.4.4 | Tidak ada image variable ambient di host | Shell profile user deployment tidak meng-export `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `MONGO_IMAGE`, atau `CADDY_IMAGE` | Docker Compose memberikan precedence lebih tinggi pada environment proses daripada nilai `--env-file`. Pemeriksaan dan rollout keduanya menghapus variable-variable itu, sehingga variable yang ter-export tidak bisa lolos pemeriksaan maupun mengubah apa yang di-deploy. |
| 2.4.5 | Sumber canonical token Google Form | `.env` host mengonfigurasi tepat satu sumber per token. Mode file-backed menggunakan `GOOGLE_FORM_LIST_TOKEN_FILE=/run/secrets/<file-name>` dan, ketika diaktifkan, `GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE=/run/secrets/<file-name>`; file host yang cocok ber-mode `600` di bawah `<deploy-path>/secrets/`. Nilai inline dan file-backed tidak boleh sama-sama disetel untuk token yang sama. | Runtime menolak kedua bentuk secara bersamaan, validator rilis mensyaratkan bentuk canonical `/run/secrets/<file-name>`, dan `scripts/verify-google-form-token-binding.sh` membandingkan nilai host yang ter-resolve dengan digest GitHub secret. |
| 2.4.6 | Satu nilai token canonical di ketiga titik kontrol | Nilai yang ter-resolve di host deployment harus sama dengan GitHub secret `GOOGLE_FORM_LIST_TOKEN` dan Script Property Apps Script dengan nama yang sama; nilai relay opsional harus memenuhi aturan yang sama di seluruh host, GitHub, dan Script Property `GOOGLE_FORM_IMAGE_RELAY_TOKEN`. | Smoke check Apps Script yang dilindungi membuktikan nilai GitHub-secret terhadap deployment, dan deployment-host binding check membuktikan nilai host terhadap digest GitHub-secret. Tidak ada pemeriksaan yang mencetak token atau digest. |
| 2.5 | Host key | `ssh-keyscan -p <port> <host>` ditinjau oleh operator dan disimpan di secret `VPS_SSH_HOST_KEY` | `StrictHostKeyChecking=yes` gagal ketika tidak cocok |
| 2.6 | Firewall | Hanya 80 dan 443 yang dapat dijangkau dari internet; 27017 tidak dipublikasikan | Operator |
| 2.7 | Record DNS | `PUBLIC_HOST` resolve ke host | TLS smoke check gagal jika tidak |
| 2.8 | Ruang disk | Ruang untuk image, volume, dan cadangan lokal | Operator |
| 2.9 | Target cadangan | Lokasi terenkripsi, access-controlled, off-host | **Tidak dapat diverifikasi oleh repositori.** Lihat runbook cadangan. |
| 2.10 | Jadwal cadangan | `cron` atau systemd timer yang menjalankan `scripts/backup-mongodb.sh` | **Tidak dapat diverifikasi oleh repositori.** |
| 2.10.1 | Jadwal cadangan `uploads_data` | Snapshot terjadwal terpisah dari volume unggahan privat, disalin ke target off-host yang disetujui | **Tidak diimplementasikan atau dapat diverifikasi oleh repositori.** Script cadangan MongoDB tidak mencakup byte image; rilis image tamu/trafo/avatar produksi tetap NO-GO sampai ini ditetapkan. |
| 2.11 | Jadwal rehearsal pemulihan | Rehearsal terisolasi periodik yang membuktikan sebuah cadangan dapat dipulihkan | **Tidak dapat diverifikasi oleh repositori.** |
| 2.11.1 | Rehearsal pemulihan `uploads_data` | Pemulihan upload-volume terisolasi periodik yang merekonsiliasi jumlah/byte file yang disetujui tanpa mencatat nama image di log | **Tidak diimplementasikan atau dapat diverifikasi oleh repositori.** Diputuhkan sebelum rilis image tamu/trafo/avatar produksi. |
| 2.11.2 | Persetujuan retensi file terunggah | Masa retensi terpisah yang disetujui dan kepemilikan penghapusan/audit untuk file avatar/trafo/tamu yang live dan salinan cadangannya | **Tidak dapat diverifikasi oleh repositori.** Repositori tidak menyimpulkan periode legal atau menghapus foto tamu yang live. |

### 2.12 Persiapan host, langkah demi langkah

```bash
# 1. Create the deployment user and the directory.
sudo adduser --disabled-password --gecos '' sigapdeploy
sudo install -d -o sigapdeploy -g sigapdeploy -m 750 /opt/sigap
sudo install -d -o sigapdeploy -g sigapdeploy -m 750 /opt/sigap/mongo/init
sudo install -d -o sigapdeploy -g sigapdeploy -m 750 /opt/sigap/scripts/lib

# 2. Create the environment file and the canonical Google Form secret files.
sudo install -d -m 700 -o sigapdeploy -g sigapdeploy /opt/sigap/secrets
sudo install -m 600 -o sigapdeploy -g sigapdeploy /dev/null \
  /opt/sigap/secrets/google-form-list-token
sudo -u sigapdeploy sh -c \
  'openssl rand -base64 48 > /opt/sigap/secrets/google-form-list-token'
sudo install -m 600 -o sigapdeploy -g sigapdeploy /dev/null /opt/sigap/.env
sudo -u sigapdeploy nano /opt/sigap/.env
#   Fill in every value from deploy/production.env.example.
#   Keep GOOGLE_FORM_LIST_TOKEN empty and set
#   GOOGLE_FORM_LIST_TOKEN_FILE=/run/secrets/google-form-list-token.
#   The relay token is optional: leave both relay variables empty to disable
#   the relay, or create /opt/sigap/secrets/google-form-image-relay-token with
#   mode 600 and set only
#   GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE=/run/secrets/google-form-image-relay-token.
#   Provision the exact same trimmed list/relay values as the corresponding
#   GitHub secrets and Apps Script Script Properties without printing them.
#   Generate other secrets with: openssl rand -base64 48
#   MONGO_IMAGE and CADDY_IMAGE must be the approved digests, and they must
#   match the repository variables of the same name; the rollout refuses a
#   host image set that differs from the approved one.

# 3. Record the host key for the pinned known_hosts entry.
ssh-keyscan -p 22 deploy.example.com > /tmp/hostkey
#   Review the fingerprint with an out-of-band channel, then store it in the
#   VPS_SSH_HOST_KEY repository secret.

# 4. Install the Compose plugin and verify it.
docker compose version

# 5. Check that the host would deploy exactly the approved image set.
#    Run this from the repository with the same values as the host file.
scripts/verify-host-image-set.sh \
  --compose-file deploy/docker-compose.prod.yml \
  --env-file /opt/sigap/.env \
  --expected ghcr.io/<owner>/<repository>/backend@sha256:<64 hex> \
  --expected ghcr.io/<owner>/<repository>/frontend@sha256:<64 hex> \
  --expected docker.io/library/mongo@sha256:<64 hex> \
  --expected docker.io/library/caddy@sha256:<64 hex>
```

## 3. Identitas dan role MongoDB

| # | Item | Persyaratan | Referensi |
|---|---|---|---|
| 3.1 | Script inisialisasi telah berjalan | Pada volume **baru** | `deploy/mongo/README.md` |
| 3.2 | Role terbatas ada | `sigapBackupRole` dan `sigapRestoreRole` di `admin` | `deploy/mongo/README.md` |
| 3.3 | Volume yang sudah ada telah direkonsiliasi | Init script **tidak** berjalan ulang; role dari volume yang sudah ada harus direkonsiliasi oleh job yang disetujui terpisah | `deploy/mongo/README.md` bagian 2 |
| 3.4 | Credential root bootstrap telah dicabut | Pencabutan adalah prosedur operator break-glass | `deploy/mongo/README.md` bagian 3 |

## 4. Verifikasi sebelum rollout pertama

Jalankan ini secara berurutan:

```bash
# 1. The remote GitHub release controls.
GH_TOKEN=<administration token> \
  scripts/check-github-release-controls.sh --repository <owner>/<repository>

# 2. The action pins.
node scripts/check-action-pins.js
node scripts/check-action-pins.js --verify-remote

# 3. The release configuration.
PUBLIC_APP_URL=https://app.example.com \
PUBLIC_HOST=app.example.com \
CLIENT_URLS=https://app.example.com \
ACME_EMAIL=operations@example.com \
BACKEND_IMAGE=ghcr.io/<owner>/<repo>/backend@sha256:<64 hex> \
FRONTEND_IMAGE=ghcr.io/<owner>/<repo>/frontend@sha256:<64 hex> \
MONGO_IMAGE=docker.io/library/mongo@sha256:<64 hex> \
CADDY_IMAGE=docker.io/library/caddy@sha256:<64 hex> \
SESSION_SECRET=... \
MONGO_ROOT_USERNAME=... MONGO_ROOT_PASSWORD=... \
MONGO_APP_USERNAME=... MONGO_APP_PASSWORD=... \
MONGO_BACKUP_USERNAME=... MONGO_BACKUP_PASSWORD=... \
MONGO_RESTORE_USERNAME=... MONGO_RESTORE_PASSWORD=... \
COMPOSE_MONGODB_URI=... \
EXPECTED_GHCR_OWNER=<owner> EXPECTED_GHCR_REPOSITORY=<owner>/<repo> \
  scripts/validate-production-release.sh

# 4. The image set that the host would deploy.
#    Both environment files are required: the image set is resolved from the
#    files, never from an ambient shell variable.
scripts/verify-host-image-set.sh \
  --compose-file deploy/docker-compose.prod.yml \
  --env-file <deploy-path>/.env \
  --env-file <deploy-path>/.release.env \
  --expected ghcr.io/<owner>/<repo>/backend@sha256:<64 hex> \
  --expected ghcr.io/<owner>/<repo>/frontend@sha256:<64 hex> \
  --expected docker.io/library/mongo@sha256:<64 hex> \
  --expected docker.io/library/caddy@sha256:<64 hex>

# 5. A backup and an isolated restore rehearsal.
scripts/backup-mongodb.sh --dry-run
scripts/restore-mongodb.sh <archive> --rehearsal --dry-run
```

## 5. Yang **tidak** dicakup oleh checklist ini

- Certificate authority dan akun ACME.
- Proses persetujuan organisasional untuk digest image; workflow membaca
  GitHub deployment record, tetapi manusia harus memutuskan.
- Proses respons insiden, jadwal on-call, dan kontak eskalasi.
- Retensi jangka panjang untuk SBOM, provenance, dan artefak scan.
- Kewajiban legal dan kontraktual seputar data pribadi di database;
  cadangan berisi data pribadi produksi dan harus ditangani dengan
  semestinya.