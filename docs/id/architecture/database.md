# Arsitektur Basis Data yang Terimplementasi — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented Database Architecture — SIGAP ULP Labuhan](../../architecture/database.md).

**Status:** Implementasi MongoDB/Mongoose repository seperti direkonsiliasi pada 16 Desember 2026, termasuk data feeder pelanggan dan metadata gambar terbatas. Kontrak field dan index bersifat normatif dalam [skema terimplementasi](../database/schema.md). Dokumen ini tidak menyatakan bahwa basis data produksi telah dimigrasi, di-backup, disetujui, atau dirilis.

**Bukti:** [Audit Phase 0](../audit/phase-0-audit.md), [ADR-0003](../decisions/ADR-0003-mongodb-data-modeling.md), [panduan migrasi](../database/migration.md).

## 1. Tanggung jawab penyimpanan

MongoDB adalah otoritas runtime untuk data aplikasi yang telah ditransformasi dan tervalidasi. File `.temp/sigap/` yang disediakan adalah bukti read-only dan bukan basis data hidup.

```mermaid
flowchart LR
    subgraph Evidence["Bukti yang disediakan, read-only"]
        TCSV["CSV trafo\n1.238 baris"]
        CCSV["CSV pelanggan\n68.742 baris, CP1252"]
        CXLSX["XLSX pelanggan\n68.742 baris setara"]
        HTML["Sumber HTML\n53 nama / 106 objek periode"]
    end

    subgraph Processing["Pemrosesan migrasi/impor terkontrol"]
        Parse["Parsing sadar-encoding"]
        Validate["Skema dan rekonsiliasi"]
        Preview["Preview/diff"]
        Upsert["Upsert idempoten"]
    end

    subgraph Runtime["MongoDB kanonik"]
        T[("transformers")]
        M[("measurements")]
        C[("customers")]
        G[("guest_visits")]
        U[("users / sessions")]
        J[("import_jobs / issues / aliases")]
        F[("GridFS import_staging")]
    end

    TCSV --> Parse
    CCSV --> Parse
    CXLSX --> Parse
    HTML --> Parse
    Parse --> Validate
    Validate --> Preview
    Preview --> Upsert
    Upsert --> T
    Upsert --> M
    Upsert --> C
    Upsert --> G
    Upsert --> J
    Preview --> F
```

## 2. Arsitektur koleksi kanonik

```mermaid
flowchart TB
    subgraph Identity["Identitas dan akses"]
        Users[("users")]
        Sessions[("sessions\nkedaluwarsa TTL")]
    end

    subgraph Operations["Operasi distribusi"]
        Transformers[("transformers\n2dsphere + nameKey unik")]
        Measurements[("measurements\ntrafo + periode unik")]
        Customers[("customers\ntarget 68.742 baris")]
    end

    subgraph Integration["Integrasi dan perubahan terkontrol"]
        Guests[("guest_visits\nfingerprint unik")]
        Jobs[("import_jobs\nkedaluwarsa TTL")]
        Issues[("import_job_issues\nkedaluwarsa TTL")]
        Aliases[("transformer_aliases\naliasKey unik")]
    end

    Users --> Sessions
    Users --> Jobs
    Users --> Aliases
    Transformers --> Measurements
    Transformers --> Aliases
    Jobs --> Issues
```

Kontrak tipe/nullability field lengkap dan index ada dalam [skema terimplementasi](../database/schema.md). Diagram arsitektur ini sengaja menunjukkan hubungan alih-alih menduplikasi setiap field.

Biner gambar sengaja berada di luar MongoDB. `users.avatarMetadata`,
`transformers.imageMetadata`, dan `guest_visits.imageMetadata` hanya berisi
metadata path/MIME/ukuran/status yang terbatas; byte yang sesuai berada di
bawah volume unggah privat persisten. Pemisahan ini menjaga data gambar tetap di
luar dokumen kanonik dan membuat cakupan backup/restore/retensi volume unggah
terpisah menjadi eksplisit.

## 3. Batas konsistensi

| Batas | Penegakan |
|---|---|
| Identitas trafo | `nameKey` kanonik NFC/trim/Unicode full case-folded; `transformer_name_key_unique` unik; gate startup produksi |
| Lokasi trafo | GeoJSON Point `[longitude, latitude]`; index `2dsphere` sparse |
| Semantik kapasitas | Teks raw dan kVA numerik nullable; tanpa kapasitas numerik default |
| Pengukuran arus | `(transformerId, period)` unik; tanpa beberapa baris arus yang ambigu |
| Identitas pelanggan | `customerId` string 12 digit yang unik |
| Daya pelanggan | Teks raw nullable di `powerRaw` ditambah integer VA ternormalisasi dengan benar yang nullable |
| Idempotensi tamu | Fingerprint sumber versi-2 yang unik |
| Otoritas impor | Job, owner, status, hash sumber, kedaluwarsa, dan hasil tersimpan yang dipersist |
| Otoritas alias | `aliasKey` unik dan referensi `approvedBy`/`approvedAt` eksplisit |
| Otoritas sesi | Kredensial opaque yang di-hash HMAC dan unik, dengan kedaluwarsa dan state pencabutan |
| Batas penyimpanan gambar | MongoDB hanya menyimpan metadata gambar terbatas; byte tervalidasi dan path relatif acak berada di volume unggah privat persisten |

## 4. Pola baca dan tulis

```mermaid
flowchart LR
    A["Permintaan HTTP"] --> B{"Jenis operasi"}
    B -->|Daftar/cari| C["Query MongoDB terindex\nskip/limit"]
    C --> D["Pemetaan envelope"]
    B -->|Buat/ubah| E["Validasi service"]
    E --> F["Validasi skema Mongoose"]
    F --> G["Tulis dengan proteksi index unik"]
    G --> H["MongoDB"]
    B -->|Peta| I["Query 2dsphere/geospatial"]
    I --> H
    B -->|Commit impor| J["Lease job + pemeriksaan hash sumber"]
    J --> K["Bulk upsert terbatas"]
    K --> H
```

- Operasi daftar/cari menggunakan predikat sisi server yang terindex dan paginasi terbatas.
- Pencarian pelanggan dapat menggabungkan predikat prefiks ID pelanggan yang ter-anchor dengan predikat teks terindex untuk nama/alamat.
- Titik peta trafo mengecualikan catatan tanpa lokasi yang valid.
- Tulisan mengandalkan index unik basis data sebagai pertahanan konflik terakhir.
- Commit impor menggunakan batch terbatas dan progres yang dipersist; tidak memuat seluruh populasi 68.742 baris ke dalam satu transaksi.
- Penggunaan transaksi tidak diasumsikan karena topologi produksi belum terselesaikan.

## 5. Penyimpanan GeoJSON

```mermaid
sequenceDiagram
    autonumber
    participant Source as Sumber kanonik
    participant Parser as Parser koordinat
    participant Model as Model trafo
    participant Mongo as MongoDB

    Source->>Parser: WKT POINT (longitude latitude)
    Parser->>Parser: Parse dan validasi lon/lat finit
    Parser->>Model: location { type: Point, coordinates: [lon, lat] }
    Model->>Model: Pertahankan rawCoordinates
    Model->>Mongo: Upsert trafo
    Mongo->>Mongo: Pelihara index sparse 2dsphere
```

Urutan kanonik ditetapkan sebagai longitude terlebih dahulu. Sumber HTML menggunakan representasi latitude-first yang berbeda, jadi hanya adapter khusus-HTML yang mengonversinya; adapter CSV kanonik tidak.

## 6. Model penyimpanan pengukuran

```mermaid
flowchart LR
    T1["Trafo A"] --> P1["Dokumen arus WBP"]
    T1 --> P2["Dokumen arus LWBP"]
    T2["Trafo B"] --> P3["Dokumen arus WBP"]
    T2 --> P4["Dokumen arus LWBP"]
    P1 --> U["Index unik\n(transformerId, period)"]
    P2 --> U
    P3 --> U
    P4 --> U
```

Kontrak saat ini menyimpan satu dokumen untuk setiap pasangan trafo/periode. Memperbarui WBP tidak memengaruhi LWBP. Menyimpan pengukuran historis memerlukan model dan kebijakan retensi yang disetujui di masa depan; hal itu tidak boleh diperkenalkan dengan melemahkan index unik saat ini.

`PUT /measurements/:transformerId` manual mengganti dokumen periode yang dipilih, memerlukan tegangan R/S/T dan incoming R/S/T/N yang lengkap, membersihkan tanggal/waktu/branch yang dihilangkan sebagaimana didefinisikan oleh kontrak API, menetapkan `source: "manual"`, dan membersihkan `sourceRecordKey`.

## 7. Model penyimpanan sesi

```mermaid
sequenceDiagram
    autonumber
    participant Client as Browser
    participant Auth as Service auth
    participant DB as sessions
    participant Resource as Sumber daya terproteksi

    Client->>Auth: Kredensial login + Origin yang diizinkan
    Auth->>Auth: Hasilkan token opaque mentah + token CSRF independen
    Auth->>DB: Simpan hash token HMAC, hash CSRF SHA-256, pengguna, kedaluwarsa
    Auth-->>Client: Cookie session HttpOnly + cookie CSRF yang dapat dibaca
    Client->>Resource: Permintaan + cookies + header CSRF + Origin
    Resource->>DB: Cari sesi dari hash token HMAC
    DB-->>Resource: Catatan sesi
    Resource->>Resource: Periksa kedaluwarsa, pencabutan, CSRF, origin
    Resource-->>Client: Respons terotorisasi
    Client->>Auth: Logout/perubahan kata sandi
    Auth->>DB: Cabut sesi
```

Hanya hash yang dipersist. Kedaluwarsa dan pencabutan diperiksa saat otorisasi; pembersihan TTL bersifat asinkron. Model tidak menyimpan alamat IP mentah, teks user-agent, hash IP, atau hash user-agent.

## 8. Rekonsiliasi identitas trafo

```mermaid
stateDiagram-v2
    [*] --> NeedsBackfill: "nameKey hilang atau tidak cocok"
    [*] --> DuplicateConflict: "Kunci kanonik duplikat"
    [*] --> IndexConflict: "Index nameKey konflik"
    [*] --> Canonical: "Catatan kanonik + index unik"
    NeedsBackfill --> Canonical: "Backfill disetujui"
    DuplicateConflict --> [*]: "Abort; tanpa merge/hapus"
    IndexConflict --> [*]: "Tinjauan index manual"
```

- Perintah yang tepat adalah `npm run migrate:transformer-name-keys` (dry-run secara default; `--apply` dan `--report` didukung).
- Kunci yang hilang/tidak cocok dilaporkan sebagai `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`.
- Kunci kanonik duplikat dilaporkan sebagai `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`; tidak ada catatan yang digabung atau dihapus.
- Migrasi hanya mengelola index `nameKey` kanonik/legacy yang dikenal dan mempertahankan index yang tidak berkaitan.
- Startup produksi gagal secara fail-closed sampai data dan index unik memenuhi kontrak identitas.

## 9. Staging impor dan TTL

```mermaid
stateDiagram-v2
    [*] --> Previewed: "Preview dipersist"
    Previewed --> Committing: "Owner/token/hash/state terverifikasi"
    Previewed --> Expired: "Kedaluwarsa tercapai"
    Committing --> Committed: "Upsert selesai"
    Committing --> Failed: "Kegagalan tulis"
    Failed --> Committing: "Kedaluwarsa lease mengizinkan coba ulang"
    Committed --> [*]
    Expired --> [*]
```

- `import_jobs.expiresAt` memiliki index TTL MongoDB dengan `expireAfterSeconds: 0`.
- `import_job_issues.expiresAt` menggunakan horizon kedaluwarsa yang sama dan memiliki index TTL sendiri.
- Penghapusan oleh monitor TTL bersifat asinkron; service menolak job yang kedaluwarsa sebelum MongoDB menghapusnya secara fisik.
- Scheduler pembersihan menghapus artefak sumber/diff bertahap dan issue terkait serta mencegah commit terlambat.
- Job yang berhasil mempertahankan ringkasan/hasilnya sampai kebijakan retensi yang disetujui mengizinkan penghapusan.
- Artefak sumber/diff berada di bucket GridFS `import_staging`; token preview mentah tidak pernah disimpan.

## 10. Arsitektur migrasi

```mermaid
flowchart TD
    S["Sumber read-only"] --> C["Salinan terisolasi/bertahap"]
    C --> D["Parser dry-run"]
    D --> V["Validasi skema/nilai"]
    V --> R["Diff dan rekonsiliasi penuh"]
    R --> H{"Jumlah dan perbedaan\ncocok dengan bukti yang disetujui?"}
    H -->|Tidak| X["Berhenti dengan laporan\nTanpa tulis produksi"]
    H -->|Ya| P["Rencana upsert yang disetujui"]
    P --> B["Batch terbatas + progres"]
    B --> Q["Rekonsiliasi pasca-tulis"]
    Q --> F{"Jumlah/kunci/sampel\nterekonsiliasi?"}
    F -->|Tidak| RB["Pulihkan snapshot pra-migrasi"]
    F -->|Ya| OK["Migrasi diterima"]
```

Aturan terperinci dan bukti dry-run terisolasi 27 November 2026 ada dalam [panduan migrasi](../database/migration.md).

## 11. Batas backup, restore, dan retensi

| Kekhawatiran | State terimplementasi/repository | Persyaratan rilis |
|---|---|---|
| Backup/restore MongoDB | Skrip dan runbook backup/restore khusus MongoDB ada di working tree | Jadwal, target, enkripsi yang disetujui, dan rehearsal restore terisolasi yang berhasil |
| Backup/restore volume unggahan | Skrip MongoDB **tidak** mencakup `uploads_data`; tidak ada snapshot volume gambar, rehearsal restore, salinan off-host, atau keputusan retensi yang ditetapkan | Snapshot konsisten yang disetujui terpisah, rehearsal restore terisolasi, salinan off-host terenkripsi, dan keputusan retensi berkas hidup/backup yang eksplisit sebelum rilis image produksi apa pun |
| Restore | Perkakas repository mendukung restore MongoDB; restore volume unggahan tetap merupakan kewajiban operator | Persetujuan operator produksi dan bukti untuk kedua cakupan |
| Rollback migrasi | Migrasi idempoten dan mampu dry-run | Snapshot pra-migrasi terverifikasi; tanpa down-migrasi destruktif yang diasumsikan |
| Bukti sumber | `.temp/sigap/` tetap tidak berubah dan bukan backup produksi | Pertahankan batas read-only |
| Staging impor | Artefak GridFS berumur pendek dihapus oleh pembersihan/TTL | Penanganan retensi/PII yang disetujui |
| Sesi | Sesi kedaluwarsa dihapus oleh TTL; sesi aktif memerlukan pencabutan eksplisit | Operasi umur sesi/pencabutan yang disetujui |
| Job/issue impor | Horizon job 24 jam | Kebijakan retensi yang disetujui |
| Data tamu/sumber | Model memisahkan waktu kunjungan sumber dari waktu sinkronisasi | Kebijakan privasi PII pelanggan/tamu yang disetujui |

Topologi produksi, jadwal backup MongoDB, rencana backup/restore/retensi volume unggahan, target restore, dan kebijakan PII tetap menjadi blocker rilis. Adanya skrip MongoDB di repository bukan bukti bahwa basis data maupun byte gambar privat dapat dipulihkan di produksi, maupun bahwa sebuah deployment telah terjadi.

## 12. Batas verifikasi basis data

Bukti basis data terdiri dari test Mongoose/integration, dry-run migrasi pada basis data terisolasi, verifikasi hash ground-truth, dan assertion skema/index. Bukti ini tidak membuktikan bahwa volume produksi berisi populasi kanonik, bahwa backupnya dapat dipulihkan, atau bahwa keputusan topologi/retensi produksi telah disetujui.