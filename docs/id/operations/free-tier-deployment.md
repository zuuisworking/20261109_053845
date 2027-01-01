# Deployment Gratis - Cloudflare Pages, Render Free, MongoDB Atlas, Google Drive

> Terjemahan bahasa Indonesia dari [Free-tier deployment - SIGAP ULP Labuhan](../../operations/free-tier-deployment.md).

Panduan ini menjelaskan topologi biaya nol untuk demo/operasional internal
SIGAP ULP Labuhan. Ini bukan pengganti gate rilis produksi di
[production-release.md](production-release.md); Render Free dapat tidur setelah
15 menit tanpa trafik dan MongoDB Atlas M0 dibatasi 512 MB.

```mermaid
flowchart LR
    Browser["Browser"] -->|"HTTPS"| Pages["Cloudflare Pages\nstatic SPA + Pages Function /api/*"]
    Pages -->|"HTTPS + X-Forwarded-*"| Render["Render Free\nbackend Docker"]
    Render -->|"MongoDB protocol"| Atlas[("MongoDB Atlas M0\nSingapore, 512 MB")]
    Render -->|"Drive API v3"| Drive[("Google Drive\nfolder privat")]
    Render -.->|"HTTPS, token server-only"| GAS["Google Apps Script\nopsional: sinkronisasi tamu"]
```

## 1. Komponen dan berkas repositori

| Komponen | Layanan gratis | Konfigurasi repositori |
|---|---|---|
| Frontend | Cloudflare Pages | `frontend/` dibangun ke `frontend/dist` |
| Keamanan frontend | `frontend/assets/_headers` | CSP, `nosniff`, Referrer-Policy, Permissions-Policy |
| Proxy API same-origin | Cloudflare Pages Function | `functions/api/[[route]].js`, env `BACKEND_ORIGIN` |
| Backend | Render Free Web Service (Docker) | `render.yaml`, `backend/Dockerfile` |
| Database | MongoDB Atlas M0 (Singapore) | `MONGODB_URI` |
| Gambar | Google Drive API v3 | `IMAGE_STORAGE=drive`, `GOOGLE_DRIVE_*` |
| Keep-alive | cron-job.org / UptimeRobot | HTTP GET ke `https://<render>/api/health` tiap 10 menit |

Proxy Pages membuat browser hanya melihat satu origin (`https://<pages>.pages.dev`):
cookie sesi `SameSite=Lax`, CSRF `Origin`, dan CSP `connect-src 'self'` tetap
bekerja tanpa CORS lintas domain.

## 2. MongoDB Atlas M0

1. Buat akun gratis di MongoDB Atlas, lalu buat project dan cluster **M0**.
2. Pilih provider/region **AWS Singapore (ap-southeast-1)** bila tersedia.
3. Buat database user khusus aplikasi dengan password acak yang kuat.
4. Di **Network Access**, izinkan `0.0.0.0/0`. Render Free tidak menyediakan
   static egress IP; lindungi dengan kredensial kuat dan jangan membagikan URI.
5. Salin connection string `mongodb+srv://...` dan pastikan nama database di
   path URI adalah `sigap_ulp_labuhan` (atau nama lain yang disengaja).
6. URL-encode karakter khusus pada password sebelum dimasukkan ke URI.

Simpan URI hanya di environment Render dan, bila perlu migrasi, di berkas lokal
yang di-ignore (mis. `.env.deploy`) atau environment shell sementara. Jangan
pernah commit atau mencetak nilainya.

## 3. Google Drive (OAuth akun manusia)

Service account tidak memiliki kuota Drive dan tidak dapat memiliki file di My
Drive pribadi. Untuk Gmail pribadi gunakan mode **OAuth**; file diunggah atas
nama akun Anda dan memakai kuota Drive akun tersebut. Mode service account
hanya cocok untuk Shared Drive Google Workspace.

1. Di Google Cloud Console, buat project gratis lalu aktifkan **Google Drive API**.
2. Buat folder Drive privat bernama mis. `SIGAP Uploads`. Salin **folder ID**
   dari URL folder (`https://drive.google.com/drive/folders/<FOLDER_ID>`), bukan
   URL lengkapnya.
3. Konfigurasikan **Google Auth Platform / OAuth consent screen**:
   - User type: External.
   - Tambahkan scope `https://www.googleapis.com/auth/drive`.
   - Tambahkan akun Google Anda sebagai test user.
   - Publish aplikasi ke status **In production** agar refresh token tidak
     kedaluwarsa 7 hari. Verifikasi publik tidak diperlukan untuk pemakaian
     pribadi; abaikan peringatan "unverified app" saat memberi izin.
4. Buat **OAuth client ID** tipe **Web application**. Tambahkan Authorized
   redirect URI `https://developers.google.com/oauthplayground`. Simpan client
   ID dan client secret.
5. Buka [OAuth 2.0 Playground](https://developers.google.com/oauthplayground),
   buka ikon gear, centang **Use your own OAuth credentials**, isi client ID dan
   client secret.
6. Di Step 1, masukkan scope `https://www.googleapis.com/auth/drive`, klik
   **Authorize APIs**, pilih akun Google pemilik folder, lalu setujui akses.
7. Di Step 2, klik **Exchange authorization code for tokens** dan salin
   **Refresh token**. Refresh token ini adalah secret.
8. Isi environment backend:
   - `IMAGE_STORAGE=drive`
   - `GOOGLE_DRIVE_AUTH=oauth`
   - `GOOGLE_DRIVE_FOLDER_ID=<FOLDER_ID>`
   - `GOOGLE_OAUTH_CLIENT_ID=<CLIENT_ID>`
   - `GOOGLE_OAUTH_CLIENT_SECRET=<CLIENT_SECRET>`
   - `GOOGLE_OAUTH_REFRESH_TOKEN=<REFRESH_TOKEN>`

Jika memakai Shared Drive Google Workspace: set `GOOGLE_DRIVE_AUTH=service_account`,
tambahkan service account sebagai anggota Shared Drive, isi
`GOOGLE_SERVICE_ACCOUNT_KEY_B64` dengan JSON key yang di-base64 satu baris, dan
gunakan folder ID di dalam Shared Drive tersebut.

## 4. Cloudflare Pages

1. Di dashboard Cloudflare, buka **Workers & Pages > Create > Pages >
   Connect to Git**, pilih repository `zuuisworking/20261109_053845`.
2. Isi build:
   - Framework preset: Vite (atau None).
   - Build command: `npm --prefix frontend ci && npm --prefix frontend run build`
   - Build output directory: `frontend/dist`
   - Root directory: `/`
   - Environment variable build: `NODE_VERSION=22.13.0`
3. Deploy. Catat URL produksi, misalnya `https://sigap-ulp-labuhan.pages.dev`.
4. Setelah backend Render aktif (bagian 5), buka **Settings > Variables and
   Secrets > Production** dan tambahkan `BACKEND_ORIGIN` berisi origin Render
   tanpa trailing path, mis. `https://sigap-ulp-labuhan.onrender.com`.
5. Picu deploy ulang (Retry deployment atau push commit) agar environment
   variable Pages Function terbaca. Tanpa `BACKEND_ORIGIN`, `/api/*` menjawab
   `503 PROXY_NOT_CONFIGURED`.

Folder `functions/` di root repository otomatis dipublikasikan sebagai Pages
Function, dan `frontend/assets/_headers` tersalin ke `frontend/dist/_headers`
oleh Vite (`publicDir: 'assets'`).

## 5. Render Free

1. Buat akun Render, hubungkan GitHub, lalu pilih **New > Blueprint** dan
   pilih repository ini (branch `main`). Render membaca `render.yaml`.
2. Saat diminta, isi environment variable:
   - `MONGODB_URI` = connection string Atlas.
   - `CLIENT_URL` = URL produksi Cloudflare Pages (harus HTTPS, persis origin
     tanpa slash di akhir).
   - `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_OAUTH_CLIENT_ID`,
     `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN`.
   - Opsional: `GOOGLE_FORM_APPS_SCRIPT_URL`, `GOOGLE_FORM_LIST_TOKEN`,
     `GOOGLE_FORM_IMAGE_RELAY_TOKEN` bila sinkronisasi tamu diaktifkan. Jika URL
     Apps Script kosong, token daftar tamu juga boleh kosong.
3. `SESSION_SECRET` dibuat otomatis oleh Blueprint. Pastikan service memakai
   plan Free, region Singapore, Dockerfile `./backend/Dockerfile`, context `.`,
   health check `/api/ready`.
4. Setelah deploy sukses, catat URL `https://<service>.onrender.com`, lalu
   lengkapi `BACKEND_ORIGIN` di Cloudflare Pages (bagian 4).
5. Verifikasi dari browser atau curl:
   - `GET https://<render>/api/health` -> `200`.
   - `GET https://<render>/api/ready` -> `200` dengan `database: connected`.
   - `GET https://<pages>/api/health` -> `200` lewat proxy Pages.

## 6. Keep-alive Render Free

Render Free tidur setelah 15 menit tanpa trafik. Buat monitor HTTP GET ke
`https://<render>/api/health` setiap 10 menit di cron-job.org atau UptimeRobot
gratis. Endpoint ini tidak menyentuh MongoDB dan tidak memerlukan autentikasi.
Jangan menaruh token atau secret di URL monitor.

## 7. Administrator dan data

Untuk database baru, buat administrator awal dari mesin lokal dengan environment
sementara (jangan mencetak password):

```bash
MONGODB_URI="<ATLAS_URI>" \
INITIAL_ADMIN_ID="<id>" \
INITIAL_ADMIN_USERNAME="<nama>" \
INITIAL_ADMIN_PASSWORD="<password-kuat>" \
npm run seed:admin
```

Untuk menyalin data lokal `mongodb://127.0.0.1:27017/sigap_ulp_labuhan` ke Atlas,
gunakan `mongodump` lalu `mongorestore` dengan URI Atlas dari environment
sementara. File gambar lokal di `storage/uploads/` tidak ikut tersalin otomatis
ke Google Drive; unggah ulang gambar atau salin filenya ke subfolder Drive
`avatars/`, `transformers/`, dan `guests/` dengan nama file yang sama.

## 8. Pemeriksaan akhir

- Login di `https://<pages>.pages.dev` berhasil dan cookie `Secure` tersimpan.
- Muat dashboard, daftar trafo, pelanggan, tamu, dan peta.
- Unggah foto trafo, avatar, dan foto tamu; file muncul di folder Drive privat
  dan tetap tampil setelah backend restart.
- Sinkronisasi Google Form (jika diaktifkan) berjalan dan foto tamu tersimpan.
- `GET /api/ready` melalui domain Pages mengembalikan `database: connected`.
- Log Render tidak pernah memuat token, URI database, atau isi kredensial.
