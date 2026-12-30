# Persyaratan Fungsional — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Functional Requirements — SIGAP ULP Labuhan](../../requirements/functional-requirements.md).

Persyaratan ini menggambarkan kontrak repository yang sudah diimplementasikan. Bentuk request/response yang persis bersifat normatif dalam [kontrak REST API](../api/overview.md); field koleksi dan index bersifat normatif dalam [skema yang diimplementasikan](../database/schema.md).

## FR-01: Autentikasi dan manajemen akun

- **FR-01.1**: Sistem harus mengautentikasi administrator aktif dengan ID dan password administrator, menggunakan hash password bcrypt dengan work factor 10.
- **FR-01.2**: Sistem harus menggunakan session token acak 32-byte yang opaque dalam cookie `HttpOnly`, `SameSite=Lax`, dengan scope path. Database hanya boleh menyimpan hash HMAC-SHA-256-nya yang di-key oleh `SESSION_SECRET`.
- **FR-01.3**: Sistem harus membuat session kedaluwarsa di sisi server, mencabutnya saat logout/perubahan password/nonaktivasi akun, dan tidak pernah mengembalikan raw session atau token CSRF dalam JSON.
- **FR-01.4**: Sistem harus mengeluarkan token CSRF acak 32-byte yang independen, hanya menyimpan hash SHA-256-nya, mengeksposnya melalui cookie `sigap_csrf` yang dapat dibaca SPA, dan mewajibkan nilai cookie sama dengan `X-CSRF-Token` untuk method yang tidak aman (unsafe).
- **FR-01.5**: Method yang tidak aman (unsafe) harus memerlukan session terautentikasi, token CSRF yang terikat session, dan `Origin` yang dikonfigurasi secara persis. CORS dengan credential hanya boleh mengizinkan origin eksak yang dikonfigurasi.
- **FR-01.6**: Registrasi publik harus dinonaktifkan. Provisioning administrator awal harus menggunakan CLI sisi server yang terkontrol dengan input eksplisit; membuat administrator lain harus memerlukan `superadmin` terautentikasi.
- **FR-01.7**: `PUT /auth/profile` hanya boleh menerima `fullName` dan `email`. Unggah avatar harus menggunakan endpoint multipart terpisah `POST /auth/profile/avatar`, dan pengambilan avatar harus menggunakan `GET /auth/avatar/:userId` dengan aturan kepemilikan/superadmin yang terdokumentasi.
- **FR-01.8**: Production tidak boleh dimulai dengan kredensial administrator default yang dapat dipakai atau fallback secret yang dapat diprediksi.

## FR-02: Dashboard dan GIS

- **FR-02.1**: Sistem harus meringkas jumlah trafo total, analyzable, not-analyzable, pincang, dan overload untuk periode WBP/LWBP yang dipilih. Dashboard harus menampilkan total pelanggan sebagai **Total Pelanggan** dan total tamu sebagai **Daftar Tamu** sebagai dua kartu terpisah, masing-masing menavigasi ke halamannya sendiri.
- **FR-02.2**: `notAnalyzableTotal` harus menghitung catatan yang tidak memiliki kelayakan analisis listrik yang valid untuk periode yang dipilih.
- **FR-02.3**: Dashboard harus mempertahankan ringkasan untuk kedua periode sambil menggunakan periode terpilih untuk jumlah anomali, pratinjau (preview), dan status peta.
- **FR-02.4**: Peta harus mengonsumsi data GeoJSON backend `FeatureCollection` dengan koordinat `Point` berurutan `[longitude, latitude]` dan hanya boleh merender point feature yang valid.
- **FR-02.5**: Popup peta harus menampilkan nama trafo, feeder, kapasitas, dan status analisis yang tersedia serta menyediakan aksi detail.
- **FR-02.6**: Kegagalan tile/API tidak boleh mengarang marker, koordinat, trafo, atau catatan kanonik.

## FR-03: Manajemen trafo dan analisis listrik

- **FR-03.1**: Query daftar trafo harus menggunakan pagination sisi server, pencarian terbatas (bounded), pemfilteran feeder, dan periode `wbp`/`lwbp` yang dipilih. Endpoint daftar yang diimplementasikan tidak mengekspos parameter `sort`.
- **FR-03.2**: Daftar semua trafo harus mengembalikan `counts` level atas yang berisi `total`, `analyzable`, `notAnalyzable`, `pincang`, dan `overload`; `meta.total` harus berupa total yang terfilter.
- **FR-03.3**: Tampilan anomali harus menggunakan `GET /transformers/anomalies` dengan kategori `unbalanced` atau `overloaded`, bukan pemfilteran sisi klien atas seluruh populasi.
- **FR-03.4**: Sistem harus menghitung arus rata-rata, persentase deviasi/ketidakseimbangan fasa maksimum, arus nominal dari kVA numerik, dan persentase pembebanan menggunakan formula dalam kontrak API.
- **FR-03.5**: Kelayakan listrik harus mensyaratkan arus masuk R/S/T yang lengkap, nilai nonnegatif, arus rata-rata positif, dan `capacityKva` positif. Selain itu hasil numerik harus `null` dan status operasional harus `not_applicable`.
- **FR-03.6**: Pincang harus lebih besar secara ketat dari 10%; overload harus lebih besar secara ketat dari 80%.
- **FR-03.7**: Rekomendasi critical harus berupa ketidakseimbangan lebih dari 15% atau arus netral lebih dari 40 A; ketidakseimbangan visual harus berupa warning di atas 10% dan critical di atas 20%. Overload mengambil prioritas.
- **FR-03.8**: Status operasional backend harus berupa `normal`, `warning`, `critical`, `overload`, atau `not_applicable`; status visual/peta/rekomendasi yang tidak tersedia harus `unknown`.
- **FR-03.9**: Pembuatan/update trafo harus menggunakan penggantian penuh (full replacement) untuk field yang dapat ditulis: `name` wajib, dan `feeder`, `capacity`, `capacityKva`, `brand`, `grounding`, `location`, serta `rawCoordinates` yang dilewati (omitted) harus menghapus nilai sebelumnya.
- **FR-03.10**: Nama tampilan trafo harus berupa trim + Unicode NFC, dan `nameKey` harus berupa NFC + trim + Unicode full case folding dengan unique index `transformer_name_key_unique`.
- **FR-03.11**: Provenance yang dibuat operator harus menggunakan `source: "operator"`; update harus mempertahankan provenance yang sudah ada. Kapasitas harus menampung satu nilai kVA numerik; label gabungan (compound) harus tetap raw untuk ditinjau.
- **FR-03.12**: Lokasi kanonik harus berupa GeoJSON `Point` `[longitude, latitude]`. Ketika koordinat raw menyertai sebuah lokasi, keduanya harus terurai (parse) ke pasangan longitude/latitude yang sama.
- **FR-03.13**: Setiap trafo hanya boleh memiliki paling banyak satu foto opsional. Foto harus diunggah, diganti, dan dihapus melalui endpoint khusus `POST|GET|DELETE /transformers/:id/image`; body tulis trafo dalam JSON tidak boleh pernah membuat, mengganti, atau menghapusnya.
- **FR-03.14**: Foto trafo hanya boleh menerima JPEG, PNG, dan WebP, harus mencocokkan MIME type yang dideklarasikan dengan signature file, tidak boleh melebihi 5 MiB, dan harus disimpan di volume unggahan persisten dengan nama file yang dihasilkan server. Byte gambar tidak boleh disematkan di MongoDB.
- **FR-03.15**: Penggantian foto trafo harus menyimpan file baru dan meng-commit metadata-nya sebelum file sebelumnya dihapus. Menghapus trafo juga harus menghapus file fotonya.
- **FR-03.16**: Pengambilan foto trafo harus memerlukan session terautentikasi; unggah dan hapus harus memerlukan `admin` atau `superadmin`.
- **FR-03.17**: Kegagalan tulis ke volume unggahan lokal harus mengembalikan `500 IMAGE_STORAGE_ERROR`, tidak boleh mengungkap error filesystem, dan harus best-effort menghapus file parsial sebelum request gagal.

## FR-04: Manajemen pengukuran

- **FR-04.1**: Sistem harus menyimpan paling banyak satu pengukuran terkini per `(transformerId, period)`, dengan `period` sama dengan `wbp` atau `lwbp`.
- **FR-04.2**: Pengukuran harus mendukung `GET` dan `PUT`; `POST /measurements/:transformerId` harus mengembalikan `405` dengan `Allow: GET, PUT`.
- **FR-04.3**: `PUT` manual harus mensyaratkan periode terpilih, tegangan R/S/T lengkap, dan nilai masuk R/S/T/N lengkap; PUT tersebut harus mengganti dokumen periode, menghapus tanggal/waktu/cabang (branches) yang dilewati, menyetel `source: "manual"`, dan menghapus `sourceRecordKey`.
- **FR-04.4**: Tanggal pengukuran harus menggunakan `YYYY-MM-DD`, waktu pengukuran harus menggunakan `HH:mm`, dan tanggal/waktu sumber yang absen harus tetap null alih-alih disalin dari timestamp server.
- **FR-04.5**: Representasi pengukuran trafo yang tertanam (embedded) harus mengekspos ID string kanonik dan field yang didefinisikan oleh kontrak API, tanpa `_id` MongoDB.

## FR-05: Manajemen pelanggan dan tamu

UI yang dihadapi operator mengekspos **Data Pelanggan** dan **Daftar Tamu** sebagai dua halaman terpisah atas dua populasi yang berbeda. Halaman pelanggan memiliki CRUD pelanggan, pencarian dan pagination sisi server, impor, dan ekspor. Halaman tamu bersifat read-only kecuali aksi sinkronisasi backend manual dan ekspor; halaman ini menerima data pengunjung dari Google Form dan tidak memiliki permukaan (surface) pembuatan, pengeditan, penghapusan, atau impor tamu.

- **FR-05.1**: Query daftar pelanggan harus menggunakan pagination sisi server dan pencarian terbatas (bounded) berdasarkan ID, nama, dan alamat pelanggan.
- **FR-05.2**: `customerId` harus berupa string yang berisi tepat 12 digit ASCII dan harus mempertahankan digit nol di depan (leading zeros).
- **FR-05.3**: Respons pelanggan harus mengekspos teks daya raw sebagai `power` dan integer nonnegatif turunannya sebagai `powerVa`. Daya yang hilang atau formatnya salah tidak boleh menjadi nol.
- **FR-05.4**: `PUT` pelanggan harus mensyaratkan `customerId` dan `name`; field opsional yang dapat ditulis yang dilewati (omitted) harus menghapus, bukan mempertahankan nilai sebelumnya.
- **FR-05.5**: Backend harus mengambil data tamu hanya dari endpoint Google Apps Script yang dikonfigurasi di server. Frontend hanya boleh mengirim `{}` dan tidak boleh mengekspos URL Apps Script.
- **FR-05.6**: Setiap catatan tamu harus divalidasi secara independen. Catatan yang formatnya salah harus dihitung sebagai ditolak (rejected) dan tidak boleh membuat baris fallback.
- **FR-05.7**: Fingerprint SHA-256 berversi dan unique index `syncFingerprint` harus membuat sinkronisasi berulang menjadi idempoten.
- **FR-05.8**: Respons tamu harus mengekspos `timestamp` yang telah terurai, `timestampRaw` asli, `syncedAt`, `source`, dan `sourceRecordId`; `syncedAt` tidak boleh pernah menggantikan waktu kunjungan dari sumber.
- **FR-05.9**: CRUD pelanggan harus mengekspos `customerId`, `name`, `tariff`, `power`, `address`, dan `feeder` opsional. Menghapus pelanggan harus tetap dibatasi pada `superadmin`.
- **FR-05.10**: Impor pelanggan harus menerima kolom `feeder` opsional, membandingkannya saat preview, dan menyimpannya saat commit; file impor tanpa kolom tersebut tidak boleh menghapus nilai feeder yang sudah ada.
- **FR-05.11**: Seorang tamu boleh membawa satu atau lebih foto opsional yang dikirim melalui pertanyaan Google Form berjudul `Foto Dokumentasi`, masing-masing maksimal 5 MiB. Backend harus menyimpan salinan lokal di volume unggahan persisten dan tidak boleh pernah menyematkan byte gambar di MongoDB, menyalin foto ke folder Drive, atau mengekspos tautan Drive publik.
- **FR-05.12**: Metadata foto tamu tidak boleh memengaruhi `syncFingerprint`. Tamu yang disinkronkan tanpa foto boleh menerima fotonya pada sinkronisasi berikutnya tanpa membuat dokumen duplikat. Pertanyaan `Foto Dokumentasi` harus menerima beberapa file, jadi seorang tamu boleh membawa beberapa foto yang disimpan sebagai array `images`; setiap foto direlay dan disimpan secara terpisah, dan foto yang sudah tersimpan (dicocokkan berdasarkan file id upstream-nya) harus dilewati (skipped) alih-alih diambil ulang.
- **FR-05.13**: Unduhan foto tamu yang gagal atau tulisan ke volume unggahan lokal yang gagal tidak boleh menghapus catatan tamu atau foto tamu lain yang sudah tersimpan. Tamu harus tetap tersimpan, foto yang tidak dapat disimpan harus dilaporkan dalam ringkasan sinkronisasi, dan sinkronisasi berikutnya harus mencobanya ulang. Tulisan lokal yang gagal tidak boleh meninggalkan file parsial di direktori unggahan, dan foto tersimpan yang tidak lagi direferensikan oleh sumber harus dihapus hanya setelah array `images` yang baru di-commit.
- **FR-05.14**: Foto tamu hanya boleh diambil melalui endpoint admin terautentikasi `GET /guests/:id/image/:index` (index nol-basis ke array `images` milik tamu). Token relay, identifier file upstream (`sourceFileId`), dan path filesystem tidak boleh pernah dikembalikan ke browser.
- **FR-05.15**: Area konten utama setiap halaman harus menggunakan padding responsif yang sama (`p-4` di mobile, `sm:p-6` dari breakpoint small ke atas).
- **FR-05.16**: UI operator harus mengekspos **Data Pelanggan** dan **Daftar Tamu** sebagai halaman terpisah atas populasi pelanggan dan tamu yang terpisah. Total pelanggan dan tamu pada dashboard harus tetap terpisah dan menavigasi ke halaman masing-masing.
- **FR-05.17**: Halaman **Data Pelanggan** harus mengekspos aksi pembuatan, pengeditan, dan penghapusan pelanggan, pencarian dan pagination sisi server, serta kontrol impor dan ekspor pelanggan. Sinkronisasi tamu tidak boleh membuat atau mengubah pelanggan.
- **FR-05.18**: Halaman **Daftar Tamu** harus tetap read-only kecuali sinkronisasi backend manual dan ekspor. Halaman ini tidak boleh memiliki aksi pembuatan, pengeditan, penghapusan, atau impor tamu, dan browser tidak boleh memanggil Google secara langsung.
- **FR-05.19**: Tabel tamu harus menyertakan kolom **Foto Dokumentasi** yang membedakan salinan tersimpan yang tersedia, pengambilan yang gagal (`Gagal Diambil`), dan tanpa foto (`Belum Ada Foto`). Browser tidak boleh menerima kode error gambar internal, file id Drive upstream, maupun token relay.
- **FR-05.20**: Branch daftar tamu Google harus memerlukan `GOOGLE_FORM_LIST_TOKEN` server-only yang minimal 32 karakter, berbeda dari token relay, tidak pernah terekspos ke browser, dan wajib untuk startup produksi. Nilainya harus sama dengan Script Property Apps Script dengan nama yang sama.
- **FR-05.21**: Branch photo-relay Google harus memerlukan `GOOGLE_FORM_IMAGE_RELAY_TOKEN` terpisah, server-only, yang minimal 32 karakter ketika dikonfigurasi dan berbeda dari token list. Kredensial ini bersifat kondisional: sinkronisasi list tetap tersedia ketika photo relay opsional tidak dikonfigurasi. Nilainya, ketika diaktifkan, harus sama dengan Script Property Apps Script dengan nama yang sama.
- **FR-05.22**: Untuk setiap token branch Google, runtime backend harus mendukung nilai environment inline atau nilai file-backed `*_FILE` yang sesuai, harus menolak konfigurasi inline/file secara bersamaan, dan harus menjaga nilai tersebut keluar dari bundle frontend, penyimpanan browser, respons API, dan log normal. Kontrak Compose harus meneruskan kedua bentuk dan me-mount secret file-backed secara read-only di bawah `/run/secrets`.
- **FR-05.23**: Kegagalan relay per gambar atau kegagalan penyimpanan lokal harus diisolasi dari sinkronisasi daftar tamu. Biasanya ini menghasilkan ringkasan sinkronisasi `200` yang sukses dengan `imageFailedCount`, atau `imageDeferredCount` ketika budget gambar agregat 50-percobaan/30-detik habis. Gambar berikutnya dalam batch yang sama tetap harus diproses, dan nilai `imageErrorCode` internal tidak boleh dikembalikan sebagai error envelope HTTP API.
- **FR-05.24**: Tabel **Daftar Tamu** dan ekspor tamu harus mengekspos **Nama Petugas** opsional yang diterima dari pertanyaan Google Form berjudul `Nama Petugas`. Field ini tidak boleh ikut serta dalam `syncFingerprint`, dan nilai yang tidak kosong harus memperbarui kunjungan yang sudah ada tanpa membuat duplikat.
- **FR-05.25**: Alamat pelanggan yang disediakan oleh impor, tulisan operator, atau migrasi kanonik harus memiliki blok `RT/RW` di akhirnya dihapus sebelum dipersistenkan. CSV/XLSX sumber yang dilindungi harus tetap tidak berubah, dan catatan pelanggan yang sudah ada harus dibersihkan melalui migrasi alamat dry-run/apply yang eksplisit.

## FR-06: Impor dan ekspor

- **FR-06.1**: Sistem harus mendukung impor CSV trafo/pelanggan dan XLSX pelanggan dengan parsing yang memahami encoding dan delimiter titik koma yang digunakan oleh sumber pelanggan kanonik.
- **FR-06.2**: CSV pelanggan kanonik harus dapat di-parse sebagai CP1252 dengan quoting RFC 4180, termasuk alamat yang berisi titik koma internal.
- **FR-06.3**: Preview harus membandingkan setiap baris sumber dan melaporkan total, valid, insert, update, unchanged, rejected, serta isu tingkat field.
- **FR-06.4**: Status preview harus dipersistenkan sebagai `ImportJob` 24 jam; artefak sumber dan diff harus disimpan di GridFS dan diikat dengan SHA-256.
- **FR-06.5**: Commit harus terikat pada owner asli, token preview yang opaque, expiry, status, dan hash sumber. Commit harus menggunakan lease 15 menit yang dapat diperpanjang dan batch 1.000 baris.
- **FR-06.6**: Commit hanya boleh menulis baris insert/update yang tervalidasi, tidak boleh menghapus catatan, harus mendeteksi catatan target yang berubah dengan `409 IMPORT_TARGET_CONFLICT`, dan harus mengembalikan hasil yang tersimpan untuk commit sukses yang diulang.
- **FR-06.7**: Provenance trafo/pelanggan yang sudah di-commit harus berupa `source: "operator_import"`, file/baris sumber, dan `sourceMetadata.importJobId`.
- **FR-06.8**: Nilai sumber yang hilang harus tetap null; impor tidak boleh mengarang nilai tariff, power, kapasitas, alias, tanggal, atau waktu.
- **FR-06.9**: Baris dan isu harus terbatas pada scope owner; `superadmin` boleh memeriksa job lain, sementara commit tetap terikat pada owner asli.
- **FR-06.10**: Sistem harus mengekspor data trafo, pelanggan, dan tamu ke CSV/XLSX. CSV harus menggunakan delimiter titik koma, UTF-8 BOM, dan quoting/netralisasi formula yang aman untuk spreadsheet.
- **FR-06.11**: Ekspor harus menegakkan maksimum 100.000 baris dan mengembalikan error eksplisit untuk populasi yang lebih besar alih-alih diam-diam memotong (truncate) atau mengembalikan file parsial.
- **FR-06.12**: Ekspor harus menegakkan batas maksimum byte output tambahan di luar batas maksimum baris, tidak boleh menahan seluruh ekspor di memori, dan harus menolak ekspor yang melebihi batas ekspor bersamaan (concurrent-export) yang dikonfigurasi dengan error eksplisit.
- **FR-06.13**: Ekspor tidak boleh menyematkan binary gambar. Ekspor tamu boleh mencatat status foto, sementara foto itu sendiri hanya tetap tersedia melalui endpoint gambar admin terautentikasi.

## FR-07: Data kanonik dan migrasi

- **FR-07.1**: `.temp/sigap/` harus tetap read-only untuk runtime, migrasi, test, dan deployment.
- **FR-07.2**: CSV trafo harus menjadi data induk kanonik dengan 1,238 catatan.
- **FR-07.3**: CSV pelanggan harus menjadi jalur impor kanonik dengan 68,742 catatan; XLSX harus menjadi cross-check ekuivalen baris per baris.
- **FR-07.4**: Sumber HTML harus diinterpretasikan sebagai 53 nama trafo yang berisi 106 objek periode. Empat puluh enam nama yang direkonsiliasi harus menghasilkan 92 catatan periode yang eligible; tujuh nama unresolved harus menghasilkan 14 catatan periode unresolved sampai alias eksplisit disetujui.
- **FR-07.5**: Migrasi harus mendukung dry-run, memahami encoding, tervalidasi skema, idempoten, melaporkan progres, dan melaporkan mismatch.
- **FR-07.6**: Migrasi/impor tidak boleh mengarang nilai, tanggal, waktu, alias, atau trafo sumber yang hilang.
- **FR-07.7**: Identitas trafo harus di-backfill dengan `npm run migrate:transformer-name-keys`. Key yang hilang/tidak cocok harus gagal dengan `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`; key duplikat harus gagal dengan `TRANSFORMER_IDENTITY_DUPLICATE_KEYS` tanpa menggabungkan atau menghapus catatan.

## FR-08: Auditabilitas dan umpan balik operasional

- **FR-08.1**: Setiap respons API harus menyertakan `X-Request-ID`; request ID masuk yang valid harus digunakan kembali dan yang tidak valid harus diganti dengan UUID.
- **FR-08.2**: Body sukses harus menggunakan `{data: ...}`; daftar harus menggunakan `meta` level atas, dan daftar trafo/anomali juga harus menggunakan `counts` level atas. Error harus menggunakan `{error: {code, message, details?}}`.
- **FR-08.3**: Job impor harus mempersistenkan actor, hash sumber, ringkasan, expiry, lease/progres, dan hasil commit, serta mengekspos paling banyak 100 isu inline dengan pagination untuk set lengkapnya.
- **FR-08.4**: State session dan job impor harus dapat dicabut/dikedaluwarsakan di server dan harus memiliki pembersihan TTL.
- **FR-08.5**: Dashboard, ekspor, health, dan umpan balik operasional harus membedakan timestamp sumber dari timestamp pemrosesan server.

## Status implementasi

Perilaku di atas sudah ada dalam kontrak repository dan test suite saat ini. Persetujuan migrasi produksi, tujuh alias, persetujuan operator dan provisioning Script Property untuk Google Apps Script, publikasi deployment terproteksi, verifikasi sintetis Google/Drive yang sebenarnya, scan/publikasi gambar produksi, dan deployment operasional tetap menjadi gate rilis; lihat [rencana implementasi](../implementation-plan.md) dan [strategi pengujian](../testing/strategy.md).