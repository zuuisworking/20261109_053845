# ADR-0003: Otoritas Data, Kanonikasi, dan Pemodelan MongoDB

> Terjemahan bahasa Indonesia dari [ADR-0003: Data Authority, Canonicalization, and MongoDB Modeling](../../decisions/ADR-0003-mongodb-data-modeling.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 27 November 2026. Migrasi dan persetujuan populasi produksi tetap menjadi gate rilis yang terbuka.

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27.

## Konteks

Sumber-sumber yang disediakan berisi populasi dan tingkat otoritas yang berbeda:

- CSV trafo berisi 1,238 catatan master trafo kanonik;
- CSV pelanggan berisi 68,742 catatan pelanggan kanonik dan kompatibel CP1252;
- XLSX pelanggan berisi 68,742 catatan pelanggan yang sama sebagai representasi alternatif;
- HTML statis berisi 53 nama trafo dan 106 objek periode; 46 nama cocok secara langsung dan 7 tidak;
- kolom sumber tidak lengkap atau ambigu secara semantik, termasuk feeder/kapasitas yang hilang, label kapasitas multi-nilai, dan tanggal/waktu pengukuran yang tidak ada.

Audit Phase 0 menemukan cacat implementasi yang dapat membelah notasi ribuan Indonesia, mengarang default, menyimpan lintang/bujur dalam urutan yang salah, atau mempertahankan beberapa pengukuran “terkini” untuk satu trafo/periode.

## Keputusan

### 1. Presedensi otoritas

```mermaid
flowchart TD
    S1["File yang disediakan .temp/sigap\nbukti read-only"] --> S2["Parser dan validator\nkhusus per sumber"]
    S2 --> S3["Aturan otoritas"]
    S3 --> T["CSV trafo\nkolom master kanonik"]
    S3 --> C["CSV pelanggan\nimpor pelanggan kanonik"]
    S3 --> X["XLSX pelanggan\nhanya cross-check"]
    S3 --> H["HTML\nhanya sumber pengukuran"]
    T --> D["MongoDB kanonik"]
    C --> D
    H --> R["46 nama terselesaikan\n92 catatan periode memenuhi syarat"]
    R --> D
    H --> U["7 nama tanpa penyelesaian\n14 catatan periode tanpa penyelesaian"]
    X --> Q["Kesetaraan pelanggan\nbaris-per-baris"]
    Q --> D
```

1. `.temp/sigap/` adalah ground truth read-only. Kode runtime dan migrasi tidak pernah memodifikasi, memindahkan, atau menghapusnya.
2. CSV trafo adalah otoritatif untuk nama trafo, feeder, teks kapasitas, dan koordinat.
3. CSV pelanggan adalah jalur impor kanonik. XLSX pelanggan adalah cross-check dan tidak dapat diam-diam menambah, menghapus, atau menimpa baris CSV.
4. HTML hanya otoritatif untuk nilai periode kelistrikan yang berisi. Ini bukan otoritas master trafo.
5. Ketika HTML dan CSV trafo konflik pada trafo yang sama, nilai CSV menang.
6. Nilai sumber otoritatif yang tidak ada adalah `null`. Sistem tidak memberi default padanya.

### 2. Representasi dan identitas trafo kanonik

- Simpan `name` sebagai nilai tampilan trimmed, Unicode-NFC.
- Turunkan `nameKey` dengan NFC + trim + Unicode full case folding; tegakkan `{ nameKey: 1 }` unik sebagai `transformer_name_key_unique`.
- Node.js 22 tidak mengekspos operasi Unicode full-case-fold, jadi implementasi mem-patok paket `unicode-case-folding` berlisensi MIT yang cakupannya sempit. Kunci milik server ini mengizinkan hingga 600 karakter karena full folding dapat memperluas nama tampilan 200 karakter.
- Jaga `nameKey` tetap sinkron melalui hook model create/update/replace/bulk-write.
- Simpan `feeder`, `capacity`, `brand`, dan `grounding` sebagai string yang masing-masing nullable.
- Simpan `capacityKva` sebagai bilangan positif nullable yang tidak lebih dari 1,000,000 kVA. Isi hanya untuk satu nilai numerik yang tidak ambigu atau pemetaan operator eksplisit. Label seperti `500/300/865 kVA` tetap mentah dengan `capacityKva: null` hingga ditinjau.
- Simpan `location` sebagai GeoJSON `Point` dengan koordinat tepat `[longitude, latitude]` dan index `2dsphere` sparse.
- Pertahankan `rawCoordinates` untuk audit.
- Jangan membalik koordinat CSV kanonik. Hanya adapter khusus HTML yang tahu bahwa representasi HTML berprioritas lintang.

Startup produksi gagal secara fail-closed hingga identitas setiap trafo kanonik dan terindeks unik:

| Kondisi | Kode error | Perilaku |
|---|---|---|
| `nameKey` hilang/tidak cocok | `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED` | Jangan terima traffic; jalankan backfill yang disetujui |
| Kunci kanonik duplikat | `TRANSFORMER_IDENTITY_DUPLICATE_KEYS` | Batalkan; jangan merge/hapus catatan |
| Index name-key konflik | `TRANSFORMER_NAME_KEY_INDEX_CONFLICT` / `TRANSFORMER_NAME_KEY_INDEX_INVALID` | Diperlukan tinjauan index manual |

CLI tepatnya adalah `npm run migrate:transformer-name-keys` (dry-run secara default; mendukung `--apply` dan `--report`).

### 3. Representasi pelanggan kanonik

- Simpan `customerId` sebagai string yang berisi tepat 12 digit ASCII; pertahankan nol di depan.
- Simpan `name` sebagai string wajib, tidak unik, trimmed, maksimum 300 karakter.
- Simpan `tariff`, daya mentah, daya numerik, dan `address` sebagai masing-masing nullable, dengan panjang maksimum defensif 100, 100, dan 1,000 karakter untuk kolom string.
- Simpan teks daya mentah di `powerRaw`; `power` adalah alias kompatibilitas Mongoose. API mengekspos teks mentah sebagai `power` dan nilai turunan sebagai `powerVa`.
- Turunkan `powerVa` sebagai bilangan bulat nonnegatif menggunakan aturan ribuan Indonesia eksplisit. Daya yang hilang adalah `null`, tidak pernah nol.
- Pertahankan titik koma internal dan tanda baca di kolom alamat berkutip.
- Tegakkan `{ customerId: 1 }` unik dan gunakan index untuk pencarian nama/alamat/feeder.

### 4. Representasi pengukuran kanonik

- Simpan pengukuran WBP dan LWBP terkini sebagai dokumen terpisah.
- Tegakkan `{ transformerId: 1, period: 1 }` unik, sehingga paling banyak satu pengukuran terkini ada untuk setiap trafo/periode.
- Jaga `measurementDate` dan `measurementTime` nullable dan pertahankan ketiadaan sumber. `createdAt`/`updatedAt` adalah timestamp pemrosesan server, bukan pengganti waktu pengukuran sumber.
- Jaga nilai `voltage`, `incoming`, dan branch nullable jika sumber migrasi tidak memilikinya. Write langsung dan impor menggunakan batas operasional finite yang sama: tegangan hingga 500 V dan arus hingga 100,000 A; analisis turunan non-finite gagal secara fail-closed.
- Jangan menyimpan riwayat pengukuran di bawah koleksi ini. Kebutuhan riwayat di masa depan memerlukan model dan kebijakan retensi terpisah yang disetujui.

### 5. Rekonsiliasi HTML

- Ekstrak 53 nama trafo dan 106 objek periode selama migrasi.
- Rekonsiliasi tepat 46 nama bersama ke ID trafo kanonik dan upsert 92 pengukuran trafo/periode yang memenuhi syarat.
- Jangan membuat trafo untuk nama yang hanya ada di HTML.
- Jangan melampirkan, mengarang, atau diam-diam membuang 7 nama/14 catatan periode yang belum terselesaikan. Perlukan alias eksplisit yang disetujui operator terlebih dahulu:

  - `ML Pancing 1 6`
  - `ML Pancing V 1`
  - `ML Pancing V 2`
  - `ML Pancing V 3`
  - `ML Pancing V 4`
  - `ML.592`
  - `PDAM TIRTANADI`

### 6. Provenance, alias, dan aturan mutasi

- Catatan kanonik mengidentifikasi jenis sumber dan, jika berlaku, nama file/baris sumber atau kunci catatan sumber.
- Edit runtime membuat/memperbarui catatan kanonik tetapi tidak menulis ulang `.temp/sigap/`.
- Migrasi dan impor mampu dry-run, sadar encoding, tervalidasi skema, idempoten, melaporkan progres, dan melaporkan mismatch.
- Index unik MongoDB adalah pertahanan akhir untuk semua kunci bisnis kanonik.
- Catatan alias menggunakan `aliasName`, `aliasKey` unik, `transformerId`, `reason`, `approvedBy`, `approvedAt`, `source`, dan `sourceVersion`.
- `aliasKey` milik server dan diturunkan dari `aliasName` melalui jalur Unicode full case-folding bersama yang sama seperti `nameKey` (bukan lowercasing sensitif locale), dengan batas 600 karakter setelah ekspansi case; write alias hanya menerima nama tampilan, trafo target, alasan persetujuan, dan revisi sumber opsional.
- Provenance impor operator adalah `source: "operator_import"`, file/baris sumber, dan `sourceMetadata.importJobId`.

## Konsekuensi

### Positif

- Konflik trafo/pelanggan memiliki hasil yang deterministik.
- Ketidaklengkapan sumber tetap terlihat alih-alih tersembunyi di balik default.
- Hasil rekonsiliasi 53 nama/106 periode dapat diulang dan diaudit.
- Index unik dan kunci stabil membuat migrasi/impor idempoten.
- ID pelanggan dan nilai daya mempertahankan representasi dan presisi yang disediakan.
- Urutan GeoJSON konsisten di seluruh migrasi, API, MongoDB, dan Leaflet.

### Negatif dan operasional

- Kolom kapasitas/tarif/daya/tanggal nullable memerlukan analisis dan filter yang sadar-null.
- Kesetaraan CSV/XLSX pelanggan memerlukan rekonsiliasi tingkat baris yang lengkap.
- Tujuh nama/14 catatan periode yang belum terselesaikan tidak dapat dimigrasikan hingga alias disetujui.
- Pengukuran terkini menimpa dokumen periode sebelumnya; analisis historis tidak tersedia di bawah model ini.
- Lebih banyak kolom provenance dan validator strict meningkatkan kompleksitas skema/migrasi.
- Unicode full case folding menambah satu dependensi runtime kecil yang dipatok dan memerlukan maksimum yang lebih panjang untuk kunci turunan.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Memperlakukan HTML sebagai populasi master trafo | Hanya berisi 53 nama lama/berdivergen dan konflik dengan CSV kanonik 1,238 catatan. |
| Biarkan baris pelanggan CSV dan XLSX menyatu menurut urutan update | File-file tersebut adalah representasi setara dari satu populasi. |
| Memberi default nilai yang hilang ke 100 kVA, 220 V, tarif, atau nol VA | Mengarang fakta dan dapat mengubah hasil analisis. |
| Normalisasi dan buang semua teks asli | Kehilangan auditabilitas dan menyulitkan pembuktian kesetaraan. |
| Fuzzy-match otomatis tujuh nama HTML-saja | Kecocokan yang masuk akal bukan otoritas eksplisit. |
| Menyimpan lintang terlebih dahulu karena HTML menggunakannya | Melanggar urutan GeoJSON/MongoDB bujur-first. |
| Izinkan beberapa pengukuran terkini per trafo/periode | Membuat “terbaru” menjadi ambigu. |
| Simpan riwayat pengukuran di koleksi yang sama dengan kunci unik terkini | Model siklus hidupnya konflik. |

## Dokumen terkait

- [Skema yang diimplementasikan](../database/schema.md)
- [Strategi migrasi data](../database/migration.md)
- [Rencana implementasi](../implementation-plan.md#4-strategi-migrasi-data)
- [Audit Phase 0](../audit/phase-0-audit.md)