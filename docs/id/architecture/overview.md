# Arsitektur Sistem yang Terimplementasi — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented System Architecture — SIGAP ULP Labuhan](../../architecture/overview.md).

**Status arsitektur:** Implementasi repository seperti direkonsiliasi pada 16 Desember 2026, termasuk halaman terpisah pelanggan/tamu serta penyimpanan persisten avatar, foto trafo, dan foto tamu. Dokumen ini menggambarkan backend, frontend, persistensi, dan batas integrasi yang terimplementasi di working tree ini. Dokumen ini tidak mengklaim persetujuan produksi, migrasi produksi, deployment yang berhasil, maupun pengoperasian layanan eksternal yang berhasil.
**Status rilis:** **NO-GO** sampai migrasi identitas trafo dan alias yang belum terselesaikan disetujui, deployment Google Apps Script yang dilindungi mendapat persetujuan produksi dan diverifikasi ulang (satu deployment yang dipublikasikan dan satu smoke test sintetis foto nyata telah lolos), rencana backup/restore/retensi `uploads_data` yang terpisah disetujui, dan gate deployment/eksternal yang tersisa dalam [rencana implementasi](../implementation-plan.md) ditutup.
**Kontrak:** [Kontrak API](../api/overview.md), [skema terimplementasi](../database/schema.md), [panduan migrasi](../database/migration.md), [audit Phase 0](../audit/phase-0-audit.md).

## 1. Aturan kejujuran arsitektur

Audit Phase 0 tetap menjadi catatan historis terhadap cacat-caca pre-implementasi. Dokumen ini menggambarkan perilaku repository yang dihasilkan, bukan state produksi yang diasumsikan.

| Label | Arti |
|---|---|
| **Terimplementasi** | Ada di kode backend/frontend/skema saat ini dan dicakup oleh perintah test/gate repository |
| **Bukti terverifikasi** | Diamati pada basis data test terisolasi, dry run, eksekusi browser, atau gate statis dalam catatan bukti bertanggal; hasil 27 November tetap secara eksplisit bersifat historis |
| **Gate eksternal** | Memerlukan lingkungan, persetujuan, kredensial, alias, atau operasi yang tidak dapat dibuktikan sendiri oleh repository |
| **Tidak diklaim** | Persetujuan produksi, sinkronisasi eksternal yang berhasil, migrasi produksi, publikasi image produksi, atau deployment produksi yang berhasil |

## 2. Konteks sistem dan batas kepercayaan

```mermaid
flowchart TB
    subgraph User["Zona kepercayaan operator"]
        Admin["Operator PLN / administrator"]
        Browser["Browser terkelola\nReact SPA"]
    end

    subgraph Edge["Edge publik"]
        DNS["DNS dan terminasi TLS"]
        Proxy["Reverse proxy\nBatas permintaan dan header keamanan"]
    end

    subgraph Private["Host aplikasi / jaringan Docker privat"]
        API["Node.js / Express REST API\n/api/v1"]
        Static["Host frontend statis\nAset SPA hasil build"]
        Mongo[("MongoDB\nKoleksi kanonik dan metadata gambar")]
        Stage[("GridFS import_staging\nArtefak job 24 jam")]
        Uploads[("uploads_data\nBerkas privat avatar/trafo/tamu")]
    end

    subgraph External["Layanan eksternal"]
        OSM["Layanan tile OpenStreetMap"]
        Form["Google Form\nPengiriman data tamu dan unggah foto"]
        GAS["Aplikasi web Google Apps Script\nDaftar/relay dengan proteksi token"]
        Drive[("Google Drive uploads\nFoto asli tamu")]
    end

    Admin -->|"HTTPS"| DNS
    DNS --> Proxy
    Proxy --> Static
    Proxy -->|"/api/v1"| API
    API -->|"Mongoose / jaringan internal"| Mongo
    API -->|"Sumber impor bertahap dan diff"| Stage
    API -->|"Byte gambar privat yang tervalidasi"| Uploads
    Browser -->|"Permintaan tile HTTPS"| OSM
    Form -->|"Catatan tamu dan foto yang diunggah"| GAS
    GAS -->|"Daftar lazy: hanya file id\nRelay: baca byte asli"| Drive
    API -->|"Daftar/relay HTTPS terbatas khusus server"| GAS
    API -->|"Respons gambar privat terautentikasi"| Browser
```

Aturan batas kepercayaan:

1. Browser tidak dipercaya. Browser tidak menerima kredensial MongoDB, hash session-token, hash CSRF, endpoint Google, token daftar/relay Google, file id upstream, maupun path filesystem gambar.
2. Session token adalah nilai cookie yang opaque. Browser hanya boleh membaca cookie CSRF independen yang diperlukan untuk permintaan yang tidak aman.
3. Koleksi MongoDB kanonik adalah otoritas runtime untuk data aplikasi yang dipersistenkan dan metadata gambar yang terbatas. Biner gambar hanya berada di volume unggah persisten dan disajikan melalui endpoint terautentikasi.
4. `.temp/sigap/` adalah sumber bukti read-only di luar jalur data runtime. Perkakas migrasi membacanya; aplikasi dan test tidak pernah menulis ke sana.
5. Layanan eksternal Google adalah input yang tidak dipercaya. Setiap catatan dan gambar yang direlay divalidasi sebelum dimasukkan/disimpan, redirect dibatasi secara ketat, dan tidak ada catatan fallback yang disintesis.
6. Repository tidak berisi fallback berbagi foto tamu secara publik dan tidak pernah menyalin foto tamu ke folder Drive. State berbagi Drive dari unggahan asli dan deployment Apps Script yang dilindungi tetap menjadi gate eksternal milik operator.
7. Topologi reverse proxy/kontainer dirancang sehingga MongoDB tidak dipublikasikan ke host atau jaringan publik. Build image lokal sekali pakai dan health check runtime Compose telah lolos pada checkpoint historis 27 November; pohon ekspansi 16 Desember tidak dijalankan ulang dengan Docker atau Trivy, dan bukti publikasi/deployment image produksi tetap terbuka.

## 3. Arsitektur kontainer dan modul yang terimplementasi

```mermaid
flowchart LR
    subgraph Presentation["Presentasi"]
        SPA["React 19 SPA\nVite 8 + TypeScript 7 + Tailwind CSS 4"]
        Map["Peta Leaflet 1.9\nTile OpenStreetMap"]
    end

    subgraph Application["Aplikasi Node.js / Express 5"]
        HTTP["Batas HTTP\nrequest ID, CORS, limit, error"]
        Auth["Guard auth/session\nsession opaque + CSRF + Origin"]
        Domain["Modul domain\nauth, transformers, measurements,\ncustomers, guests, imports, exports"]
        Analysis["Kalkulator listrik bersama\nanalisis null-aware"]
    end

    subgraph Persistence["Persistensi"]
        Models["Model Mongoose\nskema dan validator ketat"]
        Mongo[("MongoDB\nkoleksi kanonik, index, metadata gambar")]
        Files["Bucket GridFS\nimport_staging"]
        Images[("uploads_data\nbyte gambar privat")]
    end

    SPA --> HTTP
    Map --> SPA
    HTTP --> Auth
    Auth --> Domain
    Domain --> Analysis
    Domain --> Models
    Models --> Mongo
    Domain --> Files
    Domain --> Images
```

Repository menggunakan batas route → controller → service → model Mongoose. Lapisan repository terpisah tidak diperlukan dan tidak disajikan sebagai terimplementasi. Utilitas bersama untuk validasi, error, name-key, GeoJSON, dan kalkulasi listrik tetap bebas framework.

## 4. Aliran data runtime yang terimplementasi

```mermaid
flowchart TD
    Operator["Operator"] -->|"Login"| Auth["Service auth"]
    Auth -->|"Persist sesi opaque yang di-hash HMAC"| Sessions[("sessions")]
    Auth -->|"Cookie session HttpOnly\nCookie CSRF yang dapat dibaca"| Operator

    Operator -->|"Baca dashboard"| Dashboard["Service dashboard"]
    Dashboard --> Transformers[("transformers")]
    Dashboard --> Measurements[("measurements")]
    Dashboard --> Customers[("customers")]
    Dashboard --> Guests[("guest_visits")]

    Operator -->|"Unggah berkas sumber"| Preview["Service preview impor"]
    Preview -->|"Validasi setiap baris"| Canonical[("Koleksi kanonik")]
    Preview -->|"Persist job dan issue"| Jobs[("import_jobs / import_job_issues")]
    Preview -->|"Simpan sumber dan diff"| Stage[("GridFS import_staging")]
    Operator -->|"Commit job yang disetujui"| Commit["Service commit impor"]
    Commit --> Jobs
    Commit --> Canonical

    Operator -->|"Unggah avatar atau foto trafo"| ImageWrite["Service gambar tervalidasi"]
    ImageWrite -->|"Byte privat dan nama file acak"| UploadFiles[("uploads_data")]
    ImageWrite -->|"Hanya metadata"| Canonical

    GAS["Google Apps Script"] -->|"Daftar dengan proteksi token"| Sync["Service sinkronisasi tamu"]
    Sync -->|"Validasi dan deduplikasi"| Guests
    GAS -->|"Relay foto dengan proteksi token"| Relay["Relay gambar terbatas"]
    Relay -->|"Validasi MIME, signature, dan ukuran"| UploadFiles
    Relay -->|"Hanya metadata"| Guests
    Sync -->|"Jumlah penyisipan/duplikat/penolakan dan gambar"| Operator
```

## 5. Tanggung jawab komponen dan state saat ini

| Komponen | Tanggung jawab terimplementasi | Bukti/state saat ini |
|---|---|---|
| Frontend | SPA React/Vite/TypeScript; tampilan berbasis API; klien yang menyadari CSRF; paginasi sisi server; Leaflet; modal impor/ekspor/profil | Typecheck, build, unit/component test, dan bukti Playwright desktop/mobile dijalankan ulang dalam catatan verifikasi saat ini |
| Backend API | API Express berversi dengan envelope stabil, request ID, validasi AJV, error terpusat, pemeriksaan peran, dan modul domain | Gate kontrak API statis dan suite unit/integration backend ada di repository |
| Autentikasi | Session server-side opaque yang dapat dicabut, CSRF terikat sesi yang independen, pemeriksaan exact-origin, allowlist CORS ber-kredensial, bootstrap admin terkontrol | Perubahan kata sandi/logout/deaktivasi mencabut sesi yang terdampak; token mentah tidak pernah dikembalikan dalam JSON |
| Domain trafo | `name`/`nameKey` kanonik, tulis full-replacement, provenance nullable, GeoJSON, query daftar/detail/peta/anomali sadar-periode | Startup produksi memverifikasi identitas kanonik dan index unik sebelum menerima traffic |
| Domain pengukuran | Satu dokumen WBP/LWBP terkini per trafo/periode; penggantian manual via `PUT` | `POST` sengaja `405`; tanggal/waktu/cabang yang dihilangkan tidak difabrikasi |
| Domain pelanggan | Identitas string 12 digit, daya raw/terskala, pencarian, paginasi, tulis full-replacement | Rekonsiliasi ground-truth CSV/XLSX selesai dalam dry run migrasi terisolasi |
| Integrasi tamu | Pengambilan daftar khusus backend, validasi ketat per catatan, idempotensi fingerprint berversi, relay foto lazy terpisah dengan proteksi token, isolasi/coba ulang kegagalan per gambar, tanpa baris fallback | Deployment Apps Script yang dilindungi telah dipublikasikan dan satu smoke test daftar/foto sintetis nyata telah lolos; persetujuan produksi, penyediaan/rotasi Script Property, dan pemeriksaan state berbagi Drive unggahan asli tetap belum terselesaikan |
| Pemisahan pelanggan/tamu | Halaman operator terpisah dan paginasi/pencarian sisi server; CRUD/impor/ekspor pelanggan; sinkronisasi/ekspor tamu tetap read-only untuk catatan tamu | Dicakup oleh bukti integrasi backend/frontend dan layout desktop/mobile terautentikasi |
| Penyimpanan gambar | Penyimpanan persisten bersama untuk avatar, foto trafo, dan foto tamu; validasi MIME/signature/ukuran; nama file acak; siklus hidup ganti/hapus; hanya metadata MongoDB | Test repository mencakup siklus hidup dan kegagalan write lokal yang ternormalisasi; backup/restore/retensi volume unggah nyata tetap terbuka |
| Impor/ekspor | Preview/job/issue yang dipersistenkan, ikatan owner/token/hash, lease, deteksi konflik, commit terbatas, ekspor lengkap dan terbatas | Batas maksimum 100.000 baris dan 64 MiB untuk ekspor, ekspor konkuren dibatasi; CSV menggunakan titik koma, UTF-8 BOM, dan output yang aman untuk spreadsheet |
| Basis data | Model Mongoose, kunci bisnis unik, metadata session/impor TTL, staging GridFS, metadata gambar terbatas | Detail field/index yang terimplementasi bersifat normatif dalam [skema](../database/schema.md) |
| Deployment | Artefak Docker/Compose/Nginx, `uploads_data` persisten, dan skrip kontrol rilis ada di working tree | Build image sekali pakai historis/runtime health lolos; pohon ekspansi tidak dijalankan ulang dengan Docker/Trivy, dan scan/publikasi/deployment image produksi tetap terbuka |

## 6. Kontrak lintas komponen

### 6.1 Otoritas data

- CSV trafo adalah kanonik untuk 1.238 catatan master trafo.
- CSV pelanggan adalah kanonik untuk 68.742 catatan pelanggan. XLSX yang setara adalah sumber rekonsiliasi, bukan populasi kedua.
- Sumber HTML berisi 53 nama trafo dan 106 objek periode. Sumber ini menyediakan 46 nama/92 catatan periode yang terekonsiliasi dan menyisakan 7 nama/14 catatan periode yang belum terselesaikan.
- Nilai yang hilang adalah `null`. Nilai sumber dan nilai operator tidak diganti dengan default.

### 6.2 Identitas trafo

```mermaid
flowchart LR
    A["Nama tampilan"] -->|"trim + Unicode NFC"| B["name"]
    B -->|"NFC + trim + Unicode full case folding"| C["nameKey"]
    C --> D["Unik transformer_name_key_unique"]
    D --> E["Pencocokan migrasi/impor kanonik"]
```

- `name` adalah ejaan yang terlihat oleh operator.
- `nameKey` adalah identitas kanonik dan kunci upsert.
- Perintah backfill yang tepat adalah `npm run migrate:transformer-name-keys`; default-nya dry-run dan mendukung `--apply` serta `--report`.
- Kunci yang hilang/tidak cocok gagal secara fail-closed dengan `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`.
- Kunci kanonik yang duplikat gagal secara fail-closed dengan `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`; tidak ada catatan yang digabung atau dihapus.

### 6.3 HTTP dan keamanan

- Respons sukses menggunakan `{ "data": ... }`; paginasi daftar menggunakan `meta` di top-level; daftar trafo/anomali juga menggunakan `counts` di top-level.
- Error menggunakan `{ "error": { "code", "message", "details"? } }` dan tidak mengekspos exception internal.
- Setiap respons memiliki `X-Request-ID`. ID inbound yang valid digunakan kembali; jika tidak, UUID dibuat.
- Metode yang tidak aman memerlukan sesi yang valid, `Origin` yang tepat dan diizinkan, cookie CSRF yang dapat dibaca, `X-CSRF-Token` yang sama, dan hash CSRF sisi server yang cocok.
- Session token disimpan sebagai hash HMAC-SHA-256 dengan kunci `SESSION_SECRET`; token CSRF disimpan sebagai hash SHA-256.

### 6.4 Analisis listrik dan GIS

```mermaid
flowchart TD
    A["Periode terpilih"] --> B{"Arus R/S/T ada,\nnon-negatif, rata-rata positif,\ncapacityKva positif?"}
    B -->|Tidak| U["not_applicable / metrik null"]
    B -->|Ya| C["Rata-rata arus"]
    C --> D["Persen unbalance"]
    D --> E["Arus nominal dan pembebanan"]
    E --> F{"Ambang ketat"}
    F --> G["normal / warning / critical / overload"]
    G --> H["GeoJSON Point [longitude latitude]"]
```

- Pincang secara ketat `>10%`; overload secara ketat `>80%`.
- Rekomendasi critical adalah unbalance `>15%` atau arus netral `>40 A`; visual critical adalah unbalance `>20%`.
- Status peta/visual/rekomendasi yang tidak tersedia adalah `unknown`.
- Peta mengonsumsi GeoJSON `FeatureCollection` dari backend; frontend tidak membalik koordinat atau memfabrikasi marker.

### 6.5 Impor dan ekspor

- Preview mengurai dan membandingkan setiap baris sumber yang dipilih, mempersist job/issue di MongoDB, dan menyimpan artefak sumber/diff di GridFS.
- Commit tetap terikat pada owner asli dan token preview yang opaque, memeriksa kedaluwarsa/state/hash sumber, menggunakan lease 15 menit yang dapat diperpanjang dan batch 1.000 baris, mendeteksi target yang berubah, dan tidak pernah menghapus.
- Catatan yang di-commit membawa `source: "operator_import"`, berkas/baris sumber, dan `sourceMetadata.importJobId`.
- Ekspor adalah respons berkas. Populasi maksimum adalah 100.000 baris dan berkas yang dihasilkan dibatasi 64 MiB; kumpulan yang lebih besar gagal secara eksplisit alih-alih mengembalikan berkas parsial. Ekspor dibuat ke berkas sementara yang terbatas dan di-stream ke klien, dan paling banyak dua ekspor dapat dibuat secara konkuren.

## 7. Atribut kualitas arsitektur

| Atribut | Mekanisme terimplementasi | Bukti yang masih diperlukan untuk produksi |
|---|---|---|
| Keamanan | Sesi opaque yang dapat dicabut, CSRF terikat sesi, pemeriksaan exact-origin/CORS, rate limit, limit unggah/body, redaksi error yang aman | Konfigurasi produksi yang disetujui, hasil scan, dan tinjauan operasional |
| Integritas data | Kunci kanonik, index unik, tulis full-replacement, hash sumber, provenance, job impor terikat owner | Rehearsal migrasi yang disetujui dan resolusi alias |
| Performa | Paginasi sisi basis data dan pencarian terbatas; tidak ada pemuatan populasi pelanggan/trafo penuh di sisi browser | Bukti latensi/query-plan yang representatif dan menyerupai produksi |
| Keandalan | Panggilan upstream terbatas, lease impor, upsert idempoten, coba ulang terisolasi per gambar, metadata TTL, health/readiness | Backup/restore MongoDB dan volume unggah plus rehearsal topologi produksi |
| Kegunaan | Identitas visual PLN, alur dashboard/tabel/peta yang responsif, kontrol periode, kontrol yang dapat diakses | Tinjauan akhir bukti visual/e2e terhadap state yang didukung |
| Maintainability | Kontrak API/skema/migrasi yang eksplisit dan gate kontrak statis/ground-truth | Menjaga API, skema, migrasi, ADR, dan tipe frontend tetap sinkron |
| Privasi | Pemeriksaan peran, kebijakan respons/log yang menyadari PII, endpoint/token Google khusus server, penyimpanan gambar lokal privat, kontrol ekspor eksplisit | Kebijakan retensi/ekspor/audit PII yang disetujui dan bukti kepemilikan/retensi Drive/volume unggah yang hidup |

## 8. Blocker rilis dan batas bukti

Repository tidak siap rilis selama salah satu hal berikut belum terselesaikan:

1. Migrasi `nameKey` trafo produksi belum disetujui dan di-rehearsal terhadap volume target.
2. Tujuh nama HTML/14 objek periode yang belum terselesaikan masih memerlukan alias yang disetujui atau keputusan eksklusi yang eksplisit.
3. Apps Script kanonik memiliki cabang token daftar/relay terpisah di repository, dan deployment yang dilindungi telah dipublikasikan serta smoke-tested sekali, tetapi persetujuan produksi, penyediaan/rotasi Script Property, penegakan token hidup di host produksi, dan pemeriksaan state berbagi Drive unggahan asli memerlukan tindakan operator.
4. Volume `uploads_data` yang berisi byte avatar, foto trafo, dan foto tamu privat memerlukan backup terenkripsi yang disetujui terpisah, rehearsal restore terisolasi, salinan off-host, dan keputusan retensi berkas hidup/backup. Perkakas backup khusus MongoDB tidak menutup gate ini.
5. Domain produksi, DNS, firewall/TLS, topologi MongoDB, target backup/restore, kebijakan PII, dan matriks versi yang didukung tetap merupakan keputusan operasional.
6. Build image Docker lokal sekali pakai dan health check runtime lolos pada checkpoint historis 27 November, tetapi pohon ekspansi 16 Desember tidak dijalankan ulang dengan Docker atau Trivy. Digest/scan image produksi yang disetujui dan catatan deployment/rehearsal yang menyerupai produksi masih diperlukan.

Dokumentasi dan bukti test saat ini tidak mengubah satu pun blocker ini menjadi operasi produksi yang selesai.

## 9. Dokumen arsitektur

- [Arsitektur backend](backend.md)
- [Arsitektur frontend](frontend.md)
- [Arsitektur basis data](database.md)
- [Integrasi eksternal](integrations.md)
- [Arsitektur deployment dan CI](deployment.md)
- [Strategi migrasi data](../database/migration.md)
- [Architecture decision record](../decisions/README.md)