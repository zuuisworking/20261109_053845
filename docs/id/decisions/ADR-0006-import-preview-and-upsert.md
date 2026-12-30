# ADR-0006: Preview Impor Persisten dan Upsert Tervalidasi

> Terjemahan bahasa Indonesia dari [ADR-0006: Persisted Import Preview and Validated Upsert](../../decisions/ADR-0006-import-preview-and-upsert.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 27 November 2026. Eksekusi impor produksi dan persetujuan rilis tetap menjadi keputusan operasional terpisah.

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27.

## Konteks

Impor trafo/pelanggan dapat mengubah ribuan catatan kanonik. Baseline Phase 0 menyimpan status preview di memori proses, hanya membandingkan sampel ID pelanggan, dapat mengarang default tarif/daya, dan tidak menjamin bahwa byte yang di-commit adalah byte yang ditinjau.

Format sumber memerlukan penanganan strict:

- CSV trafo kanonik adalah UTF-8 dengan BOM, berdelimiter titik koma, dan menggunakan koordinat WKT;
- CSV pelanggan kanonik kompatibel CP1252, berdelimiter titik koma, menggunakan quoting RFC 4180, dan memiliki notasi ribuan Indonesia pada nilai daya;
- XLSX pelanggan adalah representasi setara dari populasi 68,742 baris yang sama dan merupakan cross-check, bukan populasi kedua.

## Keputusan

### 1. Alur kerja dua tahap, otoritatif di server

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as SPA
    participant API as API Impor
    participant Parser as Parser/validator
    participant Job as import_jobs / issues
    participant Stage as Staging GridFS
    participant DB as Koleksi kanonik

    Admin->>SPA: Unggah file trafo/pelanggan
    SPA->>API: POST /imports/preview
    API->>Parser: Decode, parse, validasi, bandingkan setiap baris
    Parser->>DB: Baca kandidat kunci bisnis
    DB-->>Parser: Catatan kanonik saat ini
    Parser->>Job: Persist ringkasan, issues, hash sumber, pemilik, kedaluwarsa
    Parser->>Stage: Simpan artefak sumber dan diff
    API-->>SPA: 201 ringkasan + token preview sekali pakai
    Admin->>SPA: Tinjau baris insert/update/unchanged/rejected
    SPA->>API: POST /imports/commit dengan ID job dan token
    API->>Job: Verifikasi pemilik, token, kedaluwarsa, status, hash sumber
    API->>Parser: Periksa ulang sumber dan diff yang disetujui
    API->>DB: Upsert idempoten terbatas
    DB-->>API: Jumlah
    API->>Job: Simpan hasil commit
    API-->>SPA: 200 ringkasan commit
```

1. `POST /imports/preview` mem-parse dan memvalidasi sumber lengkap dan menghitung diff penuh terhadap koleksi kanonik.
2. Respons membedakan baris total, valid, insert, update, unchanged, dan rejected serta melaporkan masalah tingkat kolom.
3. Preview dipersisten di `import_jobs`; token preview mentah dikembalikan sekali dan hanya hash SHA-256-nya yang disimpan.
4. Sumber yang ditinjau dan laporan diff disimpan di bucket GridFS `import_staging` dan diikat ke job dengan SHA-256.
5. `POST /imports/commit` memerlukan ID job dan token preview serta memeriksa ulang pemilik terautentikasi, kedaluwarsa, status job, dan hash sumber yang di-stage.
6. Commit hanya menulis baris insert/update yang tervalidasi. Baris unchanged diperiksa ulang dan dilewati tanpa write. Baris yang ditolak tidak ditulis.
7. Operasi ini hanya upsert. Ini tidak pernah menghapus catatan kanonik.
8. Commit berulang untuk job yang sama yang berhasil mengembalikan hasil tersimpan dan tidak menerapkan baris dua kali.
9. Target yang berubah setelah preview mengembalikan `409 IMPORT_TARGET_CONFLICT` dan memerlukan preview baru.
10. Baris/issues terikat pemilik; `superadmin` boleh memeriksa job lain, tetapi commit tetap terikat ke pemilik asli.

### 2. Aturan format sumber dan kanonikasi

1. Delimiter kanonik adalah titik koma (`;`). Delimiter yang berbeda atau ambigu ditolak alih-alih ditebak.
2. Decoding CSV trafo adalah UTF-8 dengan BOM. Decoding CSV pelanggan sadar CP1252 dan tidak boleh diam-diam mengganti byte yang tidak valid.
3. Parsing CSV mengikuti semantik RFC 4180, termasuk delimiter berkutip dan kolom multi-baris.
4. Parsing XLSX menggunakan ExcelJS. Dependensi `xlsx@0.18.5` yang rentan dari Phase 0 bukan bagian dari jalur impor saat ini.
5. Migrasi ground-truth kanonik memeriksa kesetaraan CSV/XLSX pelanggan untuk setiap baris dan kolom setelah normalisasi encoding/tipe yang dideklarasikan. Perbedaan memblokir migrasi. Impor runtime ad hoc hanya memvalidasi file yang dipilih operator.
6. ID pelanggan tetap string 12 digit.
7. Daya pelanggan mempertahankan teks sumber di `powerRaw` dan menurunkan nilai VA integer yang diskalakan dengan benar. Daya yang hilang atau ambigu tetap null dan ditolak/dilaporkan, tidak pernah diberi default.
8. Pencocokan trafo menggunakan `nameKey` kanonik; pencocokan pelanggan menggunakan `customerId` unik.
9. Kapasitas, tarif, feeder, tanggal, waktu, alias, dan nilai sumber lain yang hilang tetap null kecuali pemetaan operator eksplisit disediakan.
10. Nilai sumber seperti formula ditangani sesuai kebijakan keamanan spreadsheet tanpa mengarang nilai bisnis.

### 3. Siklus hidup ImportJob

- Job preview memiliki kedaluwarsa 24 jam.
- `import_jobs.expiresAt` dan `import_job_issues.expiresAt` memiliki index TTL MongoDB dengan `expireAfterSeconds: 0`.
- Service memeriksa kedaluwarsa sebelum menerima commit; pembersihan TTL asinkron bukan pemeriksaan otorisasi.
- Scheduler pembersihan menghapus artefak sumber/diff yang di-stage dan issues terkait serta mencegah commit yang terlambat.
- Job yang sedang commit memegang lease 15 menit yang dapat diperbarui. Coba ulang dapat mengambil alih job setelah lease kedaluwarsa; baris yang sudah diterapkan oleh job yang sama dikenali dan tidak ditulis dua kali.
- Commit menggunakan ukuran batch database 1,000.
- Status adalah salah satu dari `previewed`, `committing`, `committed`, `failed`, atau `expired`.
- ID aktor disimpan bersama job. User lain tidak dapat meng-commit-nya.
- 100 issues pertama dikembalikan inline; issues lengkap tersedia melalui endpoint issues berpaginasi.

### 4. Provenance

Catatan trafo/pelanggan yang di-commit membawa:

- `source: "operator_import"`;
- `sourceFile`;
- `sourceRow`; dan
- `sourceMetadata.importJobId`.

Impor adalah upsert dan tidak menghapus catatan atau menulis ulang `.temp/sigap/`.

### 5. Hubungan dengan migrasi ground-truth

Migrasi ground-truth menggunakan skrip terkontrol terpisah untuk rekonsiliasi trafo/pelanggan/HTML, dengan kunci kanonik dan aturan pelestarian null yang sama. Sumber HTML berisi 53 nama/106 objek periode: 46 nama menghasilkan 92 catatan periode memenuhi syarat dan 7 nama meninggalkan 14 catatan periode tanpa penyelesaian hingga alias yang disetujui ada. Migrasi tidak mengklaim mengimpor populasi sumber modal unggah runtime.

## Konsekuensi

### Positif

- Operator melihat diff lengkap tingkat kolom sebelum data kanonik berubah.
- Sumber yang di-commit terikat secara kriptografis ke preview yang ditinjau.
- Alur kerja bertahan terhadap restart/routing multi-instance dan tidak bergantung pada status cache di memori.
- Setiap baris pelanggan diperiksa, menghilangkan celah 500-ID pertama.
- Commit duplikat dan migrasi berulang bersifat idempoten.
- Perbedaan CSV/XLSX pelanggan menjadi pemblokir yang terlihat alih-alih write yang bergantung urutan.

### Negatif dan operasional

- Langkah unggah/penyimpanan kedua, catatan job, koleksi issues, scheduler pembersihan, dan kapasitas staging diperlukan.
- Preview bisa lebih lama untuk 68,742 baris karena semua baris dibandingkan.
- API client harus mempertahankan token sekali pakai dan ID job hingga commit/kedaluwarsa.
- Kesetaraan strict berarti perbedaan tipe/format XLSX yang tampak tidak berbahaya dapat memblokir job.
- Sumber yang di-stage harus dilindungi sebagai PII pelanggan dan dihapus saat kedaluwarsa.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Unggah dan tulis langsung | Tidak memberikan diff pra-tulis yang andal dan meningkatkan risiko korupsi/timpa. |
| Preview hanya di memori proses | Hilang saat restart/routing multi-instance dan tidak terikat secara otoritatif ke sumber/user. |
| Menandatangani semua baris preview ke satu token klien | Ukuran token tumbuh mengikuti populasi. |
| Hanya bandingkan N ID pelanggan pertama | Meninggalkan sebagian besar populasi tanpa pemeriksaan. |
| Menerapkan nilai tarif/daya/kapasitas default | Mengarang fakta sumber. |
| Memperlakukan CSV dan XLSX sebagai populasi independen | Menciptakan ID pelanggan duplikat dan konflik yang bergantung urutan. |
| Commit file yang diunggah ulang tanpa hash sumber | Byte yang di-commit mungkin berbeda dari byte yang ditinjau. |
| Memperlakukan impor sebagai delete-and-replace | Impor parsial/gagal dapat menghancurkan catatan valid. |
| Buat trafo otomatis untuk nama yang tidak cocok | Mengubah label sumber menjadi catatan master yang tidak disetujui. |
| Mempertahankan parser workbook yang diketahui rentan | Tidak menyelesaikan temuan dependensi Phase 0. |

## Dokumen terkait

- [Skema yang diimplementasikan](../database/schema.md#10-importjobs)
- [Kontrak API](../api/overview.md#11-impor)
- [Arsitektur backend](../architecture/backend.md#9-pemrosesan-impor)
- [ADR-0003](ADR-0003-mongodb-data-modeling.md)