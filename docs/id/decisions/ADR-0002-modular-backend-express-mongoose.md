# ADR-0002: Backend Express/Mongoose Modular dengan CommonJS

> Terjemahan bahasa Indonesia dari [ADR-0002: Modular Express/Mongoose Backend with CommonJS](../../decisions/ADR-0002-modular-backend-express-mongoose.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 27 November 2026. Rilis produksi tetap mengikuti gate dalam [rencana implementasi](../implementation-plan.md).

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27.

## Konteks

Package root menggunakan CommonJS dan backend bergantung pada Express 5, Mongoose 9, AJV, library CSV/workbook, dan middleware keamanan. Aplikasi harus menjaga aturan domain tetap independen dari parsing HTTP sambil mendukung autentikasi, operasi trafo/pengukuran/pelanggan/tamu, impor, ekspor, dan agregasi dashboard.

## Keputusan

1. Pertahankan **CommonJS** untuk runtime backend.
2. Gunakan modul domain berikut:
   - `auth`: kredensial, session opaque, CSRF, profil/akun/avatar;
   - `transformers`: CRUD kanonik, query peta/anomali, registry alias;
   - `measurements`: penggantian WBP/LWBP terkini;
   - `customers`: CRUD kanonik, pencarian, paginasi;
   - `dashboard`: ringkasan periode terpilih dan data peta;
   - `guests`: daftar dan sinkronisasi Google server-only;
   - `imports`: preview, job/issues persisten, commit;
   - `exports`: generasi CSV/XLSX.
3. Gunakan batas route → controller → service → model Mongoose.
4. Jagalah utilitas error bersama, validasi, name-key, GeoJSON, dan perhitungan kelistrikan tetap independen framework.
5. Terapkan perilaku request-ID, CORS, body-limit, session, CSRF, origin, role, dan rate-limit lintas-batas di batas komposisi route.
6. Normalisasi error melalui satu middleware menjadi envelope error publik yang stabil.
7. Tidak memerlukan lapisan repository terpisah. Service melakukan query model Mongoose secara langsung di mana itu adalah implementasi saat ini; perkenalkan repository hanya ketika itu secara material meningkatkan batas konkret.

```mermaid
flowchart TB
    HTTP["Route Express"] --> Controller["Controller"]
    Controller --> Service["Service domain"]
    Service --> Model["Model Mongoose"]
    Service --> Shared["Utilitas bersama"]
    Model --> Mongo[("MongoDB")]
    Controller --> Errors["Middleware error terpusat"]
```

## Konsekuensi

### Positif

- Concern HTTP tetap di batas route/controller.
- Aturan kelistrikan, impor, identitas, dan sinkronisasi dapat diuji tanpa Express.
- CommonJS menghindari migrasi ESM dalam bentuk dependensi/runtime saat ini.
- Mongoose tetap menjadi titik penegakan skema/index terakhir.

### Negatif dan operasional

- Akses model langsung di service berarti perilaku query harus ditinjau untuk paginasi dan konsistensi.
- Transaksi multi-dokumen MongoDB tidak diasumsikan tanpa topologi yang disetujui.
- Matriks dukungan MongoDB/Mongoose/base-image produksi tetap belum terselesaikan.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Migrasi backend ke ESM sekarang | Risiko kompatibilitas yang tidak perlu tanpa kebutuhan yang terbukti. |
| Menaruh semua logika di route handler | Mengikat aturan bisnis ke HTTP dan melemahkan testabilitas. |
| Membuat lapisan repository/service kosong | Menambah indireksi tanpa mengimplementasikan batas yang berguna. |
| Menggunakan beberapa database/ODM | Memecah otoritas dan menyulitkan transaksi/operasi. |

## Dokumen terkait

- [Arsitektur backend](../architecture/backend.md)
- [Kontrak API](../api/overview.md)
- [ADR-0003](ADR-0003-mongodb-data-modeling.md)