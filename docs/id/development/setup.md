# Setup Development — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Development Setup — SIGAP ULP Labuhan](../../development/setup.md).

> **Catatan kontrak kanonik (16 Desember 2026):** Kontrak API/migrasi yang berlaku jika ada penyingkatan di bawah yang berbeda: konfigurasi Google yang hilang/tidak valid diekspos sebagai `503 DEPENDENCY_UNAVAILABLE`, hanya endpoint stabil `script.google.com/.../exec` yang diterima, redirect dibatasi pada bentuk resmi `script.googleusercontent.com/macros/echo`, dan populasi pengukuran HTML adalah **53 nama trafo / 106 objek periode**, direkonsiliasi menjadi **46 nama / 92 catatan periode eligible** dan **7 nama / 14 catatan periode unresolved**. Lihat [kontrak API](../api/overview.md) dan [strategi migrasi](../database/migration.md).

Dokumen ini menjelaskan setup development yang diimplementasikan pada working tree. Gunakan Node.js `22.13.0` (sesuai `.nvmrc`/`.node-version`) untuk mereproduksi evidence lokal secara deterministik. Repository sudah memiliki test suite dan build frontend, tetapi status rilis tetap **NO-GO** sampai gate eksternal pada [implementation plan](../implementation-plan.md) ditutup. Lihat juga [Phase 0 audit](../audit/phase-0-audit.md).

## 1. Prasyarat

| Tool | Kebutuhan |
|---|---|
| Node.js | `22.13.0` untuk evidence yang disetujui; `package.json` mengizinkan `>=22.13.0` |
| npm | Toolchain npm yang sesuai dengan Node.js `22.13.0` |
| MongoDB | MongoDB `8+` lokal atau container MongoDB untuk development |
| Browser | Chrome/Edge/Firefox current dengan cookies dan developer tools |
| Source data | Akses read-only ke `.temp/sigap/` hanya untuk migrasi terkontrol |

Jangan menjalankan migrasi terhadap database produksi atau database development bersama. Gunakan database lokal/isolated dengan nama yang berbeda.

## 2. Konfigurasi environment

Salin `.env.example` ke `.env` secara lokal, kemudian isi setiap placeholder secara eksplisit. Jangan menggunakan nilai contoh yang tampak seperti secret, jangan commit `.env`, dan jangan menyalin `.env` ke image container.

```bash
cp .env.example .env
```

Konfigurasi runtime development yang dipakai backend mencakup:

```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/sigap_ulp_labuhan_development
SESSION_SECRET=<random-value-at-least-32-characters>
CLIENT_URL=http://localhost:5173
CLIENT_URLS=http://localhost:5173
GOOGLE_FORM_APPS_SCRIPT_URL=https://script.google.com/macros/s/<deployment-id>/exec
GOOGLE_FORM_LIST_TOKEN=<random-value-at-least-32-characters>
GOOGLE_FORM_IMAGE_RELAY_TOKEN=<random-value-at-least-32-characters>
IMAGE_STORAGE=local
UPLOAD_DIR=./storage/uploads
```

Aturan konfigurasi:

- Tidak ada production secret fallback.
- Session memakai random opaque token yang disimpan sebagai hash; tidak ada `JWT_SECRET` sebagai session authority.
- CSRF token dibuat acak per session dan hanya hash SHA-256-nya yang disimpan; runtime API tidak memerlukan secret CSRF (`CSRF_SECRET` tidak lagi dibaca backend, Compose, CI, maupun deployment).
- `GOOGLE_FORM_APPS_SCRIPT_URL` hanya dibaca backend dan tidak boleh masuk bundle frontend.
- Hanya URL stabil `https://script.google.com/macros/s/<deployment-id>/exec` yang valid. URL `script.googleusercontent.com/macros/echo?...` bersifat ephemeral, berubah setiap request, dan tidak boleh disimpan di environment.
- `GOOGLE_FORM_LIST_TOKEN` hanya dibaca backend, boleh memakai berkas secret melalui `GOOGLE_FORM_LIST_TOKEN_FILE`, dan harus bernilai sama dengan Script Property `GOOGLE_FORM_LIST_TOKEN` pada project Apps Script. Token ini melindungi branch daftar tamu; tanpa token, sinkronisasi gagal closed dengan `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` sebelum request upstream. Nilai harus minimal 32 karakter dan production startup mewajibkannya hanya ketika `GOOGLE_FORM_APPS_SCRIPT_URL` dikonfigurasi.
- `GOOGLE_FORM_IMAGE_RELAY_TOKEN` hanya dibaca backend, boleh memakai berkas secret melalui `GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE`, dan harus bernilai sama dengan Script Property `GOOGLE_FORM_IMAGE_RELAY_TOKEN` pada project Apps Script. Jika dikonfigurasi, nilainya harus minimal 32 karakter dan berbeda dari `GOOGLE_FORM_LIST_TOKEN`. Token tidak boleh masuk bundle frontend, log, screenshot, atau issue.
- Untuk setiap token, pilih tepat satu sumber inline atau `*_FILE`; runtime menolak keduanya aktif bersamaan. Di production, path file-backed wajib persis `/run/secrets/<file-name>`. Compose lokal memetakan `./secrets` ke `/run/secrets` secara read-only; Compose production memetakan `<deploy-path>/secrets` ke path yang sama.
- URL Google yang kosong atau tidak valid membuat integration endpoint gagal closed dengan `503 DEPENDENCY_UNAVAILABLE`; tidak ada data fallback dan browser tidak menerima endpoint upstream.
- Token relay yang kosong tidak menggagalkan sinkronisasi data tamu. Foto dilaporkan gagal melalui `imageFailedCount` dengan `imageErrorCode: "IMAGE_RELAY_NOT_CONFIGURED"`, dan sinkronisasi berikutnya mencoba ulang.
- `UPLOAD_DIR` menunjuk persistent volume yang menyimpan avatar, foto trafo, dan foto tamu ketika `IMAGE_STORAGE=local`. Isi direktori ini adalah data pribadi/privat. Kegagalan write dinormalisasi menjadi `IMAGE_STORAGE_ERROR`; pada sinkronisasi tamu, file tamu tetap tersimpan, status gambar menjadi `failed`, hitungan `imageFailedCount` bertambah, dan batch berikutnya tetap diproses. Backup/restore/retention volume `uploads_data` tetap menjadi blocker production tersendiri di UD-13.
- `IMAGE_STORAGE=drive` memindahkan penyimpanan avatar, foto trafo, dan foto tamu ke folder Google Drive privat; metadata path tetap `<directoryName>/<filename>`. Konfigurasi wajib: `GOOGLE_DRIVE_FOLDER_ID` (ID folder, bukan URL-nya) dan salah satu mode `GOOGLE_DRIVE_AUTH`. Mode `oauth` memakai `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, dan `GOOGLE_OAUTH_REFRESH_TOKEN`; file diunggah atas nama akun Google manusia dan memakai kuota Drive akun tersebut. Mode `service_account` memakai `GOOGLE_SERVICE_ACCOUNT_KEY_B64` dan hanya dapat menulis ke Shared Drive Google Workspace karena service account tidak memiliki kuota penyimpanan dan tidak dapat memiliki file di My Drive. Kredensial Drive tidak boleh masuk repository, frontend, log, atau issue.
- Production startup harus menolak placeholder, default password, dan konfigurasi development.

## 2.1 Sinkronisasi Google Form dan foto tamu

Canonical source Apps Script berada di
[`integrations/google-apps-script`](../../../integrations/google-apps-script/README.md).
Ringkasnya:

1. Form memiliki pertanyaan `Nama Tamu`, `Nama Petugas`, `No HP`, `ID Pelanggan`, `Keperluan`, dan satu file-upload opsional `Foto Dokumentasi`. `Nama Petugas` wajib untuk respons baru, tetapi backend tetap menerima respons lama yang tidak mengisinya.
2. Script deployment mengembalikan top-level JSON array pada branch default, tetapi hanya setelah token `GOOGLE_FORM_LIST_TOKEN` tervalidasi.
3. Script menyalin foto upload ke folder Drive private dan menyediakannya melalui branch `action=image` yang dilindungi token terpisah.
4. Backend menarik foto, memvalidasi MIME/signature/ukuran (maksimum 5 MiB), menyimpannya ke `UPLOAD_DIR/guests`, dan hanya menampilkannya melalui `GET /api/v1/guests/:id/image` untuk admin/superadmin.

Untuk menjalankan smoke test, ikuti urutan pada guide Apps Script: publikasikan versi baru deployment, jalankan `curl` dengan `GOOGLE_FORM_LIST_TOKEN` ke URL stabil, pastikan body diawali `[`, lalu tekan **Sinkronkan GForm** dari halaman **Daftar Tamu**. Sinkronisasi kedua harus menghasilkan `insertedCount: 0` dan `duplicateCount` yang bertambah.

## 3. Instalasi dependency

```bash
npm ci
npm --prefix frontend ci
```

Gunakan lockfile yang sudah disetujui dan audit dependency sebelum menjalankan aplikasi. Workbook impor memakai `exceljs@4.4.0`; transitive `uuid` di-override ke `^11.1.1`. Jalankan `npm audit` dan gate lisensi repository sebelum rilis.

## 4. Database development

Gunakan database lokal yang disposable atau terisolasi:

1. Jalankan MongoDB lokal/container.
2. Pastikan `MONGODB_URI` menunjuk database development yang disetujui.
3. Jangan menggunakan credential/URI production.
4. Hapus/migrasi database development melalui prosedur eksplisit, bukan command yang dapat menyasar URI production.

MongoDB production topology dan backup/restore belum diputuskan dalam [UD-04](../implementation-plan.md#8-keputusan-unresolved-yang-eksplisit).

## 5. Administrator bootstrap

Administrator pertama harus dibuat melalui bootstrap terkontrol dengan input eksplisit. Tidak ada default username, password, email, atau credential yang dapat dipakai tanpa action operator.

Provisioning administrator awal dikendalikan CLI dan memerlukan input eksplisit:

```bash
INITIAL_ADMIN_ID=<id> \
INITIAL_ADMIN_USERNAME=<name> \
INITIAL_ADMIN_PASSWORD=<strong-password> \
npm run seed:admin
```

`INITIAL_ADMIN_EMAIL` bersifat opsional. Perintah gagal closed jika field wajib kosong/bernilai invalid, tidak pernah memakai password default, dan tidak mengubah akun yang sudah ada.

Jangan menyimpan password tersebut di shell history, repository, issue, screenshot, atau log.

## 6. Development server

```bash
npm run dev
```

Endpoint development:

- Backend: `http://localhost:5000`
- Frontend/Vite: `http://localhost:5173`

Backend berjalan pada `CLIENT_URL`/`CLIENT_URLS` yang dikonfigurasi. Login, CSRF, cookie, dan perilaku CORS mengikuti [kontrak API](../api/overview.md#4-autentikasi-session-csrf-dan-cors).

## 7. Migrasi ground truth

`.temp/sigap/` harus tetap read-only. Jalankan hanya pada database development/isolated dan selalu mulai dari dry-run.

Command migrasi terkontrol:

```bash
npm run migrate:trafo
npm run migrate:customers
npm run migrate:measurements
npm run migrate:transformer-name-keys
npm run migrate:all
```

Default setiap command tersebut adalah dry run. Apply memerlukan eksplisit `--apply` dan tetap harus mengikuti prosedur persetujuan di bawah.

1. Review diff lengkap dan mismatch report.
2. Pastikan ekuivalensi customer CSV/XLSX pass untuk seluruh 68,742 baris.
3. Pastikan report trafo sesuai dengan 1,238 baris sumber.
4. Pastikan report pengukuran menunjukkan **53 nama trafo / 106 objek periode**, **46 nama / 92 periode eligible**, dan **7 nama / 14 periode unresolved** kecuali alias sudah disetujui.
5. Apply hanya setelah approval terhadap dry-run yang direview.

Aturan rinci berada pada [strategi migrasi](../database/migration.md).

## 8. Test dan build

```bash
npm test
npm run test:coverage
npm run lint
npm run build
```

Working tree sekarang memuat unit/integration/script test, frontend test, E2E/visual test, lint, typecheck, dan production build. Evidence aktual dan blocker eksternal dicatat pada [strategi pengujian](../testing/strategy.md) dan [implementation plan](../implementation-plan.md); hasil passing di lokal bukan production approval.

Test matrix minimum ada pada [implementation plan](../implementation-plan.md#5-matriks-test).

## 9. Docker lokal

Docker/Compose CLI tersedia, tetapi status daemon bergantung pada mesin developer. Untuk menjalankan container:

1. Aktifkan Docker Desktop/daemon lokal.
2. Bangun image dari `backend/Dockerfile` dan `frontend/Dockerfile` melalui `docker compose up --build -d`.
3. Root `docker-compose.yml` adalah stack HTTP lokal dan menjalankan backend dengan `NODE_ENV=development`; production tetap memakai compose/TLS serta seluruh gate di `deploy/docker-compose.prod.yml` dan [production release runbook](../operations/production-release.md).
4. Jangan memakai container development untuk mengakses production MongoDB.
5. Simpan staging/data pada volume development yang jelas, bukan `.temp/sigap/`.

Lihat [arsitektur deployment](../architecture/deployment.md) untuk target topology dan limitation saat ini.

## 10. Dokumentasi troubleshooting

Saat mendokumentasikan sebuah defect, sertakan:

- Request/job ID.
- Reproduction menggunakan data sintetis atau fixture yang disetujui.
- Envelope/error code API yang teramati dibandingkan dengan yang diharapkan.
- Log relevan yang sudah redacted.

Jangan menyertakan raw session/CSRF token, password, MongoDB URI, Google endpoint/credential, atau PII pelanggan yang tidak diperlukan.