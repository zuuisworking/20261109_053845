# Skema MongoDB dan Mongoose yang Telah Diimplementasikan — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented MongoDB and Mongoose Schema — SIGAP ULP Labuhan](../../database/schema.md).

**Status skema:** Deskripsi kanonik model Mongoose yang diimplementasikan di repository, direkonsiliasi pada 16 Desember 2026, termasuk data feeder pelanggan dan metadata gambar terbatas. Dokumen ini menggambarkan perilaku repository; ini tidak menyatakan bahwa database produksi telah dimigrasikan, disetujui, atau dirilis.

**Catatan terkait:** [rencana implementasi](../implementation-plan.md), [kontrak API](../api/overview.md), [panduan migrasi](migration.md), [audit Phase 0](../audit/phase-0-audit.md), [ADR-0003](../decisions/ADR-0003-mongodb-data-modeling.md), [ADR-0005](../decisions/ADR-0005-secure-cookie-session-auth.md), [ADR-0006](../decisions/ADR-0006-import-preview-and-upsert.md).

## 1. Aturan skema

1. Koleksi runtime adalah `users`, `sessions`, `transformers`, `measurements`, `customers`, `guest_visits`, `import_jobs`, `import_job_issues`, dan `transformer_aliases`. Artefak sumber impor dan diff menggunakan bucket GridFS `import_staging`.
2. Skema Mongoose bersifat strict dan menggunakan timestamp `createdAt`/`updatedAt` otomatis. Serializer API, bukan dokumen Mongoose, yang mendefinisikan bentuk resource publik.
3. `_id` adalah MongoDB ObjectId. Sebagian besar serializer resource mengeksposnya sebagai string heksadesimal lowercase bernama `id`; endpoint alias trafo adalah pengecualian saat ini dan mengembalikan objek alias Mongoose.
4. Index unik adalah pertahanan akhir untuk kunci bisnis. Pemeriksaan duplikat tingkat aplikasi memperbaiki pesan error tetapi tidak menggantikan index.
5. `null` adalah representasi eksplisit untuk nilai API yang tidak tersedia. Kolom model yang tidak ada boleh tetap tidak ada ketika tidak ada jalur tulis yang menugaskannya.
6. Nilai yang diturunkan dari sumber tidak diganti dengan default bisnis. Default model eksplisit terbatas pada metadata sistem seperti `users.isActive`, `users.avatar`, `guest_visits.source`, dan kolom siklus hidup import-job.
7. `createdAt` dan `updatedAt` adalah timestamp pemrosesan server. Ini bukan tanggal pengukuran sumber.
8. Matriks versi MongoDB/Mongoose produksi tetap menjadi keputusan rilis yang belum terselesaikan dalam [rencana implementasi](../implementation-plan.md#8-keputusan-unresolved-yang-eksplisit).

## 2. Koleksi dan relasi

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : memiliki
    USERS ||--o{ IMPORT_JOBS : membuat
    USERS ||--o{ TRANSFORMER_ALIASES : menyetujui
    TRANSFORMERS ||--o{ MEASUREMENTS : memiliki
    TRANSFORMERS ||--o{ TRANSFORMER_ALIASES : menerima
    IMPORT_JOBS ||--o{ IMPORT_JOB_ISSUES : melaporkan

    USERS {
        ObjectId _id PK
        string adminId UK
        string username UK
        string passwordHash
        string role
        boolean isActive
    }
    SESSIONS {
        ObjectId _id PK
        ObjectId userId FK
        string tokenHash UK
        string csrfTokenHash
        date expiresAt "TTL"
        date revokedAt "nullable"
    }
    TRANSFORMERS {
        ObjectId _id PK
        string name
        string nameKey UK
        string feeder "nullable"
        string capacity "nullable"
        number capacityKva "nullable"
        GeoJSON location "nullable"
    }
    MEASUREMENTS {
        ObjectId _id PK
        ObjectId transformerId FK
        string period "wbp atau lwbp"
        object voltage
        object incoming
        array branches
        date measurementDate "nullable"
    }
    CUSTOMERS {
        ObjectId _id PK
        string customerId UK
        string name
        string tariff "nullable"
        string powerRaw "nullable"
        number powerVa "nullable"
        string address "nullable"
        string feeder "nullable"
    }
    GUEST_VISITS {
        ObjectId _id PK
        string syncFingerprint UK
        string guestName
        string officerName "nullable"
        string phone
        string customerId "nullable"
        date timestamp "nullable"
        string imageStatus
    }
    IMPORT_JOBS {
        ObjectId _id PK
        string jobId UK
        string previewTokenHash UK
        ObjectId actorUserId FK
        ObjectId stagedUploadId
        ObjectId diffReportUploadId
        string status
        date expiresAt "TTL"
    }
    IMPORT_JOB_ISSUES {
        ObjectId _id PK
        ObjectId jobId FK
        number rowNumber
        string code
        string action
        date expiresAt "TTL"
    }
    TRANSFORMER_ALIASES {
        ObjectId _id PK
        string aliasKey UK
        ObjectId transformerId FK
        ObjectId approvedBy FK
        string reason
    }
```

```mermaid
flowchart LR
    A["CSV trafo\n1,238 baris"] --> B["Parser strict UTF-8/titik koma"]
    B --> C["Nama tampilan kanonik + nameKey"]
    C --> D["transformers"]

    E["CSV pelanggan\n68,742 baris"] --> F["Parser CP1252/RFC 4180"]
    G["XLSX pelanggan\n68,742 baris setara"] --> H["Parser workbook"]
    F --> I["Rekonsiliasi baris-per-baris"]
    H --> I
    I --> J["customers"]

    K["Sumber HTML\n53 nama trafo"] --> L["106 objek periode"]
    L --> M["46 nama terselesaikan\n92 catatan periode memenuhi syarat"]
    L --> N["7 nama tanpa penyelesaian\n14 catatan periode tanpa penyelesaian"]
    M --> O["measurements"]
    P["Alias yang ditinjau"] --> O
```

Sumber HTML berisi satu objek WBP dan satu objek LWBP untuk masing-masing dari 53 nama trafo. Hasil rekonsiliasi kanoniknya karena itu adalah 106 objek periode: 92 catatan periode memenuhi syarat dari 46 nama yang terselesaikan dan 14 catatan periode tanpa penyelesaian dari 7 nama yang belum terselesaikan.

## 3. Konvensi umum

| Notasi | Arti |
|---|---|
| `ObjectId` | MongoDB ObjectId |
| `String` | String UTF-8; aturan trim/panjang khusus per kolom |
| `Number` | Number JavaScript; validator menentukan perilaku integer/finite/range |
| `Boolean` | Nilai boolean |
| `Date` | Tanggal/waktu UTC BSON |
| `GeoJSON Point` | `{ type: "Point", coordinates: [longitude, latitude] }` |
| `Mixed` | Objek tervalidasi atau dimiliki layanan; kolom yang diizinkan dikendalikan oleh penulis |
| `Nullable` | API/layanan boleh mem-persist `null` |
| `Server-managed` | Model atau layanan menyediakan nilai |

## 4. `users`

Menyimpan identitas administrator dan verifier kredensial. Tidak ada kolom password plaintext dan tidak ada kredensial default yang dapat digunakan yang disertakan.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis |
| `adminId` | `String` | Ya | Lowercase dan trim; 3–64 karakter; unik; `^[A-Za-z0-9][A-Za-z0-9._-]*$` sebelum normalisasi model |
| `username` | `String` | Ya | Trimmed; 3–64 karakter; unik dengan collation default MongoDB milik model |
| `passwordHash` | `String` | Ya | Hash bcrypt yang dibuat dengan work factor 10 |
| `fullName` | `String` | Ya | Trimmed; maksimum 120 karakter; default model `''`; serializer API mengeluarkan `null` untuk nilai kosong |
| `email` | `String` | Ya | Lowercase dan trim; maksimum 254 karakter; unik dan sparse |
| `avatar` | `String` | Ya | Maksimum 512 karakter; default model `''`; biasanya URL avatar terautentikasi |
| `avatarMetadata` | `Object` | Tidak | Path unggahan tersimpan, nama file, nama asli, tipe MIME, ukuran, dan waktu unggah |
| `role` | `String` | Ya | Enum `superadmin`, `admin`; default model `admin` |
| `isActive` | `Boolean` | Ya | Default model `true` |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ adminId: 1 }` | Unik | Identifier login/bisnis |
| `{ username: 1 }` | Unik | Keunikan username |
| `{ email: 1 }` | Unik, sparse | Keunikan email opsional |
| `{ isActive: 1 }` | Non-unik | Pemfilteran user aktif |

Administrator pertama disediakan melalui perintah bootstrap sisi server terkontrol dengan input eksplisit. API publik dapat membuat `admin` lain hanya untuk `superadmin` yang terautentikasi.

## 5. `sessions`

Menyimpan status session sisi server yang dapat dicabut. Token session dan CSRF mentah tidak pernah disimpan.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis |
| `userId` | `ObjectId` | Ya | Merujuk `users._id` |
| `tokenHash` | `String` | Ya | 64 karakter heksadesimal lowercase; HMAC-SHA-256 dari token opaque mentah, dikunci dengan `SESSION_SECRET`; unik |
| `csrfTokenHash` | `String` | Ya | 64 karakter heksadesimal lowercase; SHA-256 dari token CSRF independen |
| `createdAt` | `Date` | Ya | Waktu pembuatan immutable |
| `lastUsedAt` | `Date` | Ya | Timestamp permintaan terotorisasi terakhir; tidak memperpanjang kedaluwarsa absolut |
| `expiresAt` | `Date` | Ya | Kedaluwarsa absolut; umur default delapan jam, dapat dikonfigur dari 1–168 jam |
| `revokedAt` | `Date` | Tidak | `null` selama aktif; diisi saat pencabutan |
| `revokedReason` | `String` | Tidak | Terbatas 64 karakter; bukan enum dalam model saat ini |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ tokenHash: 1 }` | Unik | Pencarian session opaque |
| `{ userId: 1 }` | Non-unik | Cabut semua session untuk satu user |
| `{ expiresAt: 1 }` | TTL, `expireAfterSeconds: 0` | Hapus session yang kedaluwarsa |

Model session saat ini **tidak** menyimpan alamat IP mentah, teks user-agent, hash IP, atau hash user-agent. Penghapusan TTL MongoDB bersifat asinkron; otorisasi tetap memeriksa `expiresAt` dan `revokedAt` pada setiap permintaan yang dilindungi.

## 6. `transformers`

Menyimpan master trafo kanonik.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis atau dipertahankan selama migrasi tervalidasi |
| `name` | `String` | Ya | Trimmed dan dinormalisasi Unicode-NFC; maksimum 200 karakter |
| `nameKey` | `String` | Ya | Kunci pencarian NFC + trim + Unicode full case-folded; maksimum 600 karakter setelah ekspansi case; unik |
| `feeder` | `String` | Tidak | Trimmed; nullable; maksimum 200 karakter |
| `capacity` | `String` | Tidak | Label sumber/operator trimmed; nullable; maksimum 200 karakter |
| `capacityKva` | `Number` | Tidak | Nullable; finite, positif ketat, dan maksimum 1,000,000 kVA jika ada |
| `brand` | `String` | Tidak | Trimmed; nullable; maksimum 200 karakter |
| `grounding` | `String` | Tidak | Trimmed; nullable; maksimum 200 karakter |
| `location` | `GeoJSON Point` | Tidak | Nullable; `Point` valid jika ada |
| `location.type` | `String` | Bersyarat | Tepat `Point` |
| `location.coordinates` | `[Number]` | Bersyarat | Tepat dua nilai finite dalam urutan bujur/lintang |
| `rawCoordinates` | `String` | Tidak | Teks koordinat sumber/operator trimmed; nullable; maksimum 500 karakter |
| `source` | `String` | Tidak | Jenis provenance trimmed; model saat ini tidak memberlakukan enum |
| `sourceFile` | `String` | Tidak | Maksimum 255 karakter; nullable |
| `sourceRow` | `Number` | Tidak | Baris sumber one-based; minimum 1; nullable |
| `sourceMetadata` | `Mixed` | Tidak | Provenance terstruktur seperti `importJobId`; nullable |
| `imageMetadata.path` | `String` | Tidak | Path aman relatif di bawah `transformers/`; nullable; maksimum 512 karakter |
| `imageMetadata.filename` | `String` | Tidak | Nama file acak yang dibuat server; maksimum 255 karakter |
| `imageMetadata.originalName` | `String` | Tidak | Nama file asli yang disanitasi; maksimum 255 karakter |
| `imageMetadata.mimeType` | `String` | Tidak | Enum `image/jpeg`, `image/png`, `image/webp` |
| `imageMetadata.size` | `Number` | Tidak | Minimum 1; maksimum 5,242,880 byte (5 MiB) |
| `imageMetadata.uploadedAt` | `Date` | Tidak | Waktu unggah server |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ nameKey: 1 }` | Unik, bernama `transformer_name_key_unique` | Identitas trafo kanonik dan kunci upsert |
| `{ location: "2dsphere" }` | Geospatial sparse | Query peta GeoJSON |
| `{ feeder: 1 }` | Non-unik | Pemfilteran feeder |

### 6.1 Identitas kanonik

Nama tampilan adalah `trim` + Unicode NFC. Kunci bisnis adalah NFC + trim + Unicode full case folding. Ini memperlakukan sigma akhir Yunani, long s, dan sharp s Jerman menurut pemetaan case-folding Unicode alih-alih lowercasing yang sensitif locale. Hook model menjaga pasangan ini tetap sinkron untuk create, penggantian dokumen, update, dan bulk write.

Startup produksi memverifikasi setiap trafo terhadap aturan ini sebelum menerima traffic:

- `nameKey` yang hilang atau tidak cocok gagal dengan `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`.
- Kunci kanonik duplikat gagal dengan `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`; tidak ada catatan yang di-merge atau dihapus.
- Gate startup membuat atau memverifikasi index unik kanonik `transformer_name_key_unique` tanpa menghapus index yang tidak dikelola.

CLI backfill tepatnya adalah `npm run migrate:transformer-name-keys`. Secara default ia berjalan sebagai dry-run dan mendukung `--apply` dan `--report`.

### 6.2 Aturan kapasitas

`capacity` mempertahankan label sumber. `capacityKva` diisi hanya untuk satu nilai kVA numerik positif yang tidak ambigu. Label majemuk seperti `500/300/865 kVA` tetap berada di `capacity` dengan `capacityKva: null` hingga tinjauan operator. Jika kedua bentuk disediakan, keduanya harus cocok.

### 6.3 Urutan GeoJSON

```mermaid
flowchart LR
    A["WKT POINT longitude latitude"] --> B["Parse dua bilangan finite"]
    B --> C["location.coordinates [longitude latitude]"]
    C --> D["Index 2dsphere sparse"]
    E["Adapter HTML saja"] --> F["Konversi lintang-first khusus format"]
    F --> C
```

CSV trafo kanonik berprioritas bujur. Konversi koordinat khusus HTML diisolasi dari adapter CSV kanonik. Nilai divalidasi alih-alih diam-diam di-clamp atau ditukar.

### 6.4 Foto trafo opsional

`imageMetadata` menjelaskan paling banyak satu foto tersimpan. Byte berada di volume unggahan persisten (`UPLOAD_DIR/transformers`), tidak pernah di dalam MongoDB. Validator `path` hanya menerima path relatif yang dimulai dengan `transformers/` dan tidak berisi segmen traversal. Foto dikelola melalui endpoint gambar khusus, sehingga `PUT /transformers/:id` biasa tidak pernah menambah, mengganti, atau menghapusnya.

## 7. `measurements`

Menyimpan paling banyak satu dokumen WBP dan satu dokumen LWBP terkini per trafo.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis atau dipertahankan selama migrasi tervalidasi |
| `transformerId` | `ObjectId` | Ya | Merujuk `transformers._id` |
| `period` | `String` | Ya | Enum `wbp`, `lwbp`; trimmed dan lowercased |
| `voltage.r/s/t` | `Number` | Tidak | Nullable pada data termigrasi; 0–500 jika ada |
| `incoming.r/s/t/n` | `Number` | Tidak | Nullable pada data termigrasi; 0–100,000 A jika ada |
| `branches` | `[Object]` | Tidak | Array branch; write API manual menggunakan `[]` jika dihilangkan |
| `branches[].name` | `String` | Tidak | Nullable; trimmed; maksimum 300 karakter |
| `branches[].r/s/t/n` | `Number` | Tidak | Nullable; 0–100,000 A jika ada |
| `branches[].fuse` | `String` | Tidak | Nullable; trimmed; maksimum 300 karakter |
| `branches[].note` | `String` | Tidak | Nullable; trimmed; maksimum 300 karakter |
| `measurementDate` | `Date` | Tidak | Hanya tanggal sumber/operator; nullable |
| `measurementTime` | `String` | Tidak | `HH:mm`; nullable |
| `source` | `String` | Ya | Enum `html_snapshot`, `operator_import`, `manual` |
| `sourceRecordKey` | `String` | Tidak | Maksimum 300 karakter; nullable |
| `createdAt` | `Date` | Ya | Dikelola server; bukan tanggal pengukuran |
| `updatedAt` | `Date` | Ya | Dikelola server; bukan tanggal pengukuran |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ transformerId: 1, period: 1 }` | Unik | Satu pengukuran terkini per trafo dan periode |
| `{ transformerId: 1 }` | Non-unik | Pencarian detail trafo; prefiks dari index unik |
| `{ measurementDate: -1 }` | Sparse non-unik | Pemfilteran tanggal sumber sebenarnya |

`PUT /measurements/:transformerId` manual mengganti dokumen periode yang dipilih. Ini memerlukan nilai tegangan R/S/T dan arus masuk R/S/T/N yang lengkap, membersihkan tanggal/waktu/branch yang dihilangkan sesuai kontrak API, mengatur `source: "manual"`, dan membersihkan `sourceRecordKey`.

## 8. `customers`

Menyimpan populasi pelanggan kanonik.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis atau dipertahankan selama migrasi tervalidasi |
| `customerId` | `String` | Ya | Tepat 12 digit ASCII; trimmed; unik |
| `name` | `String` | Ya | Trimmed; maksimum 300 karakter; tidak unik |
| `tariff` | `String` | Tidak | Trimmed; nullable; maksimum 100 karakter; tidak ada tarif default |
| `jenis` | `String` | Tidak | Enum `Prabayar`, `Pascabayar`; kategori layanan. Diatur eksplisit pada write/impor atau diturunkan dari `tariff` (tarif yang berakhiran `T` adalah `Prabayar`); terindeks; di-backfill oleh `migrate:customer-categories` |
| `powerRaw` | `String` | Tidak | Teks daya mentah kanonik yang tersimpan; diekspos oleh API sebagai `power`; nullable; maksimum 100 karakter |
| `powerVa` | `Number` | Tidak | Nilai VA integer aman nonnegatif nullable |
| `address` | `String` | Tidak | Trimmed; nullable; maksimum 1,000 karakter; blok `RT/RW` di akhir dan penanda nomor rumah di akhir (`NO` + angka) dihapus; titik koma internal dan nomor jalan/blok tetap menjadi data |
| `feeder` | `String` | Tidak | Trimmed; nullable; maksimum 200 karakter; referensi feeder/penyulang pelanggan opsional |
| `status` | `String` | Tidak | Trimmed; nullable |
| `source` | `String` | Tidak | Jenis provenance trimmed; model saat ini tidak memberlakukan enum |
| `sourceFile` | `String` | Tidak | Maksimum 255 karakter; nullable |
| `sourceRow` | `Number` | Tidak | Baris sumber one-based; minimum 1; nullable |
| `sourceMetadata` | `Mixed` | Tidak | Provenance terstruktur seperti `importJobId`; nullable |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ customerId: 1 }` | Unik | Kunci bisnis pelanggan kanonik dan kunci upsert |
| `{ name: 1 }` | Non-unik | Dukungan pencarian/urutan nama |
| `{ address: 1 }` | Non-unik | Dukungan pencarian alamat |
| `{ feeder: 1 }` | Non-unik | Pemfilteran feeder |
| `{ jenis: 1 }` | Non-unik | Pemfilteran kategori Prabayar/Pascabayar |

Model menyimpan daya mentah di `powerRaw` dan mengekspos `power` sebagai alias Mongoose-nya. Serializer API mengeluarkan `power` sebagai teks mentah dan `powerVa` sebagai integer turunan. API tidak pernah mengekspos nama kolom `powerRaw` yang tersimpan.

Nilai daya mengikuti aturan Indonesia eksplisit: `900` adalah 900 VA dan `1.300` adalah 1,300 VA. Daya yang tidak ada tetap `null`; nilai yang rusak atau ambigu ditolak alih-alih dikonversi menjadi nol.

## 9. `guest_visits`

Menyimpan catatan tervalidasi yang diterima melalui sinkronisasi Google backend-only.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis |
| `syncFingerprint` | `String` | Ya | Fingerprint SHA-256; unik |
| `timestamp` | `Date` | Tidak | Waktu kunjungan sumber terparse; nullable; tidak pernah diganti waktu sinkronisasi |
| `timestampRaw` | `String` | Tidak | Teks timestamp upstream asli; nullable |
| `sourceRecordId` | `String` | Tidak | Identifier upstream stabil trimmed; nullable |
| `syncedAt` | `Date` | Tidak | Waktu sinkronisasi server; nullable dalam model dan diatur oleh layanan sinkronisasi |
| `guestName` | `String` | Ya | Trimmed; tidak kosong |
| `officerName` | `String` | Tidak | Trimmed; nullable; maksimum 200 karakter; opsional untuk respons legacy |
| `phone` | `String` | Ya | Trimmed; nol di depan dipertahankan |
| `customerId` | `String` | Tidak | Referensi pelanggan upstream trimmed; nullable |
| `purpose` | `String` | Ya | Trimmed; tidak kosong |
| `source` | `String` | Ya | Enum `google_form`, `manual`; default `google_form` |
| `imageStatus` | `String` | Ya | Enum `none`, `available`, `failed`; default `none`; agregat di semua foto |
| `imageErrorCode` | `String` | Tidak | Kode kegagalan huruf kapital stabil; nullable; maksimum 100 karakter; tidak pernah diekspos oleh API |
| `images` | `[Subdocument]` | Tidak | Foto dokumentasi (Google Form mengizinkan multi file); default `[]`. Setiap: `path` (path aman relatif di bawah `guests/`, maks 512), `filename` (maks 255), `originalName` (maks 255), `mimeType` (enum jpeg/png/webp), `size` (1..2,097,152), `uploadedAt` (Date), dan `sourceFileId` internal (ID file Drive upstream, maks 512; tidak pernah diekspos oleh API) |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ syncFingerprint: 1 }` | Unik | Sinkronisasi Google idempoten |

Fingerprint versi-2 menggunakan teks timestamp ternormalisasi, nama tamu, dan digit telepon yang dibatasi panjang. `syncedAt` tidak pernah disalin ke `timestamp`.

### 9.1 Foto tamu opsional

`images` adalah array yang menjelaskan setiap salinan tersimpan dari foto dokumentasi Google Form opsional (pertanyaan Form mengizinkan multi file). Byte berada di volume unggahan persisten (`UPLOAD_DIR/guests`), tidak pernah di dalam MongoDB, dan ID file Drive upstream setiap entri disimpan di `sourceFileId` internalnya (tidak pernah diekspos oleh API). Kolom foto bukan bagian dari `syncFingerprint`, sehingga tamu yang disinkronkan tanpa foto dapat menerima fotonya nanti tanpa diduplikasi. Foto yang gagal di-relay mempertahankan dokumen tamu dan foto tersimpan lainnya, dan mencatat `imageStatus: "failed"` dengan `imageErrorCode` ketika tidak ada yang bisa disimpan; sinkronisasi berikutnya mencoba ulang unduhan. Foto yang tidak lagi dirujuk sumber dihapus dari volume hanya setelah array `images` baru di-commit.

## 10. `import_jobs`

Menyimpan status preview impor berumur pendek yang otoritatif di server.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis |
| `jobId` | `String` | Ya | UUID; identifier publik unik |
| `kind` | `String` | Ya | Enum `transformer`, `customer` |
| `origin` | `String` | Ya | Enum `api_import`, `ground_truth_migration`; default `api_import` |
| `format` | `String` | Ya | Enum `csv`, `xlsx` |
| `sourceEncoding` | `String` | Tidak | `utf-8-sig`, `cp1252`, atau null untuk XLSX |
| `sourceWorksheetName` | `String` | Tidak | Worksheet yang dipilih; maksimum 255 karakter |
| `sourceFilename` | `String` | Ya | Nama file tampilan terbatas; maksimum 255 karakter |
| `sourceSizeBytes` | `Number` | Ya | Minimum 1 |
| `sourceSha256` | `String` | Ya | 64 karakter heksadesimal lowercase |
| `stagedUploadId` | `ObjectId` | Ya | Artefak sumber GridFS di `import_staging` |
| `diffReportUploadId` | `ObjectId` | Ya | Artefak diff GridFS di `import_staging` |
| `diffReportSha256` | `String` | Ya | 64 karakter heksadesimal lowercase |
| `previewTokenHash` | `String` | Ya | SHA-256 dari token preview opaque; unik |
| `actorUserId` | `ObjectId` | Ya | Merujuk `users._id`; batas pemilik |
| `status` | `String` | Ya | `previewed`, `committing`, `committed`, `failed`, `expired` |
| `summary` | `Object` | Ya | Jumlah total, valid, insert, update, unchanged, dan rejected |
| `issueCount` | `Number` | Ya | Minimum 0 |
| `mapping` | `Mixed` | Tidak | Pemetaan sumber-ke-kanonik yang diminta |
| `resolvedMapping` | `Mixed` | Tidak | Pemetaan efektif yang digunakan preview |
| `commitProgress` | `Mixed` | Tidak | Progres commit yang diterapkan/sisa |
| `commitError` | `Mixed` | Tidak | Metadata kegagalan yang aman |
| `commitLeaseUntil` | `Date` | Tidak | Tenggat lease commit 15 menit yang dapat diperbarui |
| `committedAt` | `Date` | Tidak | Waktu penyelesaian commit |
| `commitResult` | `Mixed` | Tidak | Hasil commit idempoten tersimpan |
| `expiresAt` | `Date` | Ya | Kedaluwarsa preview/job, 24 jam setelah pembuatan |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ jobId: 1 }` | Unik | Pencarian job publik |
| `{ previewTokenHash: 1 }` | Unik | Pencarian token sekali pakai/terikat session |
| `{ expiresAt: 1 }` | TTL, `expireAfterSeconds: 0` | Hapus metadata job yang kedaluwarsa |
| `{ actorUserId: 1 }` | Non-unik | Pencarian pemilik |
| `{ status: 1 }` | Non-unik | Pemantauan siklus hidup |
| `{ commitLeaseUntil: 1 }` | Non-unik | Pemulihan lease kedaluwarsa |
| `{ actorUserId: 1, createdAt: -1 }` | Non-unik | Riwayat pemilik |

Token preview mentah dikembalikan sekali dan tidak pernah disimpan. Commit yang berhasil menyimpan hasilnya sehingga permintaan berulang dapat mengembalikan hasil yang sama secara idempoten.

## 11. `import_job_issues`

Menyimpan masalah tingkat kolom di luar dokumen job yang terbatas.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis |
| `jobId` | `ObjectId` | Ya | Merujuk `import_jobs._id` pemilik |
| `rowNumber` | `Number` | Ya | Baris sumber fisik positif one-based |
| `field` | `String` | Tidak | Path kolom kanonik/sumber; nullable |
| `code` | `String` | Ya | Kode validasi stabil |
| `message` | `String` | Ya | Deskripsi aman yang berhadapan dengan operator |
| `rawValue` | `String` | Tidak | Nilai sumber terbatas; maksimum 4,096 karakter; nullable |
| `action` | `String` | Ya | Enum `reject`, `skip`, `warn`; default `reject` |
| `expiresAt` | `Date` | Ya | Diselaraskan dengan kedaluwarsa job |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ jobId: 1, rowNumber: 1, field: 1 }` | Non-unik | Pengambilan masalah berurutan |
| `{ jobId: 1, code: 1 }` | Non-unik | Pemfilteran masalah |
| `{ expiresAt: 1 }` | TTL, `expireAfterSeconds: 0` | Hapus metadata masalah bersama kedaluwarsa job |

## 12. `transformer_aliases`

Menyimpan persetujuan operator eksplisit yang memetakan satu nama sumber ke satu trafo kanonik. Ini bukan tabel fuzzy-match otomatis.

| Kolom | Tipe | Wajib | Aturan |
|---|---|---|---|
| `_id` | `ObjectId` | Ya | Dibuat otomatis |
| `aliasName` | `String` | Ya | Teks alias sumber trimmed; maksimum 200 karakter |
| `aliasKey` | `String` | Ya | Kunci pencarian alias kanonik (Unicode full case folding bersama); unik; maksimum 600 karakter |
| `transformerId` | `ObjectId` | Ya | Merujuk `transformers._id` yang ada |
| `reason` | `String` | Ya | Penjelasan operator trimmed; maksimum 1,000 karakter |
| `approvedBy` | `ObjectId` | Ya | Merujuk `users._id` yang menyetujui |
| `approvedAt` | `Date` | Ya | Waktu persetujuan |
| `source` | `String` | Ya | Jenis provenance trimmed; default `static-html`; maksimum 64 karakter |
| `sourceVersion` | `String` | Ya | Label sumber/versi trimmed; maksimum 100 karakter |
| `createdAt` | `Date` | Ya | Dikelola server |
| `updatedAt` | `Date` | Ya | Dikelola server |

Index:

| Index | Tipe | Tujuan |
|---|---|---|
| `{ aliasKey: 1 }` | Unik | Satu pemetaan kanonik per nama sumber |
| `{ transformerId: 1 }` | Non-unik | Alias yang menargetkan satu trafo |
| `{ approvedBy: 1 }` | Non-unik | Pencarian audit persetujuan |

Nama kolom API saat ini adalah `aliasKey`, `approvedBy`, `approvedAt`, `source`, dan `sourceVersion`; ini bukan `aliasNameKey` atau `approvedByUserId`.

Tujuh nama HTML yang belum terselesaikan tetap tidak ada hingga operator menyediakan dan menyetujui setiap pemetaan. Lihat [panduan migrasi](migration.md#34-pengukuran-html-dan-alias).

## 13. Ringkasan index dan konsistensi

| Koleksi | Batasan unik | TTL | Index penting lainnya |
|---|---|---|---|
| `users` | `adminId`, `username`, `email` opsional | Tidak ada | `isActive` |
| `sessions` | `tokenHash` | `expiresAt` | `userId` |
| `transformers` | `nameKey` (`transformer_name_key_unique`) | Tidak ada | `location` 2dsphere sparse, `feeder` |
| `measurements` | `(transformerId, period)` | Tidak ada | `measurementDate` sparse |
| `customers` | `customerId` | Tidak ada | `name`, `address`, `feeder` |
| `guest_visits` | `syncFingerprint` | Tidak ada | Tidak ada selain kunci unik |
| `import_jobs` | `jobId`, `previewTokenHash` | `expiresAt` | Pemilik/riwayat, status, lease |
| `import_job_issues` | Tidak ada | `expiresAt` | Job/baris, job/kode |
| `transformer_aliases` | `aliasKey` | Tidak ada | Trafo dan penyetuju |

Write aplikasi menerjemahkan error kunci duplikat MongoDB menjadi respons `409 DUPLICATE_RESOURCE` yang terdokumentasi. Pelanggaran index unik tidak pernah di-bypass oleh aturan “last write wins” tingkat aplikasi.

## 14. Invarian migrasi

1. Migrasi trafo menggunakan `nameKey` kanonik sebagai kunci upsert-nya dan membuat 1,238 catatan kanonik dari CSV yang disediakan setelah validasi.
2. Migrasi pelanggan menggunakan `customerId` sebagai kunci upsert-nya dan membuat 68,742 catatan kanonik setelah rekonsiliasi CSV/XLSX lengkap.
3. ID pelanggan adalah string; daya mentah disimpan di `powerRaw` dan diekspos sebagai `power`; `powerVa` adalah bilangan bulat nonnegatif yang diskalakan dengan benar.
4. Sumber HTML berisi 53 nama trafo dan 106 objek periode. Empat puluh enam nama yang terselesaikan menghasilkan 92 catatan periode memenuhi syarat; tujuh nama yang belum terselesaikan menghasilkan 14 catatan periode tanpa penyelesaian.
5. Hanya catatan periode yang memenuhi syarat yang di-upsert, dengan satu dokumen per trafo dan periode.
6. Setiap migrasi mampu dry-run, sadar encoding, tervalidasi skema, idempoten, dan melaporkan mismatch.
7. `.temp/sigap/` tetap read-only. Rollback memulihkan snapshot database dan tidak pernah memodifikasi atau menghapus file sumber yang disediakan.