# Runbook rilis produksi — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Production release runbook — SIGAP ULP Labuhan](../../operations/production-release.md).

Runbook ini menjelaskan bagaimana sebuah rilis diproduksi, di-gate,
disetujui, dan di-roll out. Ia menyatakan secara persis check mana yang
berjalan di CI dan check mana yang berjalan di host deployment.

## 1. Model rilis

```mermaid
flowchart TD
    Commit["Commit di-push ke protected branch"] --> CI["Workflow CI pada commit persis itu"]
    CI --> Gates{"Semua gate CI lolos?"}
    Gates -->|"tidak"| Stop["Rilis dihentikan"]
    Gates -->|"ya"| DeployTrigger["Workflow deploy dipicu oleh workflow_run"]
    DeployTrigger --> Resolve["Resolve source_sha<br/>(heksadesimal 40 persis, bukan branch atau ref floating)"]
    Resolve --> Publish["Build dan push image ber-tag revisi<br/>hanya sha-<source_sha>"]
    Publish --> Digests["Tangkap digest sha256 yang dipublikasikan"]
    Digests --> Bundle["Build release bundle + SHA256SUMS"]
    Bundle --> Manifest["Buat dan tanda tangani release manifest"]
    Manifest --> Approve["Persetujuan environment dicatat di<br/>production deployment record"]
    Approve --> Host["Salin bundle ke host deployment"]
    Host --> Verify["Verifikasi checksum bundle dan konfigurasi Caddy"]
    Verify --> Rollout["compose pull, compose up -d --wait"]
    Rollout --> Smoke{"Smoke check lolos?"}
    Smoke -->|"tidak"| Rollback["Rollback ke revisi sebelumnya yang tercatat"]
    Smoke -->|"ya"| Record["Catat bukti rilis"]
```

## 2. Gate CI (`.github/workflows/ci.yml`)

| Job | Apa yang dibuktikannya | Bagaimana ia gagal |
|---|---|---|
| `lint` | Sumber root dan frontend lolos lint, frontend lolos type-check, dan setiap shell script ter-parse (`bash -n`) dan lolos ShellCheck | Exit non-zero dari `npm run lint`, `npm run typecheck`, `bash -n`, atau `shellcheck` |
| `action-pins` | Setiap GitHub Action yang digunakan workflow di-pin ke SHA commit 40 karakter yang persis, dan SHA itu adalah yang tercatat di registry yang telah ditinjau `security/action-pins.json`; repository upstream di-query untuk memastikan commit itu ada | Tag atau branch floating; commit yang tidak ada di registry; SHA registry yang berbeda dari workflow; commit upstream yang tidak dapat di-resolve oleh GitHub API (HTTP 404/422) |
| `contracts` | Kontrak API yang terdokumentasi, route Express, dan klien frontend sepakat; registry pengecualian valid; metadata lisensi dependency dapat diterima | Gate contract melaporkan perbedaan yang tidak terdaftar di `security/contract-gate-exceptions.json`; sebuah pengecualian kedaluwarsa atau tidak memiliki owner; sebuah lisensi hilang atau dilarang |
| `backend` | Test suite backend dan coverage run lolos, dan dependency tree tidak memiliki advisory HIGH/CRITICAL yang tidak disetujui | Test yang gagal; Trivy melaporkan kerentanan HIGH/CRITICAL yang tidak disetujui |
| `frontend` | Test suite frontend dan production build lolos, dan dependency tree frontend bersih | Test yang gagal, build yang gagal, atau advisory yang tidak disetujui |
| `e2e` | Test end-to-end dan visual lolos terhadap service MongoDB yang di-pin digest-nya | Test yang gagal |
| `secrets` | Tidak ada credential yang ada di riwayat commit maupun di working tree | Gitleaks melaporkan sebuah temuan |
| `images` | Image backend dan frontend final ter-build, image di-scan, dan SBOM ditambah provenance build dihasilkan dan disimpan | Kegagalan build, advisory yang tidak disetujui, atau file bukti yang hilang |
| `release-controls` | Kontrol rilis GitHub remote benar-benar ada | `scripts/check-github-release-controls.sh` melaporkan kontrol yang hilang atau tidak dapat diverifikasi |

Job image berjalan **setelah** setiap gate lain. Sebuah rilis karenanya hanya
mungkin ketika gate lint, type check, action pin, contract, licence, secret,
test, dan scan semuanya lolos untuk commit yang sama.

### 2.0 Gate action pin

Setiap referensi `uses:` di `.github/workflows/*.yml` harus di-pin ke SHA
commit 40 karakter yang persis. `scripts/check-action-pins.js` membandingkan
workflow dengan registry yang telah ditinjau `security/action-pins.json`,
yang mencatat, untuk setiap action, versi upstream dan commit yang
dirujuk oleh versi itu:

| Action | Versi | Commit |
|---|---|---|
| `actions/checkout` | `v4.2.2` | `11bd71901bbe5b1630ceea73d27597364c9af683` |
| `actions/setup-node` | `v4.4.0` | `49933ea5288caeca8642d1e84afbd3f7d6820020` |
| `actions/upload-artifact` | `v4.4.3` | `b4b15b8c7c6ac21ea08fcf65892d2ee8f75cf882` |
| `actions/download-artifact` | `v4.3.0` | `d3f86a106a0bac45b974a628896c90dbdf5c8093` |
| `docker/setup-buildx-action` | `v3.12.0` | `8d2750c68a42422c14e847fe6c8ac0403b4cbd6f` |
| `docker/login-action` | `v3.6.0` | `5e57cd118135c172c3672efd75eb46360885c0ef` |
| `docker/build-push-action` | `v6.19.2` | `10e90e3645eae34f1e60eeb005ba3a3d33f178e8` |

Setiap commit di-resolve dengan `git ls-remote` terhadap tag upstream
(sebuah annotated tag di-peel ke commit yang ditunjuknya) dan dikonfirmasi
dengan GitHub commits API pada 2026-11-27. Registry adalah satu-satunya
tempat di mana sebuah pin boleh diubah, sehingga commit yang salah ketik
atau tidak ada tertangkap oleh gate alih-alih oleh workflow run yang gagal.

`node scripts/check-action-pins.js --verify-remote` tambahan lagi
meng-query repository upstream. Commit yang tidak dapat di-resolve oleh API
upstream selalu merupakan error. API upstream yang tidak dapat dijangkau
atau rate-limited adalah error secara default dan peringatan dengan
`--allow-unavailable`; job CI menggunakan `--allow-unavailable` hanya untuk
langkah remote, sehingga perbandingan registry selalu berjalan dan pin yang
salah selalu menggagalkan build.

**Pin yang digantikan.** Pin `actions/setup-node` yang lebih awal
`11d5960a326750d5838078e36cf38b85af677262` tidak ada; GitHub API
menjawab `422 No commit found for SHA`. Pin itu diganti dengan
`49933ea5288caeca8642d1e84afbd3f7d6820020`, commit yang ditunjuk oleh tag
`v4.4.0`.

Job `release-controls` menggunakan `RELEASE_CONTROLS_TOKEN` ketika ia
dikonfigurasi dan `GITHUB_TOKEN` built-in jika tidak. Membaca sebuah
environment, ruleset, branch protection rule, dan inventaris variable
membutuhkan akses administrasi repository, sehingga tanpa token itu job
melaporkan kontrol-kontrol itu sebagai tidak dapat dibaca dan gagal.
Inventaris secret selalu dilewati di CI, karena mencantumkan repository
secrets adalah privilege terpisah; itu dicakup oleh run operator terhadap
script yang sama. Lihat
[Checklist persiapan operator](operator-setup-checklist.md#01-token-yang-digunakan-oleh-job-ci-release-controls).

### 2.1 Gate contract bersifat jujur

`scripts/check-api-contract.js` membandingkan tiga sumber:

1. tabel endpoint di `docs/api/overview.md`;
2. route yang didaftarkan oleh aplikasi Express, beserta mount path-nya;
3. path dan method yang dipanggil oleh `frontend/src/services/api.ts`.

Sebuah perbedaan adalah **kegagalan** kecuali ia terdaftar di
`security/contract-gate-exceptions.json` dengan `owner`, `rationale`, dan
tanggal `expiresAt`. Pengecualian yang kedaluwarsa menggagalkan build. Gate
tidak pernah menulis ulang kontrak dan tidak pernah menurunkan peringkat
sebuah perbedaan menjadi peringatan.

Perbedaan terdaftar saat ini ada dua:

| Method | Path | Tipe | Alasan |
|---|---|---|---|
| `GET` | `/api/health` | operational-endpoint | Probe liveness operasional di luar kontrak yang berversi |
| `GET` | `/api/ready` | operational-endpoint | Probe readiness operasional di luar kontrak yang berversi |

Filter ekspor terdokumentasi dan diimplementasikan sebagai `view`; klien
mengirim parameter `view` yang sama. divergensi `category`/`view` yang
sebelumnya hanya di dokumentasi telah dikoreksi di `docs/api/overview.md`
dan bukan merupakan perbedaan kontrak yang masih terbuka.

### 2.1.1 Perbedaan kontrak yang telah diselesaikan

Registry juga mencatat bagaimana dua perbedaan lama ditutup, sehingga
perubahan dokumentasi yang di-revert akan diperhatikan alih-alih dibuka
kembali secara diam-diam:

| Perbedaan sebelumnya | Penyelesaian |
|---|---|
| `POST /api/v1/auth/profile/avatar` tidak terdokumentasi | `docs/api/overview.md` kini mendokumentasikan unggah avatar multipart, sehingga pengecualian `undocumented-implementation` dihapus. |
| `GET /api/v1/auth/avatar/:userId` tidak terdokumentasi | `docs/api/overview.md` kini mendokumentasikan unduhan avatar, sehingga pengecualian `undocumented-implementation` dihapus. |

Entri yang tidak lagi sesuai dengan perbedaan apa pun dihapus dari
registry: entri basi akan membuka kembali lubang yang sudah ditutup
dokumentasi secara diam-diam. Jika dokumentasi di-revert, pengecualian harus
terdaftar ulang dengan peninjauan baru.

### 2.2 Gate licence adalah ekuivalen yang terbatas dan jujur

`scripts/check-license-policy.js` membaca metadata dependency yang terinstal
dan mengevaluasi ekspresi lisensi yang dideklarasikan oleh setiap paket. Ia
menerima lisensi permissif yang tercantum di kebijakan, menghormati
operator `OR`/`AND`/`WITH`, dan menolak paket yang tidak mendeklarasikan
lisensi atau mendeklarasikan lisensi yang dilarang.

Ini sengaja **tidak** diklaim sebagai audit lisensi legal yang lengkap: ia
tidak me-resolve kewajiban lisensi transitif dari peer dependencies
opsional yang tidak terinstal, dan ia tidak membaca teks lisensi. Satu
pengecualian terdaftar di `security/license-exceptions.json` untuk
`buffers@0.1.1`, yang tidak membawa field lisensi:

| Paket | Alasan | Owner | Kedaluwarsa |
|---|---|---|---|
| `buffers@0.1.1` | Paket tidak mendeklarasikan field lisensi; ia adalah dependency transitif dari rantai pemrosesan image dan tidak dapat dijangkau dari input yang tidak tepercaya | dependency-review-owner | 2026-12-31 |

## 3. Workflow deploy (`.github/workflows/deploy.yml`)

### 3.1 Resolusi revisi

- Workflow dipicu oleh `workflow_run` setelah workflow `CI`
  selesai, atau secara manual dengan input `source_sha` atau `release_tag`.
- Revisi yang ter-resolve harus cocok dengan `^[0-9a-f]{40}$`. Nama branch,
  ref pull request, nama tag, atau `HEAD` tidak pernah diterima.
- Sebuah tag di-resolve melalui `git ls-remote` ke commit persis yang
  ditunjuknya. Tag lightweight maupun annotated didukung: annotated tag
  di-peel (`refs/tags/<tag>^{}`) ke commit yang ditunjuknya, dan lightweight
  tag digunakan apa adanya.
- Checkout menggunakan `ref: <source_sha>` dan workflow kemudian membaca
  ulang `git rev-parse HEAD` serta menolak untuk melanjutkan ketika ia
  berbeda dari revisi yang ter-resolve.

**Hanya ref yang diizinkan yang boleh mengotorisasi deployment.** CI run
yang berhasil membuktikan bahwa sebuah perubahan dapat diuji, bukan bahwa
perubahan itu dapat diriliskan, sehingga CI run `pull_request` tidak pernah
mengotorisasi rollout:

| Trigger | Persyaratan |
|---|---|
| `workflow_run` setelah CI | CI run concludes dengan `success`, event-nya `push` atau `workflow_dispatch`, dan ref-nya adalah protected branch (`vars.RELEASE_PROTECTED_BRANCH`, default `main`) atau tag rilis yang cocok dengan `vars.RELEASE_TAG_PATTERN` (default `v*`) |
| `workflow_dispatch` dengan `source_sha` | SHA harus memiliki **CI run yang berhasil dari ref yang diizinkan** — workflow mencari CI run yang berhasil untuk SHA itu dan hanya menerima run `push` atau `workflow_dispatch` pada protected branch atau pada tag rilis |
| `workflow_dispatch` dengan `release_tag` | Tag harus cocok dengan pola tag rilis dan harus resolve ke SHA commit yang persis; SHA itu kemudian harus lolos gate CI allowed-ref yang sama |

Sebuah `source_sha` manual yang menunjuk ke head sebuah pull request, sebuah
feature branch, atau commit yang satu-satunya CI run berhasilnya adalah run
`pull_request` ditolak. Protected branch dan pola tag rilis adalah repository
variables, sehingga operator dapat mengubahnya tanpa mengedit workflow;
default-nya adalah `main` dan `v*`.

Workflow CI sendiri trigger pada `push` ke `main`, pada `push` dari tag
`v*`, pada `pull_request`, dan pada `workflow_dispatch`, sehingga CI run
yang mengotorisasi deployment tag benar-benar ada untuk sebuah tag.

### 3.2 Publikasi

- Satu-satunya tag yang dipublikasikan adalah `sha-<source_sha>`. Tidak ada
  tag `latest` dan tidak ada tag yang diturunkan dari branch.
- Digest `sha256` yang dipublikasikan dibaca kembali dari output build dan
  divalidasi dengan `^sha256:[0-9a-f]{64}$` sebelum digunakan.
- **Digest yang dipublikasikan di-scan sebelum persetujuan dicatat.** Scan
  Trivy dijalankan terhadap
  `ghcr.io/<owner>/<repository>/backend@<digest>` dan digest frontend
  yang cocok — byte persis yang akan di-pull oleh host — bukan terhadap
  build lokal. Temuan HIGH atau CRITICAL yang tidak dicakup oleh registry
  pengecualian yang disetujui menggagalkan job publish, dan laporan scan
  disimpan sebagai artefak `published-image-scan-<source_sha>`.
- Referensi scanner adalah digest persis yang telah ditinjau
  (`aquasec/trivy:0.58.1@sha256:ab70a02200597efa04748f210f793936eb647cbcdb0ea69cc30b226d6f5a22c7`).
  Ia **tidak** diambil dari repository variable: referensi scanner yang
  dikendalikan operator atau mutable di jalur publish produksi akan
  mengganti scanner yang telah ditinjau dengan yang belum ditinjau. Job
  publish memastikan bahwa referensi scanner masih digest yang disetujui
  sebelum ia men-scan apa pun.
- Deployment me-pull `ghcr.io/<owner>/<repository>/backend@sha256:<digest>`
  dan image frontend yang cocok. Tag tidak pernah digunakan saat deploy.
- Atestasi SBOM dan provenance diminta (`sbom: true`,
  `provenance: mode=max`).
- **Release manifest selalu ditandatangani.** Job publish membutuhkan
  secret `RELEASE_MANIFEST_SIGNING_KEY_B64`; ketika secret itu hilang atau
  ter-decode menjadi kunci kosong, job gagal. Tidak ada jalur tanpa tanda
  tangan, dan file signature harus ada sebelum job berhasil. Manifest
  ditandatangani dengan Ed25519 dan signature detached-nya ikut bersama
  bundle.

### 3.3 Rollout di host

1. Release bundle disalin ke `<deploy-path>/releases/<source_sha>/bundle`.
2. `scripts/verify-release-bundle.sh` memverifikasi manifest `SHA256SUMS` di
   host.
3. `caddy validate` dijalankan terhadap image Caddy yang di-pin dengan
   `Caddyfile` dari bundle.
4. Credential registry ditulis ke config Docker host dengan
   `docker login --password-stdin` dan dihapus dengan `docker logout` pada
   langkah `always()`.
5. File-file rilis diinstal (file Compose, Caddyfile, script init
   MongoDB, dan script runtime).
6. **Environment rilis dan referensi rollback dicatat.**
   `scripts/prepare-release-env.sh` menulis `<deploy-path>/.release.env`
   dengan set empat-image lengkap yang disetujui dan referensi rollback
   `<deploy-path>/rollback/<source_sha>.env` dengan set empat-image lengkap
   dari revisi yang live sebelum rollout. Referensi itu diverifikasi
   dengan `--verify` sebelum rollout dilanjutkan. Host yang tidak pernah
   menjalankan rilis dicatat secara eksplisit sebagai instalasi awal; host
   yang pernah menjalankan rilis tetapi set image sebelumnya tidak dapat
   di-resolve menghentikan rollout.
7. **Set image host yang efektif dibandingkan dengan digest yang disetujui.**
   `scripts/verify-host-image-set.sh` meminta Compose di host untuk set
   image yang efektif (`docker compose config --images`, di-resolve dengan
   `.env` dan `.release.env` host) dan membandingkannya sebagai set dengan
   empat digest yang dicatat oleh approved release manifest
   (`images.backend`, `images.frontend`, `images.mongo`, `images.caddy`).
   Rollout ditolak ketika set-nya berbeda, sehingga `MONGO_IMAGE` atau
   `CADDY_IMAGE` yang basi di file environment host tidak dapat men-deploy
   image yang tidak pernah divalidasi atau disetujui. Perbandingannya
   persis: setiap referensi yang diharapkan harus berupa digest
   `<repository>@sha256:<64 hex>`. Set efektif di-resolve **hanya dari file
   environment yang dideklarasikan**. Docker Compose memberikan precedence
   lebih tinggi pada environment proses daripada nilai `--env-file`, sehingga
   pemeriksaan itu menghapus `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `MONGO_IMAGE`,
   dan `CADDY_IMAGE` dari environment-nya sendiri sebelum ia meminta
   Compose. Image variable di shell profile host karenanya tidak dapat
   menimpa referensi yang disetujui.
8. **Deployment Google Apps Script yang dilindungi diverifikasi.**
   `scripts/verify-google-form-deployment.js` membuktikan bahwa deployment
   yang dipublikasikan menolak permintaan guest-list tanpa autentikasi,
   menerima canonical GitHub list token dan mengembalikan array JSON
   tingkat atas, serta melindungi photo relay dengan canonical token
   terpisah atau secara konsisten melaporkan bahwa relay dinonaktifkan.
   Pemeriksaan tidak mencetak payload tamu, token, id file upstream,
   maupun byte image apa pun.
9. **Canonical binding token Google Form diperiksa di host.**
   `scripts/verify-google-form-token-binding.sh` me-resolve sumber token
   deployment-host yang efektif (inline atau varian file canonical
   `/run/secrets/<file-name>`) dan membandingkannya dengan fingerprint
   GitHub secret. List token wajib; relay token hanya diaktifkan ketika
   rilis canonical menyediakannya. Pemeriksaan menolak konfigurasi
   inline/file secara bersamaan, token yang hilang atau lemah, dan nilai
   host yang berbeda dari GitHub secret. Ia tidak mencetak token atau
   fingerprint apa pun.
10. `docker compose pull` dan `docker compose up -d --wait --remove-orphans`
    dijalankan dengan referensi image yang di-pin. Rollout menghapus empat
    image variable yang sama dari environment ambient terlebih dahulu,
    sehingga ia me-resolve tepat set image yang baru saja diverifikasi oleh
    pemeriksaan itu.
11. Smoke check dijalankan:
    - check Apps Script yang dilindungi telah membuktikan bahwa permintaan
      guest-list tanpa autentikasi ditolak, canonical list token
      mengembalikan array JSON tingkat atas, dan cabang relay dilindungi
      token atau secara konsisten dinonaktifkan;
    - `GET <PUBLIC_APP_URL>/api/ready` harus mengembalikan `"status":"ok"` —
      ini adalah sinyal rilis, karena ini membuktikan bahwa backend hidup
      **dan** MongoDB dapat dijangkau;
    - `GET <PUBLIC_APP_URL>/healthz` harus berhasil — ini membuktikan bahwa
      lapisan statis menjawab;
    - `GET https://<PUBLIC_HOST>/healthz` harus berhasil — ini membuktikan
      bahwa endpoint TLS menyajikan revisi baru.

### 3.4 Hardening SSH

Setiap panggilan SSH dan SCP menggunakan:

```
-o StrictHostKeyChecking=yes
-o UserKnownHostsFile=~/.ssh/known_hosts
-o BatchMode=yes
```

Host key disediakan dari secret `VPS_SSH_HOST_KEY` dan ditulis ke
`known_hosts` sebelum koneksi pertama. Perubahan host key karenanya
menggagalkan rollout alih-alih diam-diam menerima host baru.

### 3.5 Permissions

| Job | Permissions |
|---|---|
| `resolve` | `contents: read`, `actions: read` |
| `publish` | `contents: read`, `packages: write` |
| `deploy` | `contents: read` (plus gate environment `production`) |

Tidak ada job yang menerima `contents: write` atau `administration: write`.

## 4. Preflight rilis (`scripts/validate-production-release.sh`)

Validator berjalan di runner sebelum apa pun disalin ke host, dan
dapat dijalankan ulang di host. Ia memiliki dua mode.

### 4.1 Gate produksi (default)

`scripts/validate-production-release.sh` tanpa argumen adalah **gate
produksi**. Ia menyetujui sebuah rilis, sehingga ia fail closed pada:

| Check | Kondisi kegagalan |
|---|---|
| Nilai yang wajib | Salah satu dari 18 variable yang wajib kosong |
| Digest image | Sebuah referensi bukan `<expected repository>@sha256:<64 lowercase hex>`; tag mutable; `sha256:not-a-digest` |
| Secret | Sebuah secret lebih pendek dari 32 karakter atau masih berisi placeholder seperti `replace_with`, `example`, atau `change_me` |
| Token Google Form | List token hilang, sebuah token dikonfigurasi inline dan melalui `*_FILE` secara bersamaan, path file-backed bukan `/run/secrets/<file-name>`, relay token opsional terlalu lemah, atau kedua token sama |
| URL publik | `PUBLIC_APP_URL` bukan HTTPS, atau host-nya berbeda dari `PUBLIC_HOST`, atau `PUBLIC_HOST` berisi scheme, port, atau path |
| Origin allowlist | `CLIENT_URLS` tidak berisi `https://<PUBLIC_HOST>` |
| Pemisahan database | `MONGO_RESTORE_DATABASE` sama dengan `MONGO_DATABASE` |
| Pemisahan identitas | Dua identitas MongoDB berbagi nama user yang sama |
| Identitas aplikasi | `COMPOSE_MONGODB_URI` mengautentikasi sebagai user lain, menggunakan password root, menargetkan database lain, atau menghilangkan `authSource=<application database>` |
| File bundle | File runtime yang wajib hilang dari release bundle |
| Checksum bundle | `SHA256SUMS` **hilang** dari release bundle, atau sebuah file tidak cocok dengannya |
| Release manifest | `RELEASE_MANIFEST` **tidak diset** atau file-nya tidak ada |
| Isi manifest | Manifest kedaluwarsa, ditandatangani dengan salah, menyebut image lain, atau ringkasan pengecualiannya tidak sesuai dengan registry repository |
| Archive bundle | `BUNDLE_ARCHIVE` tidak diset, tidak ada, atau byte-nya tidak cocok dengan `manifest.bundle.sha256` |
| Ekspansi Compose | `docker compose config` gagal |

`SHA256SUMS` yang hilang dan approved manifest yang hilang adalah
**kegagalan**, bukan check yang dilewati. Manifest checksum bundle adalah
yang membuat file-file runtime dapat diverifikasi, dan approved manifest
adalah yang membuat rilis disetujui.

Checksum bundle diverifikasi terhadap **byte archive yang sebenarnya**:
workflow deploy menetapkan `BUNDLE_ARCHIVE` ke release archive yang diunduh
secara persis, dan validator manifest membandingkan SHA-256-nya dengan
`manifest.bundle.sha256`. Checksum yang tercatat karenanya tidak hanya
diperiksa formatnya yang benar.

### 4.2 Host runtime check (`--bundle-only`)

`scripts/validate-production-release.sh --bundle-only` adalah **host
runtime check**. Ia memverifikasi bahwa file-file runtime ada dan cocok
dengan manifest checksum bundle, tanpa Node.js dan tanpa approved release
manifest. Ini adalah satu-satunya mode yang digunakan di VPS.

Ini secara eksplisit **bukan** persetujuan rilis: ia tidak dapat memverifikasi
approved manifest, signature manifest, atau checksum archive bundle yang
tercatat. Persetujuan kriptografis diverifikasi di CI dan di gate produksi.

`SKIP_COMPOSE_CONFIG=true` ada **hanya** untuk test otomatis. Workflow
deployment tidak pernah menyetelnya, dan validator mencetak peringatan
ketika ia disetel.

## 5. Bukti rilis

Berikut ini harus dilampirkan pada release record. Field yang ditandai
"recorded by the workflow" dihasilkan secara otomatis; yang lain adalah
tugas operator.

| Field | Sumber |
|---|---|
| `sourceSha` | Dicatat oleh workflow |
| `backendImage`, `frontendImage` (dengan digest-nya) | Dicatat oleh workflow |
| `mongoImage`, `caddyImage` (dengan digest-nya) | Dicatat dalam release manifest; empat digest yang sama dibandingkan dengan set image host yang efektif sebelum rollout |
| `bundle.sha256` | Dicatat dalam release manifest |
| `releaseId`, `generatedAt`, `expiresAt` | Dicatat dalam release manifest |
| `approvals[].approver`, `approvals[].approvedAt` | Dicatat dalam release manifest dari production deployment record |
| `exceptionSummary` | Dicatat dalam release manifest |
| Laporan scan image dan dependency Trivy | Artefak CI `image-scan-and-sbom`, `backend-dependency-scan` |
| Scan Trivy terhadap digest yang dipublikasikan | Artefak job publish `published-image-scan-<source_sha>` |
| SBOM CycloneDX (backend, frontend) | Artefak CI `image-scan-and-sbom` |
| Provenance build (`sourceSha`, `ref`, `runId`, image id) | Artefak CI `image-scan-and-sbom` |
| Laporan Gitleaks | Log job CI `secrets` |
| Laporan gate action pin | Artefak CI `action-pin-evidence` |
| Laporan gate contract | Artefak CI `policy-gate-evidence` |
| Laporan lisensi | Artefak CI `policy-gate-evidence` |
| Output `caddy validate` | Log job deployment |
| Set image host efektif versus digest yang disetujui | Log job deployment (langkah `Verify the effective host image set against the approved digests`) |
| Output smoke check (`/api/ready`, `/healthz`) | Log job deployment |
| Referensi rollback (`rollback/<sha>.env`) | Host deployment |
| Cadangan MongoDB yang diambil sebelum rollout, beserta checksum-nya | Operator, lihat [Cadangan dan pemulihan](backup-restore.md) |
| Snapshot `uploads_data` yang konsisten, rehearsal pemulihan terisolasi, salinan off-host terenkripsi, dan keputusan retensi live-file/cadangan yang disetujui (diperlukan ketika image produksi diaktifkan) | Pemilik operations/data-governance, lihat [Cadangan dan pemulihan](backup-restore.md#16-byte-image-yang-diunggah-berada-di-luar-cadangan-mongodb-ini) |
| Bukti rekonsiliasi role MongoDB | Operator, lihat `deploy/mongo/README.md` |

## 6. Blocker eksternal

Berikut ini **tidak** diimplementasikan oleh repositori ini dan harus
diatur di luarnya sebelum rollout produksi:

- environment GitHub `production` dengan reviewer yang wajib, ruleset aktif
  atau branch protection pada protected branch, serta repository secrets dan
  variables — lihat
  [Checklist persiapan operator](operator-setup-checklist.md);
- host deployment dengan SSH host key yang di-pin, firewall yang hanya
  mengekspos 80/443, dan instalasi Docker dengan plugin Compose;
- certificate authority TLS dan alamat kontak ACME;
- pasangan kunci release manifest yang ditandatangani (`RELEASE_MANIFEST_SIGNING_KEY_B64` untuk
  signing key dan `RELEASE_MANIFEST_PUBLIC_KEY_B64` untuk kunci
  verifikasi). **Keduanya wajib untuk rollout produksi:** job publish
  menolak membuat manifest tanpa tanda tangan, dan job deploy menolak roll
  out tanpa public key. Job deploy selalu menetapkan
  `REQUIRE_RELEASE_MANIFEST_SIGNATURE=true`, sehingga manifest yang tidak
  ditandatangani, hilang, atau dimodifikasi menggagalkan rollout;
- target cadangan terenkripsi, off-host untuk MongoDB dan, terpisah, untuk
  volume image privat `uploads_data`, ditambah keputusan retensi
  live-file/cadangan yang disetujui — lihat [Cadangan dan pemulihan](backup-restore.md);
- approver out-of-band untuk digest image — lihat
  [Persetujuan image](image-approval.md).

### 6.1 State saat ini dari kontrol rilis remote

Blocker ini **bukan teoretis**. Inspeksi read-only terhadap repository
remote `zuuisworking/20261109_053845` pada 2026-11-27 menemukan:

- **tidak ada workflow terpublikasi** — sehingga tidak ada CI run untuk
  revisi mana pun, dan gate "successful CI for this exact SHA" milik
  workflow deploy menolak setiap deployment;
- **tidak ada rulesets** (panjang daftar `rulesets` `0`);
- **tidak ada environments** (`environments` `total_count: 0`) — sehingga
  tidak ada environment `production`, tidak ada reviewer yang wajib, dan
  tidak ada deployment approval;
- **tidak ada branch protection** untuk `main` (endpoint protection
  mengembalikan 404);
- **inventaris variable dan secret yang tidak dapat diverifikasi** —
  endpoint daftar mengembalikan 403 untuk token yang aktif, sehingga
  isinya tidak diketahui dan bukan kosong.

`scripts/check-github-release-controls.sh --repository
zuuisworking/20261109_053845` fail closed dan melaporkan kontrol remote
sebagai tidak lengkap. Repository remote tidak dimodifikasi.

Selama operator belum membuat environment, ruleset atau branch protection,
serta variables dan secrets yang wajib di remote, pipeline di repositori ini
**tidak** mampu menetapkan rilis produksi yang terkontrol. File-file di
repositori ini hanya dapat mendeteksi kontrol yang hilang dan menolak untuk
melanjutkan. Lihat
[Checklist persiapan operator](operator-setup-checklist.md#0-state-terverifikasi-dari-repository-remote).