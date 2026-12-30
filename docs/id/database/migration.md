# Strategi Migrasi Data yang Telah Diimplementasikan — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented Data Migration Strategy — SIGAP ULP Labuhan](../../database/migration.md).

**Status:** Implementasi migrasi repository dan bukti latihan terisolasi per 27 November 2026. Prosedur di bawah ini telah diimplementasikan; migrasi produksi itu sendiri tetap belum disetujui dan belum dilakukan oleh pekerjaan dokumentasi ini.

**Status rilis:** **NO-GO** hingga dry run yang menargetkan produksi ditinjau/disetujui, identitas trafo kanonik dan terindeks unik, serta tujuh nama yang belum terselesaikan diselesaikan atau diecualikan secara eksplisit.

**Kontrak:** [skema yang diimplementasikan](schema.md), [keputusan impor](../decisions/ADR-0006-import-preview-and-upsert.md), [keputusan otoritas data](../decisions/ADR-0003-mongodb-data-modeling.md), [rencana implementasi](../implementation-plan.md#4-strategi-migrasi-data).

## 1. Batas sumber dan profil terverifikasi

`.temp/sigap/` adalah ground truth read-only. Kode migrasi membacanya atau menggunakan salinan yang dikelola terpisah; ia tidak pernah menulis, memindahkan, mengganti nama, atau menghapus file yang disediakan. Keluaran laporan ditolak ketika path-nya berada di dalam `.temp/`.

| Sumber | Profil terverifikasi | Peran |
|---|---|---|
| `Manajemen Trafo (SupaBase).csv` | UTF-8 dengan BOM; titik koma; CRLF; 1,238 baris data | Master trafo kanonik |
| `Data Pelanggan (SupaBase).csv` | Kompatibel CP1252; titik koma; CRLF; 68,742 baris data | Jalur impor pelanggan kanonik |
| `Data Pelanggan.xlsx` | 68,742 catatan setara; daya numerik cocok setelah normalisasi yang dideklarasikan | Cross-check pelanggan |
| `SIGAP ULP LABUHAN.html` | 53 nama trafo; satu objek WBP dan satu objek LWBP per nama = 106 objek periode; tanggal/waktu sumber null | Sumber pengukuran dan terminologi UI |

HTML tersebut memuat **53 nama trafo**, bukan 53 catatan pengukuran independen. Kode migrasi mempertahankan konstanta historis `EXPECTED_SNAPSHOT_ROWS = 53`, tetapi makna kanoniknya adalah jumlah nama trafo sumber.

## 2. Alur migrasi yang diimplementasikan

```mermaid
flowchart TD
    S1["Sumber yang disediakan, read-only"] --> S2["Dry run khusus per sumber"]
    S2 --> T0["Tahap trafo\nbaris sumber diharapkan: 1,238"]
    T0 --> T1["Validasi UTF-8 BOM, CSV titik koma,\nkeunikan nama, nullability, WKT"]
    T1 --> T2["Tahap upsert trafo berdasarkan nameKey"]

    S2 --> C0["Tahap CSV pelanggan\nbaris sumber diharapkan: 68,742"]
    C0 --> C1["Parse CP1252 + RFC 4180\nPertahankan ID dan teks daya sumber"]
    S2 --> X0["Tahap XLSX pelanggan\nbaris sumber diharapkan: 68,742"]
    X0 --> X1["Parse workbook\nNormalisasi representasi numerik yang dideklarasikan"]
    C1 --> C2["Bandingkan setiap baris CSV/XLSX"]
    X1 --> C2
    C2 --> C3["Tahap upsert pelanggan berdasarkan customerId"]

    S2 --> M0["Tahap HTML\n53 nama / 106 objek periode"]
    M0 --> M1["Selesaikan 46 nama secara langsung\nGunakan alias yang disetujui hanya jika ada"]
    M1 --> M2["Tahap 92 catatan periode yang memenuhi syarat\nBiarkan 7 nama / 14 catatan tanpa penyelesaian"]

    T2 --> G1["Penerapan trafo yang disetujui"]
    C3 --> G2["Penerapan pelanggan yang disetujui"]
    M2 --> G3["Penerapan pengukuran yang memenuhi syarat dan disetujui"]
    G1 --> V["Rekonsiliasi pasca-tulis"]
    G2 --> V
    G3 --> V
```

`migrateAll.js` menjalankan tahap trafo, identitas trafo, pelanggan, dan pengukuran dalam urutan dependensi. Dry run-nya tidak menulis. Dalam mode apply, tahap identitas membaca dan merekonsiliasi volume trafo yang ter-deploy sebelum melanjutkan.

## 3. Aturan khusus per sumber

### 3.1 CSV trafo

1. Decode sebagai UTF-8 dengan BOM dan parse catatan berdelimiter titik koma dengan parser CSV yang patuh standar.
2. Validasi header `nama_trafo;penyulang;kapasitas;titik_koordinat` dan tepat empat kolom per baris data.
3. Normalisasi nama tampilan trafo dengan trim + Unicode NFC dan turunkan `nameKey` dengan NFC + trim + Unicode full case folding.
4. Pertahankan feeder dan kapasitas yang tidak ada sebagai `null`; pertahankan label kapasitas asli.
5. Isi `capacityKva` hanya untuk satu nilai numerik positif yang tidak ambigu atau pemetaan eksplisit yang disetujui. Label multi-nilai tetap mentah dengan kapasitas numerik `null`.
6. Parse WKT `POINT (longitude latitude)` tanpa membalik urutan kanonik dan pertahankan `rawCoordinates`.
7. Validasi envelope koordinat yang diaudit: bujur `98.631590–98.731016`, lintang `3.639622–3.735425`.
8. Upsert berdasarkan `nameKey` unik.

### 3.2 CSV pelanggan

1. Decode sebagai CP1252. Tolak decode yang tidak valid; jangan diam-diam mengganti karakter.
2. Parse catatan RFC 4180 berdelimiter titik koma. Alamat berkutip yang berisi titik koma internal tetap satu kolom.
3. Validasi header `id_pelanggan;nama;tarif;daya;alamat` dan tepat lima kolom terparse per baris data.
4. Validasi `customerId` sebagai tepat 12 digit ASCII dan simpan sebagai string dengan nol di depan.
5. Pertahankan teks daya mentah di `powerRaw` dan turunkan `powerVa` sebagai bilangan bulat nonnegatif menggunakan aturan ribuan Indonesia yang eksplisit.
6. Biarkan tarif atau daya yang tidak ada sebagai `null`. Trim alamat dan hapus blok `RT/RW` di akhirnya sebelum persistensi; file sumber yang dilindungi tetap tidak berubah.
7. Bandingkan setiap ID pelanggan dan kolom yang dinormalisasi dengan XLSX. Setiap perbedaan yang tidak terjelaskan memblokir migrasi.
8. Upsert berdasarkan `customerId` unik.

### 3.3 Kesetaraan XLSX pelanggan

CSV dan XLSX adalah representasi alternatif dari satu populasi, bukan populasi impor terpisah.

| Kolom | Aturan kesetaraan |
|---|---|
| ID pelanggan | Kesetaraan string 12 digit tepat |
| Nama | Kesetaraan tepat setelah trimming yang mempertahankan representasi |
| Tarif | Kesetaraan tepat setelah trimming yang mempertahankan case |
| Daya | Representasi sumber tepat dan VA integer cocok setelah normalisasi yang dideklarasikan |
| Alamat | Kesetaraan tepat setelah trimming yang mempertahankan representasi; titik koma internal dipertahankan. Sufiks `RT/RW` bersama hanya dihapus setelah kesetaraan sumber ditetapkan. |
| Jumlah baris | Kedua populasi berisi 68,742 baris |

Baris yang hilang, baris berlebih, ID duplikat, atau perbedaan kolom adalah laporan mismatch yang memblokir. Migrasi tidak pernah memilih nilai XLSX semata-mata karena baris CSV ditolak.

### 3.4 Pengukuran HTML dan alias

1. Ekstrak 53 nama trafo dan 106 objek periode.
2. Pertahankan nilai `updatedAt` dan `updatedTime` sumber yang null sebagai `measurementDate` dan `measurementTime` yang null.
3. Cocokkan 46 nama secara langsung ke ID trafo kanonik menggunakan aturan nama ternormalisasi yang disetujui.
4. Selesaikan nama yang tersisa hanya melalui catatan `transformer_aliases` yang disetujui. Alias tidak membuat atau mengganti nama trafo kanonik.
5. Upsert paling banyak satu pengukuran terkini per `(transformerId, period)`.
6. Jangan membuat trafo untuk nama yang hanya ada di HTML.
7. Pertahankan 7 nama/14 catatan periode yang belum terselesaikan dalam laporan migrasi hingga alias eksplisit disetujui. Nama yang belum terselesaikan adalah:

   - `ML Pancing 1 6`
   - `ML Pancing V 1`
   - `ML Pancing V 2`
   - `ML Pancing V 3`
   - `ML Pancing V 4`
   - `ML.592`
   - `PDAM TIRTANADI`

8. Ketika alias yang disetujui ada, buat/gunakan ulang catatan alias dan jalankan ulang dry run pengukuran. Trafo kanonik tetap tidak berubah.

Registry alias saat ini menggunakan `aliasKey`, `approvedBy`, `approvedAt`, `source`, dan `sourceVersion`; ia tidak menggunakan nama `aliasNameKey`/`approvedByUserId` yang sudah usang.

## 4. Rekonsiliasi identitas trafo

Pasangan identitas kanonik adalah:

- nama tampilan: trim + Unicode NFC;
- kunci bisnis: NFC + trim + lowercase.

Perintah tepatnya adalah:

```bash
npm run migrate:transformer-name-keys
```

Secara default perintah ini berjalan sebagai dry-run dan mendukung `--apply` dan `--report`.

```mermaid
flowchart TD
    A["Pindai trafo yang ter-deploy"] --> B["Turunkan nama tampilan kanonik dan nameKey"]
    B --> C{"Ada catatan yang hilang/tidak cocok?"}
    C -->|Ya| D["TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED"]
    C -->|Tidak| E{"Ada kunci kanonik duplikat?"}
    E -->|Ya| F["TRANSFORMER_IDENTITY_DUPLICATE_KEYS\nBatalkan tanpa merge/hapus"]
    E -->|Tidak| G{"Rencana index unik kanonik aman?"}
    G -->|Tidak| H["Konflik index\nDiperlukan tinjauan manual"]
    G -->|Ya| I["Buat/pertahankan transformer_name_key_unique"]
```

- Migrasi backfill dalam batch terbatas dan tidak mengubah `updatedAt`.
- Kunci kanonik duplikat membatalkan perintah; tidak ada catatan yang di-merge atau dihapus.
- Migrasi mempertahankan index yang tidak terkait dan hanya mengelola index `nameKey` kanonik/legacy yang diketahui.
- Startup produksi memanggil analisis kesiapan yang sama dan gagal sebelum menerima traffic jika identitas tidak kanonik atau tidak dilindungi oleh index unik.

## 5. Perintah, mode, dan kontrol

| Perintah | Perilaku default | Tujuan |
|---|---|---|
| `npm run migrate:trafo` | Dry run | Validasi/rencana CSV trafo |
| `npm run migrate:customers` | Dry run | Rekonsiliasi/rencana CSV/XLSX pelanggan |
| `npm run migrate:customer-addresses` | Dry run | Pembersihan alamat pelanggan yang ada (blok `RT/RW` di akhir dan penanda nomor rumah); hanya memperbarui `address` pada apply eksplisit |
| `npm run migrate:customer-categories` | Dry run | Mengimpor pelanggan pascabayar dari `DATA PASKABAYAR.xlsx` dan backfill `jenis` (Prabayar/Pascabayar); hanya memperbarui baris pascabayar baru dan kolom `jenis` pada apply eksplisit |
| `npm run migrate:guest-images` | Dry run | Mengonversi foto tamu tunggal lama (`imageMetadata` + `sourceImageId`) menjadi array `images` baru untuk tamu multi-foto; hanya memperbarui `images` dan menghapus kolom lama pada apply eksplisit |
| `npm run migrate:measurements` | Dry run | Rekonsiliasi/rencana nama/periode HTML |
| `npm run migrate:all` | Dry run | Rencana agregat berurutan tanpa write |
| `npm run migrate:transformer-name-keys` | Dry run | Analisis identitas/index trafo yang ter-deploy |

Skrip yang mengubah database memerlukan `--apply` eksplisit. Skrip mendukung override path sumber, `--limit` per tahap opsional untuk latihan, dan `--report` JSON atomik yang ditulis di luar `.temp/`. Alias migrasi npm sengaja tetap dry-run; setelah meninjau laporan customer-address, terapkan dengan `node backend/src/database/migrateCustomerAddresses.js --apply`.

Laporan dry-run mencatat:

- nama/path file sumber, encoding, SHA-256, dan jumlah byte/baris;
- jumlah baris sumber yang diharapkan dan aktual;
- jumlah insert/update/unchanged/rejected berdasarkan kunci bisnis;
- masalah validasi tingkat kolom;
- perbedaan CSV/XLSX pelanggan;
- rekonsiliasi trafo/pengukuran, termasuk 46 nama yang terselesaikan dan 7 nama yang belum terselesaikan;
- jumlah catatan periode pengukuran; dan
- koleksi target dan kunci stabil untuk setiap write yang diusulkan.

## 6. Idempotensi dan checkpoint

| Conjunto data | Kunci stabil | Perilaku idempoten |
|---|---|---|
| Trafo | `nameKey` | Apply ulang memperbarui catatan yang sama; tidak ada nama kanonik duplikat |
| Pelanggan | `customerId` | Apply ulang memperbarui catatan yang sama; tidak ada ID duplikat |
| Pembersihan alamat pelanggan | `_id` pelanggan | Hanya menghapus blok `RT/RW` di akhir dan penanda nomor rumah; run kedua tidak menemukan alamat yang cocok |
| Kategori pelanggan / pascabayar | `customerId` | Apply ulang melewati ID yang sudah ada (termasuk tumpang tindih kecil prabayar/pascabayar) dan hanya backfill `jenis` yang hilang; tidak ada pelanggan duplikat |
| Pengukuran | `(transformerId, period)` | Apply ulang memperbarui dokumen periode terkini |
| Alias | `aliasKey` | Pemetaan yang disetujui digunakan ulang atau konflik secara eksplisit |

- Write menggunakan batch terbatas dan menyimpan progres yang sesuai untuk coba ulang.
- Migrasi yang tidak berubah tidak membuat catatan kanonik duplikat dan tidak melakukan write yang tidak diinginkan.
- Runner migrasi tidak menggunakan batas perbandingan “500 ID pertama” yang tetap.
- Commit import-job menggunakan lease 15 menit yang dapat diperbarui dan batch 1,000 baris; skrip migrasi menggunakan rencana terbatas miliknya sendiri.

## 7. Urutan dan isolasi

1. Terapkan catatan trafo terlebih dahulu karena pengukuran dan alias merujuk ID trafo.
2. Rekonsiliasi identitas trafo dan index unik pada volume yang ter-deploy.
3. Terapkan pengukuran yang memenuhi syarat dan alias yang disetujui kedua.
4. Terapkan pelanggan ketiga; pelanggan tidak merujuk pengukuran.
5. Migrasikan user/session hanya melalui bootstrap administrator terkontrol dan jalur autentikasi runtime. Ground truth tidak berisi kredensial administrator.
6. Gunakan database migrasi khusus atau lingkungan terisolasi yang disetujui secara eksplisit untuk latihan.
7. Jangan menggabungkan migrasi produksi pertama dengan rilis aplikasi yang tidak terkait tanpa rencana rollback yang disetujui.

## 8. Perilaku validasi dan penolakan

| Kegagalan | Perilaku |
|---|---|
| Encoding tidak valid | Hentikan sumber yang terdampak; tidak ada write kanonik parsial |
| Header/jumlah kolom salah | Tolak file/baris dengan masalah lokasi sumber |
| ID pelanggan tidak valid | Tolak baris; jangan truncate, pad, atau konversi |
| Daya tidak valid/ambigu | Tolak baris; jangan gunakan nol atau tarif/daya default |
| Feeder/kapasitas tidak ada | Simpan `null` jika baris lainnya valid |
| Koordinat tidak valid | Tolak baris untuk ditinjau; jangan clamp atau tukar koordinat |
| Kunci bisnis sumber duplikat | Tolak duplikat dan laporkan kedua lokasi sumber |
| Mismatch CSV/XLSX | Blokir migrasi pelanggan dan laporkan perbedaan baris/kolom |
| Nama HTML tidak cocok | Biarkan catatan nama/periode tanpa penyelesaian; perlukan alias eksplisit |

Migrasi boleh berisi baris valid dan baris yang ditolak, tetapi tidak boleh mengubah baris yang ditolak menjadi catatan yang sebagian besar dikarang.

## 9. Oracle verifikasi

Setelah apply yang disetujui, baca ulang MongoDB dan verifikasi:

| Pemeriksaan | Hasil diharapkan |
|---|---|
| Jumlah trafo | 1,238 catatan kanonik setelah migrasi trafo yang disetujui |
| Keunikan kunci trafo | 1,238 nilai `nameKey` kanonik unik |
| Koordinat trafo | Setiap titik kanonik memiliki urutan bujur/lintang valid; tidak ada koordinat sumber yang diam-diam diubah |
| Jumlah pelanggan | 68,742 catatan kanonik setelah migrasi pelanggan yang disetujui |
| Keunikan kunci pelanggan | 68,742 nilai `customerId` string 12 digit unik |
| Daya pelanggan | Representasi mentah dan integer berskala cocok untuk setiap baris valid |
| Alamat pelanggan | Tidak ada alamat pelanggan tersimpan yang berisi blok `RT/RW` di akhir setelah pembersihan yang disetujui |
| CSV/XLSX | Tidak ada perbedaan populasi atau kolom yang tidak terjelaskan |
| Populasi sumber HTML | 53 nama / 106 objek periode |
| Populasi pengukuran yang memenuhi syarat | 46 nama terselesaikan / 92 catatan periode kecuali alias yang disetujui memperluas |
| Populasi pengukuran tanpa penyelesaian | 7 nama / 14 catatan periode hingga alias yang disetujui ada |
| Keunikan pengukuran | Paling banyak satu dokumen terkini per trafo dan periode |
| Tanggal/waktu sumber | Tetap null jika HTML tidak menyediakan tanggal/waktu sumber |

Jumlah diperiksa dengan query kunci bisnis total dan distinct. Sampel hanya untuk tinjauan manusia; ini tidak menggantikan rekonsiliasi kunci/jumlah yang lengkap.

## 10. Bukti terisolasi 27 November 2026

Bukti berikut disediakan untuk implementasi repository saat ini. Bukti ini diperoleh di database uji terisolasi; ini bukan klaim migrasi atau deployment produksi.

### 10.1 Dry run agregat

| Item bukti | Hasil |
|---|---|
| Perintah | `migrateAll.js --dry-run` |
| Database terisolasi | `sigap_ulp_labuhan_migration_dry_run` |
| Catatan sumber yang dibaca | 70,033 total: 1,238 baris trafo + 68,742 baris pelanggan + 53 nama trafo HTML |
| Catatan tidak valid | 0 |
| Upsert trafo/pelanggan yang direncanakan | 69,980 (1,238 + 68,742) |
| Objek periode pengukuran | 106 total dari 53 nama |
| Catatan pengukuran yang memenuhi syarat | 92 dari 46 nama yang terselesaikan |
| Nama/catatan periode tanpa penyelesaian | 7 nama / 14 catatan periode |
| Mismatch CSV/XLSX | 0 |
| Write database | 0 |

Penghitung `planned.upserts` pada laporan agregat adalah jumlah upsert trafo dan pelanggan. Tahap pengukuran melaporkan 92 catatan periode yang memenuhi syarat secara terpisah di `planned.measurementRecords`; ia tidak menambahkan 92 catatan tersebut ke `planned.upserts`.

### 10.2 Migrasi identitas trafo

| Skenario | Hasil |
|---|---|
| Dry run terhadap DB kosong terisolasi | Lulus; 0 update tertunda, 0 kunci duplikat, rencana untuk `transformer_name_key_unique` |
| Apply terhadap DB legacy terisolasi | Berhasil; `Trafo Legacy` → `trafo legacy`, `Café Trafo` → `café trafo`; index unik kanonik dibuat |
| Skenario kunci duplikat | Exit 1; kedua catatan dipertahankan tanpa berubah dan tanpa `nameKey`; tidak ada index kanonik yang dibuat; tidak ada merge/penghapusan |

Hasil ini membuktikan perilaku perintah di database terisolasi. Ini tidak membuktikan bahwa volume produksi dimigrasikan atau bahwa status index-nya disetujui.

## 11. Rollback

```mermaid
flowchart TD
    A["Migrasi yang disetujui akan menulis"] --> B["Buat snapshot pra-migrasi terverifikasi"]
    B --> C["Catat ID snapshot dan hash sumber"]
    C --> D["Terapkan batch terbatas"]
    D --> E{"Verifikasi pasca-tulis lolos?"}
    E -->|Ya| F["Terima migrasi"]
    E -->|Tidak| G["Hentikan batch lebih lanjut"]
    G --> H{"Aplikasi sebelumnya kompatibel\ndengan skema/data saat ini?"}
    H -->|Ya| I["Deploy rilis forward yang dikoreksi\natau versi kompatibel sebelumnya"]
    H -->|Tidak| J["Pulihkan snapshot pra-migrasi terverifikasi"]
    I --> K["Verifikasi ulang jumlah, kunci, login,\ndashboard read-only, status impor"]
    J --> K
```

- Snapshot database dibuat sebelum write produksi pertama.
- Rollback aplikasi dan rollback data adalah keputusan terpisah.
- Image aplikasi sebelumnya di-rollback terlebih dahulu hanya jika tetap kompatibel dengan skema.
- Snapshot pra-migrasi dipulihkan ketika kompatibilitas tidak dapat dibuktikan.
- Down-migration yang destruktif tidak diasumsikan.
- Rollback tidak pernah menghapus atau memodifikasi `.temp/sigap/`.

## 12. Gate penerimaan migrasi

Implementasi migrasi lolos hanya ketika menunjukkan:

1. Profil trafo/pelanggan yang diaudit dan hasil rekonsiliasi 53 nama/106 periode.
2. Decoding CP1252 dan quoting RFC 4180, termasuk alamat dengan titik koma internal.
3. Kesetaraan CSV/XLSX pelanggan penuh atas setiap baris.
4. Pelestarian ID pelanggan 12 digit dan daya mentah/berskala.
5. Urutan GeoJSON yang benar dan tidak ada clamping koordinat.
6. Kolom yang hilang dipertahankan sebagai null dan tidak ada tanggal/nilai yang dikarang.
7. Kapabilitas dry-run, progres terbatas, keamanan coba ulang, dan idempotensi.
8. Rekonsiliasi jumlah/kunci pasca-tulis penuh.
9. Backfill identitas trafo ditambah index unik, dengan perilaku fail-closed untuk kunci duplikat.
10. Latihan backup/restore dan rollback migrasi.
11. Bukti bahwa `.temp/sigap/` tetap tidak berubah.

Item 1–8 dan perilaku identitas repository memiliki bukti terisolasi. Latihan/persetujuan yang menargetkan produksi, latihan backup/restore MongoDB yang disetujui produksi, keputusan terpisah backup/restore/retensi volume gambar `uploads_data`, dan tujuh alias yang belum terselesaikan tetap menjadi gate rilis yang terbuka.