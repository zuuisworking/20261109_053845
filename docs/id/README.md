# Dokumentasi SIGAP ULP Labuhan

Sistem Informasi Geografis & Analisis Pembebanan Trafo — PT PLN (Persero) ULP Labuhan.

Indeks ini mendeskripsikan kontrak repositori yang telah diimplementasikan,
sebagaimana direkonsiliasi pada 16 Desember 2026 dan diperbarui untuk relay
foto Google Form yang lazy pada 29 Desember 2026. Dokumen memisahkan
implementasi repositori dan bukti terisolasi dari gate produksi yang belum
terselesaikan.

> **Status rilis: NO-GO.** Rehearsal/persetujuan migrasi target produksi dan
> tujuh alias nama HTML yang belum terselesaikan tetap menjadi blocker wajib.
> Sinkronisasi Google eksternal, topologi/konfigurasi produksi, rehearsal
> backup/restore MongoDB yang disetujui produksi, rencana terpisah
> backup/restore/retensi volume gambar `uploads_data` yang disetujui, serta
> gate scan/publikasi/deployment gambar produksi juga masih terbuka.

Seluruh dokumen teknis di folder ini adalah **terjemahan bahasa Indonesia**
dari dokumentasi Inggris di `docs/` induk, dengan struktur folder yang sama.
Versi Inggris tetap menjadi acuan ketika ada perbedaan; tautan di tiap dokumen
menunjukkan versi Inggris aslinya.

## 1. Navigasi utama

| Area | Dokumen | Kontrak |
|---|---|---|
| Baseline historis | [Audit Phase 0](audit/phase-0-audit.md) | Inventaris/profil sumber, temuan pra-implementasi, dan blocker awal |
| Implementasi/rilis | [Rencana implementasi dan rilis](implementation-plan.md) | Status fase, migrasi, matriks tes/bukti, deployment/rollback, keputusan yang belum terselesaikan, gate NO-GO |
| API | [Kontrak REST API](api/overview.md) | Envelope, request ID, auth/CSRF, seluruh endpoint, impor/ekspor, kode error |
| Basis data | [Skema yang diimplementasikan](database/schema.md) | Field Mongoose, nullability, indeks, identitas, TTL, provenance |
| Migrasi | [Strategi migrasi](database/migration.md) | Dry run sadar-encoding, jumlah sumber pasti, aturan identitas/alias, rollback |
| Operator | [Panduan Operator](panduan-operator.md) | Panduan praktis lengkap penggunaan seluruh fitur aplikasi |

## 2. Kebutuhan

| Dokumen | Isi |
|---|---|
| [Ikhtisar kebutuhan](requirements/overview.md) | Masalah bisnis, pengguna, otoritas sumber, batas rilis |
| [Kebutuhan fungsional](requirements/functional-requirements.md) | FR-01 sampai FR-08 yang diimplementasikan: auth, dashboard, trafo/pengukuran, pelanggan/tamu, impor/ekspor, migrasi, auditabilitas |
| [Kebutuhan non-fungsional](requirements/non-functional-requirements.md) | Target kinerja, kontrol keamanan/integritas, privasi, usability, maintainability |
| [Kamus data kanonik](requirements/data-dictionary.md) | Pemetaan sumber-ke-penyimpanan/API, field identitas/provenance pasti, aturan null |

## 3. Arsitektur

| Dokumen | Isi |
|---|---|
| [Ikhtisar arsitektur](architecture/overview.md) | Trust boundary, konteks sistem, alur komponen/data, atribut kualitas, blocker |
| [Arsitektur backend](architecture/backend.md) | Layering CommonJS, siklus hidup permintaan, sesi opaque/CSRF, validasi, identity gate, impor |
| [Arsitektur frontend](architecture/frontend.md) | Komponen berbasis API, alur klien CSRF, perilaku periode/anomali, GeoJSON, form |
| [Arsitektur basis data](architecture/database.md) | Koleksi MongoDB, pola konsistensi/baca-tulis, sesi/TTL, identitas, batas migrasi |
| [Integrasi eksternal](architecture/integrations.md) | Sinkronisasi Google server-only, validasi ketat, fingerprinting, OSM |
| [Deployment dan CI](architecture/deployment.md) | Artefak Docker/VPS/CI dan gate operasional; build/runtime image lokal disposable lulus |

## 4. Pengembangan dan pengujian

| Dokumen | Isi |
|---|---|
| [Setup pengembangan](development/setup.md) | Setup lokal dan referensi konfigurasi |
| [Strategi pengujian](testing/strategy.md) | Layer tes, jumlah pasti saat ini, bukti migrasi, kegagalan/skip, batas bukti rilis |

## 5. Architecture Decision Record

| ADR | Keputusan |
|---|---|
| [ADR-0001](decisions/ADR-0001-react-vite-frontend.md) | Frontend React/Vite/TypeScript/Tailwind |
| [ADR-0002](decisions/ADR-0002-modular-backend-express-mongoose.md) | Backend modular Express/Mongoose |
| [ADR-0003](decisions/ADR-0003-mongodb-data-modeling.md) | Otoritas data, kanonikasi, pemodelan MongoDB |
| [ADR-0004](decisions/ADR-0004-leaflet-openstreetmap-migration.md) | Leaflet/OpenStreetMap dengan GeoJSON kanonik |
| [ADR-0005](decisions/ADR-0005-secure-cookie-session-auth.md) | Sesi opaque yang dapat dicabut dan CSRF terikat sesi |
| [ADR-0006](decisions/ADR-0006-import-preview-and-upsert.md) | Pratinjau impor persisten dan upsert tervalidasi |
| [ADR-0007](decisions/ADR-0007-google-form-sync-integration.md) | Sinkronisasi tamu Google server-only dengan idempotensi fingerprint |
| [ADR-0008](decisions/ADR-0008-docker-compose-vps-deployment.md) | Deployment VPS Docker-host dan gate CI/CD |

Lihat [indeks ADR](decisions/README.md) untuk makna lifecycle.

## 6. Konteks sistem

```mermaid
flowchart TB
    Admin["Petugas / Administrator PLN"] -->|"Sesi browser HTTPS"| SPA["React + Vite + TypeScript SPA\nTailwind CSS + Leaflet"]
    SPA -->|"REST /api/v1\nJSON envelope + CSRF"| API["Node.js + Express API\nSesi opaque dan domain services"]
    API -->|"Mongoose / jaringan internal"| Mongo[("MongoDB\nKoleksi kanonik")]
    SPA -->|"Permintaan tile HTTPS"| OSM["Tile OpenStreetMap"]
    API -->|"Fetch HTTPS terbatas server-only"| GAS["Google Apps Script\nSumber buku tamu"]
    SPA -->|"Leaflet GeoJSON"| API
```

## 7. Ground truth dan status saat ini

- `.temp/sigap/` adalah ground truth read-only dan tidak diubah oleh
  aplikasi, migrasi, tes, maupun deployment.
- CSV trafo: **1.238 catatan kanonik**.
- CSV pelanggan: **68.742 catatan kanonik** dengan dukungan CP1252; XLSX
  adalah representasi setara untuk cross-check baris-per-baris.
- HTML: **53 nama trafo / 106 objek periode**.
- Rekonsiliasi: **46 nama / 92 catatan periode eligible** dan **7 nama /
  14 catatan periode unresolved** menunggu alias eksplisit.
- Nilai/tanggal sumber yang hilang tetap null; tidak boleh ada nilai,
  tanggal, alias, atau default kredensial yang dikarang.
- Identitas trafo: display name trim + NFC; `nameKey` NFC + trim + Unicode
  full case folding; CLI pasti `npm run migrate:transformer-name-keys`;
  error `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED` dan
  `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`.
- Catatan bukti saat ini dan hasil runtime Docker lokal dijelaskan eksplisit
  di [strategi pengujian](testing/strategy.md); keputusan produksi tetap
  **NO-GO**.