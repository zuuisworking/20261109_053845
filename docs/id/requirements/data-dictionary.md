# Kamus Data Kanonik — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Canonical Data Dictionary — SIGAP ULP Labuhan](../../requirements/data-dictionary.md).

Kamus ini memetakan sumber-sumber yang disediakan dan input runtime ke representasi kanonik. `.temp/sigap/` adalah ground truth read-only dan tidak pernah diubah oleh runtime, migrasi, test, maupun deployment.

Kontrak field/index lengkap bersifat normatif dalam [skema yang diimplementasikan](../database/schema.md). Field respons API bersifat normatif dalam [kontrak REST API](../api/overview.md).

## 1. Profil sumber terverifikasi

| Sumber | Profil terverifikasi | Otoritas |
|---|---|---|
| `Manajemen Trafo (SupaBase).csv` | UTF-8 dengan BOM; titik koma; CRLF; 1,238 baris data | Induk trafo |
| `Data Pelanggan (SupaBase).csv` | Kompatibel CP1252; titik koma; CRLF; 68,742 baris data | Jalur impor kanonik pelanggan |
| `Data Pelanggan.xlsx` | 68,742 catatan ekuivalen; daya numerik cocok setelah normalisasi yang dideklarasikan | Cross-check pelanggan |
| `SIGAP ULP LABUHAN.html` | 53 nama trafo yang berisi 106 objek periode | Sumber pengukuran dan referensi UI |

Sumber pengukuran berisi **53 nama trafo**, bukan 53 catatan pengukuran independen. Empat puluh enam nama direkonsiliasi ke ID trafo kanonik dan menghasilkan 92 catatan periode yang eligible; tujuh nama unresolved menghasilkan 14 catatan periode unresolved.

## 2. Trafo

| Input sumber/runtime | Field penyimpanan | Tipe | Nullable | Validasi/transformation | Otoritas |
|---|---|---|---|---|---|
| `nama_trafo` / nama operator | `name` | String | Tidak | Trim + Unicode NFC; maksimum 200 karakter | CSV trafo / operator |
| Diturunkan dari `name` | `nameKey` | String | Tidak | NFC + trim + Unicode full case folding; unik; maksimum 600 karakter setelah ekspansi case | CSV trafo / operator |
| `penyulang` / feeder operator | `feeder` | String | Ya | Trim; tanpa default; maksimum 200 karakter | CSV trafo / operator |
| `kapasitas` / label operator | `capacity` | String | Ya | Mempertahankan satu label; label gabungan (compound) tetap raw; maksimum 200 karakter | CSV trafo / operator |
| Satu nilai kVA numerik yang tidak ambigu | `capacityKva` | Number | Ya | Finite, positif secara ketat, dan maksimal 1,000,000 kVA; null untuk label compound/ambigu | CSV trafo / pemetaan operator yang disetujui |
| brand operator | `brand` | String | Ya | Trim; tanpa default | Operator |
| grounding operator | `grounding` | String | Ya | Trim; tanpa default | Operator |
| `titik_koordinat` / titik operator | `location` | GeoJSON `Point` | Ya | Koordinat tepat `[longitude, latitude]`; keduanya finite dan valid | CSV trafo / operator |
| Teks sumber koordinat | `rawCoordinates` | String | Ya | Mempertahankan teks sumber yang sudah di-trim; ketika location ada, harus terurai ke pasangan yang sama | CSV trafo / operator |
| Jenis provenance | `source` | String | Ya | Sudah di-trim; tanpa enum di model saat ini | Runtime |
| File/baris provenance | `sourceFile`, `sourceRow` | String, Number | Ya | File maksimum 255 karakter; baris bersifat one-based | Runtime |
| Provenance terstruktur | `sourceMetadata` | Mixed | Ya | Misalnya `importJobId` | Runtime |
| Metadata foto terunggah | `imageMetadata` | Object | Ya | `path` (relatif, `transformers/…`), `filename`, `originalName`, `mimeType` (`image/jpeg`, `image/png`, `image/webp`), `size` (≤ 5 MiB), `uploadedAt` | Unggahan operator |

### Aturan identitas dan koordinat

- Identitas tampilan: `name` = trim + NFC.
- Identitas bisnis: `nameKey` = NFC + trim + Unicode full case folding.
- Unique index kanonik: `transformer_name_key_unique` pada `{nameKey: 1}`.
- CLI migrasi eksak: `npm run migrate:transformer-name-keys` (dry-run secara default; `--apply` dan `--report` didukung).
- Kode error startup: `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED` dan `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`.
- CSV kanonik menggunakan urutan longitude-first. Hanya adapter khusus HTML yang mengonversi representasi latitude-first milik HTML.
- Envelope koordinat yang diaudit: longitude `98.631590–98.731016`, latitude `3.639622–3.735425`.

## 3. Pengukuran

| Input sumber/runtime | Field penyimpanan | Tipe | Nullable | Validasi/transformation | Otoritas |
|---|---|---|---|---|---|
| Relasi trafo | `transformerId` | ObjectId | Tidak | Trafo kanonik yang sudah ada | Runtime / rekonsiliasi HTML |
| Periode | `period` | String | Tidak | Enum `wbp`, `lwbp` | HTML / operator |
| `tegangan.r/s/t` | `voltage.r/s/t` | Number | Ya | 0–500 V ketika ada; null yang dimigrasi tetap null | HTML / operator |
| `incoming.r/s/t/n` | `incoming.r/s/t/n` | Number | Ya | 0–100,000 A ketika ada; null yang dimigrasi tetap null | HTML / operator |
| `jurusan` | `branches` | Array of Object | Ya | Tulisan API manual menggunakan `[]` ketika dilewati; tanpa branch sintetis | HTML / operator |
| Nama branch | `branches[].name` | String | Ya | Trim ketika ada; maksimum 300 karakter | HTML / operator |
| Arus branch | `branches[].r/s/t/n` | Number | Ya | 0–100,000 A ketika ada | HTML / operator |
| Proteksi branch | `branches[].fuse` | String | Ya | Tanpa default; maksimum 300 karakter | HTML / operator |
| Catatan branch | `branches[].note` | String | Ya | Tanpa default; maksimum 300 karakter | HTML / operator |
| `updatedAt` | `measurementDate` | Date | Ya | `YYYY-MM-DD` di batas API; null HTML tetap null | HTML / operator |
| `updatedTime` | `measurementTime` | String | Ya | `HH:mm`; null HTML tetap null | HTML / operator |
| Jenis provenance | `source` | String | Tidak | Enum `html_snapshot`, `operator_import`, `manual` | Runtime |
| Key catatan sumber | `sourceRecordKey` | String | Ya | Maksimum 300 karakter; dihapus oleh penggantian manual | Runtime |

Constraint unik: `{transformerId: 1, period: 1}`. Koleksi ini menyimpan satu dokumen periode terkini per trafo/periode. Ini bukan penyimpan riwayat pengukuran.

Representasi API mengekspos `id` dan `transformerId` berupa string, bukan `_id` MongoDB.

## 4. Pelanggan

| Input sumber/runtime | Field penyimpanan | Field API | Tipe | Nullable | Validasi/transformation | Otoritas |
|---|---|---|---|---|---|---|
| `id_pelanggan` / `IDPEL` | `customerId` | `customerId` | String | Tidak | Tepat 12 digit ASCII; mempertahankan leading zeros; unik | CSV pelanggan / operator |
| `nama` / `NAMA` | `name` | `name` | String | Tidak | Trim; tidak kosong; tidak unik; maksimum 300 karakter | CSV pelanggan / operator |
| `tarif` / `TARIF` | `tariff` | `tariff` | String | Ya | Trim; tanpa default tariff; maksimum 100 karakter | CSV pelanggan / operator |
| Diturunkan dari `tarif` / operator | `jenis` | `jenis` | String | Ya | Enum `Prabayar`/`Pascabayar`; tariff yang berakhiran `T` adalah `Prabayar`, selain itu `Pascabayar`; nilai operator/impor eksplisit yang menang | Runtime / operator |
| `daya` / `DAYA` | `powerRaw` | `power` | String | Ya | Mempertahankan representasi sumber; maksimum 100 karakter | CSV pelanggan / operator |
| `daya` / `DAYA` | `powerVa` | `powerVa` | Number | Ya | VA safe-integer nonnegatif; `1.300` → `1300`, `900` → `900` | CSV pelanggan / operator |
| `alamat` / `ALAMAT` | `address` | `address` | String | Ya | Trim; menghapus blok `RT/RW` di akhir dan penanda nomor rumah di akhir (`NO` + angka); mempertahankan titik koma/tanda baca internal dan nomor jalan/blok; maksimum 1,000 karakter | CSV pelanggan / operator |
| Feeder operator | `feeder` | `feeder` | String | Ya | Trim; tanpa default | Operator |
| Status operator | `status` | `status` | String | Ya | Trim; tanpa default | Operator |
| Jenis provenance | `source` | `source` | String | Ya | Sudah di-trim; tanpa enum di model saat ini | Runtime |
| File/baris provenance | `sourceFile`, `sourceRow` | Sama | String, Number | Ya | File maksimum 255 karakter; baris bersifat one-based | Runtime |
| Provenance terstruktur | `sourceMetadata` | `sourceMetadata` | Mixed | Ya | Misalnya `importJobId` | Runtime |

`powerRaw` adalah nama penyimpanan dan `power` adalah alias Mongoose/representasi API-nya. API tidak mengekspos field bernama `powerRaw`.

Alamat pelanggan di-trim dan blok `RT/RW` lengkap di akhir dihapus sebelum dipersistenkan, diikuti penghapusan penanda nomor rumah di akhir (sebuah `NO` yang berdiri sendiri dan angka nomor rumah apa pun setelahnya). Nomor jalan, blok, dan lingkungan yang tidak dikenalkan oleh `NO` dipertahankan. Sumber CSV/XLSX yang dilindungi tetap tidak berubah, dan aturan yang sama berlaku untuk pembuatan/update operator, impor, migrasi kanonik, dan migrasi alamat catatan-yang-sudah-ada yang eksplisit.

Kategori `jenis` pelanggan (`Prabayar`/`Pascabayar`) disimpan secara eksplisit dan menggerakkan tab kategori **Daftar Pelanggan**. Kategori ini diturunkan dari tariff ketika tidak disediakan (tariff berakhiran `T` → `Prabayar`), dan populasi yang sudah ada di-backfill oleh `migrate:customer-categories` dari sumber pascabayar plus penurunan tariff.

Nilai `feeder` pelanggan yang opsional juga diterima oleh jalur impor. Header sumber yang
dikenali adalah `penyulang`, `feeder`, `feeder_name`, `kode_penyulang`, dan
`id_penyulang`. Nilainya ikut serta dalam perbandingan preview dan ditulis saat
commit. File tanpa kolom tersebut membiarkan `feeder` pelanggan yang sudah ada
tidak berubah. `feeder` tetap ada di database, API, dan ekspor, tetapi tidak lagi
ditampilkan sebagai kolom di tabel **Data Pelanggan**.

CSV dan XLSX harus rekonsiliasi untuk seluruh 68,742 baris setelah normalisasi encoding/tipe yang dideklarasikan. Daya yang hilang atau ambigu tidak menjadi nol.

## 5. Kunjungan tamu

Kontrak payload Google Apps Script sudah diimplementasikan di repository ini dan
dijelaskan dalam [panduan integrasi Apps Script](../../../integrations/google-apps-script/README.md).
Branch list mengembalikan JSON array level atas dan memerlukan
`GOOGLE_FORM_LIST_TOKEN` yang independen; branch gambar memerlukan
`GOOGLE_FORM_IMAGE_RELAY_TOKEN` terpisah. Deployment terproteksi telah dipublikasikan dan satu
foto sintetis nyata telah direlay dan disimpan secara end to end; provisioning secret
produksi, rotasi, dan persetujuan tetap menjadi gate rilis milik operator.

| Input sumber/runtime | Field penyimpanan/API | Tipe | Nullable | Validasi/transformation |
|---|---|---|---|---|
| Identifier upstream | `sourceRecordId` | String | Ya | Sudah di-trim ketika disediakan; dibatasi oleh kontrak payload |
| Teks timestamp sumber | `timestampRaw` | String | Ya | Mempertahankan teks upstream yang terbatas (bounded) |
| Timestamp sumber yang dapat di-parse | `timestamp` | Date | Ya | Di-parse secara independen; tidak pernah menyalin `syncedAt` |
| `Nama Tamu` / `nama` | `guestName` | String | Tidak | Trim; tidak kosong; maksimum 200 karakter |
| `Nama Petugas` / `nama_petugas` | `officerName` | String | Ya | Trim; opsional untuk respons legacy; maksimum 200 karakter |
| `No HP` / `hp` | `phone` | String | Tidak | Mempertahankan teks; 9–15 digit setelah menghapus bukan-digit |
| `ID Pelanggan` | `customerId` | String | Ya | Tidak pernah mengarang; referensi terbatas oleh upstream |
| `Keperluan` | `purpose` | String | Tidak | Trim; tidak kosong; maksimum 1,000 karakter |
| Jenis provenance | `source` | String | Tidak | Enum `google_form`, `manual` |
| Waktu sinkronisasi | `syncedAt` | Date | Ya di model | Disetel oleh layanan sinkronisasi; berbeda dari waktu kunjungan |
| Key idempotensi kanonik | `syncFingerprint` | String | Tidak | SHA-256 versi 2; unik; tidak pernah diturunkan dari field foto |
| Status foto upstream | `imageStatus` | String | Tidak | Enum `none`, `available`, `failed` (agregat lintas foto); default model `none` |
| Foto tersimpan | `images` | Array | Tidak | Satu entri per foto terunggah (pertanyaan Form mengizinkan beberapa file); default `[]`. Setiap entri: `path` (relatif, `guests/…`), `filename`, `originalName`, `mimeType` (`image/jpeg`, `image/png`, `image/webp`), `size` (≤ 5 MiB), `uploadedAt`, dan `sourceFileId` internal (file id Drive; tidak pernah diekspos oleh API) |
| Kode kegagalan foto | `imageErrorCode` | String | Ya | Kode huruf besar yang stabil, misalnya `IMAGE_RELAY_TIMEOUT` atau `IMAGE_STORAGE_ERROR`; tidak pernah diekspos oleh API |

Respons daftar tamu mengekspos `id`, `officerName`, `timestamp`, `timestampRaw`, `syncedAt`, `source`, `sourceRecordId`, `hasImage`, `imageCount`, `images` (masing-masing `{ url, name, mimeType, size }`), dan `imageStatus`. Respons ini tidak pernah mengekspos `sourceFileId` internal setiap foto, `imageErrorCode`, token relay, maupun tautan Drive publik.

### Penyimpanan gambar persisten

Foto avatar, trafo, dan tamu berbagi satu layanan penyimpanan. Hanya metadata
yang disimpan di MongoDB; byte-nya berada di volume unggahan persisten.

| Resource | Direktori | Ukuran maksimum | Akses |
|---|---|---|---|
| Avatar | `storage/uploads/avatars` | 2 MiB | User pemilik atau `superadmin` |
| Foto trafo | `storage/uploads/transformers` | 5 MiB | Session terautentikasi mana pun |
| Foto tamu | `storage/uploads/guests` | 5 MiB | `admin` atau `superadmin` |

Setiap path tersimpan relatif terhadap `UPLOAD_DIR`, menggunakan nama file acak yang
dihasilkan server, dan divalidasi terhadap path traversal sebelum di-resolve atau
dihapus.

## 6. User dan session

| Field penyimpanan | Tipe | Nullable | Aturan |
|---|---|---|---|
| `users.adminId` | String | Tidak | Huruf kecil, trim, unik |
| `users.username` | String | Tidak | Trim, unik |
| `users.passwordHash` | String | Tidak | Bcrypt work factor 10 |
| `users.fullName` | String | Ya dalam semantik API | Default model kosong; API mengeluarkan null untuk nilai kosong |
| `users.email` | String | Ya | Huruf kecil ketika ada; unik dan sparse |
| `users.avatar` | String | Ya | URL/path avatar, biasanya terautentikasi |
| `users.avatarMetadata` | Object | Ya | Metadata unggahan tersimpan |
| `users.role` | String | Tidak | Enum `superadmin`, `admin` |
| `users.isActive` | Boolean | Tidak | Default model true |
| `sessions.userId` | ObjectId | Tidak | User yang sudah ada |
| `sessions.tokenHash` | String | Tidak | HMAC-SHA-256 dari raw opaque token, di-key oleh `SESSION_SECRET`; unik |
| `sessions.csrfTokenHash` | String | Tidak | SHA-256 dari token CSRF independen |
| `sessions.expiresAt` | Date | Tidak | Absolute expiry; index TTL |
| `sessions.revokedAt` | Date | Ya | Null selama aktif |

Raw session dan token CSRF tidak pernah disimpan. Model session tidak menyimpan alamat IP, teks user-agent, hash IP, maupun hash user-agent.

## 7. Job impor, issue, dan alias

| Field penyimpanan | Tipe | Nullable | Aturan |
|---|---|---|---|
| `import_jobs.jobId` | String | Tidak | UUID; identifier publik yang unik |
| `import_jobs.previewTokenHash` | String | Tidak | SHA-256; raw token dikembalikan sekali dan tidak pernah disimpan |
| `import_jobs.sourceSha256` | String | Tidak | Mengikat commit ke sumber yang sudah ditinjau |
| `import_jobs.actorUserId` | ObjectId | Tidak | Batas owner |
| `import_jobs.status` | String | Tidak | `previewed`, `committing`, `committed`, `failed`, `expired` |
| `import_jobs.commitLeaseUntil` | Date | Ya | Lease 15 menit yang dapat diperpanjang |
| `import_jobs.expiresAt` | Date | Tidak | Horizon 24 jam; index TTL |
| `import_job_issues.jobId` | ObjectId | Tidak | Job pemilik |
| `import_job_issues.rowNumber` | Number | Tidak | Baris sumber fisik one-based |
| `import_job_issues.code` | String | Tidak | Kode validasi yang stabil |
| `transformer_aliases.aliasName` | String | Tidak | Teks alias sumber yang sudah di-trim |
| `transformer_aliases.aliasKey` | String | Tidak | Key lookup kanonik (Unicode full case folding bersama); unik; maksimum 600 karakter |
| `transformer_aliases.transformerId` | ObjectId | Tidak | Trafo kanonik yang sudah ada |
| `transformer_aliases.reason` | String | Tidak | Penjelasan operator |
| `transformer_aliases.approvedBy` | ObjectId | Tidak | User yang menyetujui |
| `transformer_aliases.approvedAt` | Date | Tidak | Waktu persetujuan |
| `transformer_aliases.source` | String | Tidak | Jenis provenance; default `static-html` |
| `transformer_aliases.sourceVersion` | String | Tidak | Label sumber/versi yang sudah di-trim; maksimum 100 karakter |

API alias saat ini menggunakan `aliasKey`, `approvedBy`, `approvedAt`, `source`, dan `sourceVersion`; API ini tidak menggunakan nama usang `aliasNameKey` atau `approvedByUserId`.

## 8. Aturan global

1. Nilai sumber yang absen tetap `null`; kolom opsional yang absen tidak mengarang nilai bisnis.
2. `createdAt`/`updatedAt` adalah timestamp pemrosesan server dan tidak boleh disajikan sebagai tanggal pengukuran sumber.
3. Keunikan business key ditegakkan oleh unique index MongoDB.
4. API boleh menampilkan label empty-state, tetapi itu tidak boleh mengubah data kanonik menjadi string kosong, nol, atau default yang dikarang.
5. Rincian sumber, transformasi, dan otoritas didefinisikan dalam [ADR-0003](../decisions/ADR-0003-mongodb-data-modeling.md).