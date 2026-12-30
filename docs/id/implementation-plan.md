# Rencana Implementasi dan Rilis — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implementation and Release Plan — SIGAP ULP Labuhan](../implementation-plan.md).

**Status rencana:** Implementasi dan dokumentasi repositori telah direkonsiliasi per 16 Desember 2026.

**Status rilis:** **NO-GO**.

**Baseline historis:** [Audit Phase 0](audit/phase-0-audit.md)

**Kontrak:** [API](api/overview.md), [skema](database/schema.md), [migrasi](database/migration.md), [arsitektur](architecture/overview.md), [pengujian](testing/strategy.md).

> **NO-GO artinya:** latihan/persetujuan migrasi produksi dan tujuh alias nama-HTML unresolved belum selesai. Kontrak token/respons Google Apps Script repositori sudah diimplementasikan, deployment terproteksi telah dipublikasikan, dan satu smoke test nyata sintetis daftar/foto telah lolos; persetujuan operator produksi, penyediaan dan rotasi Script Property, serta inspeksi status berbagi Drive dari unggahan asli tetap terbuka. Topologi/konfigurasi produksi, latihan backup/restore MongoDB yang disetujui untuk produksi, rencana terpisah backup/restore/retensi volume gambar `uploads_data` yang disetujui, serta bukti pemindaian/publikasi/deployment gambar produksi juga tetap terbuka. Tidak ada deployment produksi yang diklaim.

## 1. Cakupan dan invarian yang tidak bisa ditawar

Implementasi mencakup frontend, backend, model MongoDB, migrasi/impor/ekspor terkontrol, sinkronisasi tamu, kontrol keamanan, serta perkakas test/gate repositori.

### 1.1 Baseline sumber yang terverifikasi

| Sumber | Baseline terverifikasi | Otoritas |
|---|---|---|
| `.temp/sigap/Manajemen Trafo (SupaBase).csv` | 1.238 catatan trafo | Master trafo kanonik |
| `.temp/sigap/Data Pelanggan (SupaBase).csv` | 68.742 catatan pelanggan; kompatibel CP1252 | Jalur impor pelanggan kanonik |
| `.temp/sigap/Data Pelanggan.xlsx` | 68.742 catatan pelanggan ekuivalen | Cross-check untuk populasi pelanggan yang sama |
| `.temp/sigap/SIGAP ULP LABUHAN.html` | 53 nama trafo berisi 106 objek periode | Sumber pengukuran dan terminologi UI |
| `.temp/sigap/` secara keseluruhan | Enam file yang disediakan | Ground truth read-only |

Empat puluh enam nama HTML direkonsiliasi secara langsung dan menghasilkan 92 catatan periode yang memenuhi syarat. Tujuh nama tetap unresolved dan menghasilkan 14 catatan periode unresolved sampai alias eksplisit disetujui.

### 1.2 Invarian

1. `.temp/sigap/` tetap read-only. Impor runtime menggunakan salinan yang distage terpisah dan tidak pernah menulis kembali ke file yang disediakan.
2. Feeder, kapasitas, kapasitas numerik, tarif, daya, tanggal/waktu pengukuran, dan nilai eksternal yang hilang tetap null. Tidak ada fakta sumber yang dikarang.
3. CSV trafo menang dalam konflik master data. CSV pelanggan adalah kanonik dan XLSX direkonsiliasi baris demi baris dengannya.
4. Koordinat GeoJSON adalah `[longitude, latitude]`; koordinat sumber mentah tetap tersedia untuk audit.
5. Parser CSV pelanggan memahami CP1252 dan mematuhi RFC 4180, termasuk delimiter yang dikutip di dalam kolom.
6. ID pelanggan tetap string 12 digit dengan nol di depan. Daya pelanggan mempertahankan teks sumber dan nilai VA integer yang terskala dengan benar.
7. File CSV dan XLSX pelanggan menggambarkan satu populasi. Ketidakcocokan adalah kegagalan validasi, bukan instruksi penggabungan.
8. HTML memiliki 53 nama trafo dan 106 objek periode. Hanya 92 catatan periode memenuhi syarat dari 46 nama yang direkonsiliasi yang boleh dilampirkan secara otomatis; 14 catatan dari tujuh nama tetap unresolved menunggu alias.
9. Identitas tampilan trafo adalah trim + NFC; identitas bisnis adalah NFC + trim + Unicode full case folding `nameKey`. Kunci ini unik dan digunakan secara konsisten oleh pencocokan migrasi/impor.
10. Autentikasi menggunakan session opaque sisi server yang dapat dicabut. Method unsafe memerlukan token CSRF yang terikat session dan `Origin` yang diizinkan.
11. Impor dipratinjau sepenuhnya, dipersistenkan dalam `ImportJob` berumur pendek, dan di-commit sebagai upsert yang tervalidasi. State pratinjau tidak hanya disimpan di memori proses.
12. Sinkronisasi Google hanya diinisiasi oleh backend. URL eksternal dan kredensial daftar/relay terpisah tidak pernah dikembalikan ke browser.
13. Ekspor tidak dipotong secara diam-diam. Maksimum yang diimplementasikan adalah 100.000 baris dan ekspor yang melebihi batas gagal secara eksplisit. Ekspor juga memiliki batas maksimum 64 MiB byte keluaran, di-stream dari file sementara terbatas alih-alih di-buffer di memori, dan ekspor konkuren dibatasi.
14. Dokumentasi membedakan perilaku repositori yang sudah diimplementasikan, bukti terisolasi, dan gate eksternal/produksi yang unresolved.

## 2. Model delivery dan status saat ini

```mermaid
flowchart TD
    P0["Phase 0\nAudit dan profil sumber"] --> P1["Phase 1\nKontrak dan keputusan"]
    P1 --> P2["Phase 2\nFondasi runtime dan keamanan"]
    P2 --> P3["Phase 3\nMigrasi dan mesin impor"]
    P3 --> P4["Phase 4\nAPI domain dan frontend"]
    P2 --> P5["Phase 5\nDashboard, impor/ekspor, integrasi"]
    P4 --> P6["Phase 6\nVerifikasi sistem"]
    P5 --> P6
    P3 --> P6
    P6 --> P7["Phase 7\nDeployment dan rilis"]
    P7 --> OPS["Operasional, pemantauan, backup/restore"]

    P0 -->|"Selesai"| S0["Baseline historis dipertahankan"]
    P1 -->|"Diimplementasikan; direkonsiliasi"| S1["Dokumentasi kontrak"]
    P2 -->|"Diimplementasikan"| S2["Fondasi keamanan/runtime"]
    P3 -->|"Diimplementasikan; bukti terisolasi"| S3["Mesin migrasi/impor"]
    P4 -->|"Diimplementasikan"| S4["API domain/frontend"]
    P5 -->|"Kontrak diimplementasikan; deployment dipublikasikan & smoke test sekali"| S5["Dashboard/integrasi"]
    P6 -->|"Gate repositori lolos; bukti produksi terbuka"| S6["NO-GO"]
    P7 -->|"Runtime lokal lolos; gate produksi terbuka"| S7["NO-GO"]
```

| Phase | Tujuan historis | State repositori saat ini | Batas rilis |
|---|---|---|---|
| 0 | Audit/profil sumber | Selesai dan dipertahankan sebagai bukti historis | Tidak menyiratkan implementasi saat ini telah lolos |
| 1 | Kontrak/keputusan | Kumpulan dokumentasi terimplementasi yang direkonsiliasi dengan kode | Persetujuan konfigurasi produksi tetap terpisah |
| 2 | Fondasi runtime/data/keamanan | Diimplementasikan di working tree | Review secret/konfigurasi produksi tetap terbuka |
| 3 | Migrasi/impor yang memahami encoding | Diimplementasikan; bukti dry-run terisolasi dan bukti identitas ada | Latihan/persetujuan target produksi terbuka |
| 4 | API domain/frontend | Diimplementasikan di working tree | Bukti smoke/kinerja produksi terbuka |
| 5 | Dashboard, impor/ekspor, integrasi Google | Kontrak token/respons repositori diimplementasikan; deployment terproteksi dipublikasikan dan satu smoke test nyata sintetis lolos | Persetujuan operator, penyediaan/rotasi Script Property produksi, dan inspeksi status berbagi Drive unggahan asli terbuka |
| 6 | Verifikasi sistem | Matriks test/gate repositori ada dan memiliki bukti terkini | Backup/restore, review ancaman produksi, dan pengecualian rilis terbuka |
| 7 | Deployment terkontainerisasi/kontrol rilis | Artefak Docker/Compose/Nginx/CI/rilis ada; build image lokal disposable dan health runtime Compose lolos | Pemindaian/publikasi image produksi, topologi, dan bukti deployment tetap terbuka |

## 3. Deliverable dan gate yang sudah diimplementasikan

### Phase 0 — Audit dan baseline bukti

**Status:** Selesai.

Inventaris sumber, hash, profil encoding/jumlah, analisis konflik, temuan pra-implementasi, dan blocker eksternal tetap berada di [audit Phase 0](audit/phase-0-audit.md). Temuan implementasi asli audit tersebut bersifat historis dan tidak ditulis ulang seolah-olah working tree saat ini masih memuat cacat-cacat itu.

### Phase 1 — Baseline dokumentasi dan kontrak

**Status:** Diimplementasikan dan direkonsiliasi.

Deliverable:

- envelope REST yang tepat, kontrak endpoint, kode status/error, paginasi, dan perilaku auth/CSRF;
- definisi koleksi Mongoose yang diimplementasikan, nullability, index, perilaku TTL, dan relasi data;
- arsitektur frontend/backend/basis data/integrasi yang diimplementasikan;
- architecture decision record dengan konsekuensi dan alternatif yang ditolak; dan
- indeks dokumentasi dengan tautan relatif.

Gate G1 terpenuhi di level repositori: terminologi API/skema/arsitektur/ADR selaras, diagram berupa Mermaid, dan keputusan eksternal yang unresolved tidak disajikan sebagai fakta yang sudah diimplementasikan.

### Phase 2 — Fondasi runtime, data, dan keamanan

**Status:** Diimplementasikan di working tree.

1. Validasi environment tidak memiliki fallback secret produksi maupun password default administrator yang dapat digunakan.
2. Model Mongoose yang ketat, validasi, dan index mengimplementasikan kunci kanonik.
3. Session opaque menggunakan penyimpanan token-hash HMAC-SHA-256, kedaluwarsaan, pencabutan, logout, pencabutan saat perubahan password, CSRF independen yang terikat session, pemeriksaan origin eksak, dan allowlist CORS origin eksak.
4. Envelope sukses/error dan `X-Request-ID` distandarkan.
5. `/api/health` dan `/api/ready` tidak membuka secret apa pun.
6. Startup produksi memverifikasi identitas trafo kanonik dan index unik sebelum menerima traffic.

Bukti Gate G2 diwakili oleh suite unit/integration dan gate statis. Konfigurasi produksi tetap gate rilis terpisah.

### Phase 3 — Migrasi dan mesin impor yang memahami encoding

**Status:** Diimplementasikan; bukti latihan terisolasi ada; latihan produksi belum selesai.

1. Perkakas migrasi membaca atau men-stage data sumber tanpa memodifikasi `.temp/sigap/`.
2. Parsing CSV trafo menangani BOM UTF-8, delimiter titik koma, CRLF, dan WKT `POINT (longitude latitude)`.
3. Parsing CSV pelanggan menangani CP1252, delimiter titik koma, CRLF, quoting RFC 4180, dan notasi ribuan Indonesia.
4. Parsing XLSX merekonsiliasi setiap baris pelanggan dengan populasi CSV kanonik.
5. Ekstraksi HTML mempertahankan tanggal/waktu yang null dan mencatat 53 nama/106 objek periode, 46 nama yang direkonsiliasi/92 catatan periode memenuhi syarat, dan 7 nama unresolved/14 catatan periode unresolved.
6. Job pratinjau yang dipersistenkan menyimpan pemilik, hash sumber, artefak diff, hash token, issue, kedaluwarsaan, dan progres.
7. Commit menggunakan pemeriksaan pemilik/token/hash/state, lease 15 menit yang dapat diperbarui, batch 1.000 baris, deteksi konflik, penyimpanan hasil yang idempoten, dan resolusi alias eksplisit untuk nama yang unresolved.

Gate G3 tetap terbuka untuk produksi karena dry-run target produksi dan persetujuannya belum dilakukan.

### Phase 4 — API domain dan integrasi frontend

**Status:** Diimplementasikan di working tree.

1. Endpoint autentikasi/profil, dashboard, trafo/anomali, pengukuran, pelanggan, tamu, impor, alias, dan ekspor mengikuti kontrak API.
2. Operasi daftar/pencarian menggunakan paginasi sisi basis data yang terbatas.
3. Tulis trafo/pengukuran/pelanggan mengimplementasikan semantik penggantian dan null yang terdokumentasi.
4. Klien API frontend menangani envelope, CSRF, error permintaan, kedaluwarsaan session, dan unduhan file.
5. Dashboard/Leaflet menggunakan titik GeoJSON backend `[longitude, latitude]`.
6. Frontend menggunakan `/transformers/anomalies` untuk tampilan anomali dan tidak memfilter seluruh populasi trafo di browser.
7. **Data Pelanggan** dan **Daftar Tamu** adalah halaman terpisah: CRUD/pencarian/paginasi/impor/ekspor pelanggan terpisah dari sinkronisasi tamu read-only, ekspor, dan state `Foto Dokumentasi`.

Gate G4 didukung oleh test backend/frontend dan bukti Playwright saat ini. Review kinerja dan aksesibilitas serupa produksi tetap terbuka.

### Phase 5 — Dashboard, impor/ekspor, dan integrasi eksternal

**Status:** Kontrak repositori dan penanganan respons diimplementasikan; deployment terproteksi dipublikasikan dan satu smoke test nyata sintetis daftar/foto telah lolos. Persetujuan operator eksternal, penyediaan/rotasi Script Property produksi, dan inspeksi status berbagi Drive unggahan asli tetap terbuka.

1. Ringkasan dashboard, pratinjau anomali, dan data peta menggunakan periode yang dipilih dan populasi trafo kanonik.
2. UI pratinjau/commit impor terikat pada job yang dipersistenkan dan token sekali pakai.
3. Ekspor trafo, pelanggan, dan tamu lengkap dalam batas 100.000 baris; CSV menggunakan titik koma, BOM UTF-8, dan output yang aman untuk spreadsheet.
4. Sinkronisasi Google hanya di server, terbatas, ketat per catatan, idempoten berdasarkan fingerprint, dan tidak meng-insert baris fallback.
5. Hasil sinkronisasi membedakan catatan yang fetched, inserted, duplicate-skipped, dan rejected.
6. Branch daftar dan relay foto Apps Script menggunakan token server-only yang terpisah. Runtime menegakkan panjang minimum, independensi, kewajiban token daftar produksi, token relay opsional, dan kontrak konfigurasi inline/file-backed.
7. Sumber Apps Script repositori dan backend mengimplementasikan kebijakan redirect yang sempit, desain relay foto in-place yang lazy, penyimpanan salinan lokal, budget gambar agregat, serta isolasi kegagalan/coba ulang per gambar.
8. Byte foto tamu tetap di volume unggahan persisten, sementara MongoDB hanya menyimpan metadata dan browser hanya menerima URL salinan lokal yang dilindungi.

Gate G5 tetap terbuka sampai pemilik integrasi menyetujui kontrak respons/deployment untuk produksi, menyediakan dan merotasi kedua Script Property di host produksi, memverifikasi penegakan autentikasi langsung dan status berbagi Drive unggahan asli, serta mencatat hasil smoke test sintetis daftar/foto produksi. Deployment terproteksi telah dipublikasikan dan satu smoke test sintetis telah lolos, tetapi implementasi repositori saja tidak menutup gate tersebut.

### Phase 6 — Verifikasi sistem dan kesiapan rilis

**Status:** Test repositori dan gate statis lolos dalam catatan bukti saat ini; bukti rilis produksi belum lengkap.

Matriks saat ini mencakup pemeriksaan lint, typecheck, unit, integration, contract, script, build, frontend, end-to-end/visual, keamanan/lisensi, dan ground-truth. Lihat [strategi pengujian](testing/strategy.md) untuk jumlah pasti dan batas bukti concurrent-test.

Masih diperlukan untuk produksi:

1. latihan backup/restore dan rollback migrasi yang disetujui;
2. review ancaman/konfigurasi produksi dengan setiap placeholder diganti;
3. bukti latensi/query-plan skala produksi dan render peta;
4. kebijakan retensi/ekspor/audit PII yang disetujui;
5. disposisi setiap temuan kontrol keamanan/rilis; dan
6. persetujuan eksplisit atas migrasi produksi dan alias yang unresolved.

### Phase 7 — Deployment terkontainerisasi dan rollout terkontrol

**Status:** Artefak repositori ada. Build image backend/frontend lokal disposable plus health check runtime Compose dipertahankan sebagai bukti historis 27 November; itu bukan hasil ekspansi 16 Desember. Tidak ada klaim publikasi, pemindaian, deployment image produksi, atau operasi eksternal.

1. Dockerfile frontend/backend, topologi Compose, konfigurasi Nginx, workflow CI/kontrol rilis, dan perkakas backup/restore ada di working tree.
2. Topologi yang direncanakan mengisolasi MongoDB di jaringan internal dan mempersistenkan data basis data/unggahan.
3. Urutan rilis adalah: verifikasi artefak → buat/verifikasi backup → deploy → health/readiness → dry run migrasi → migrasi yang disetujui → rekonsiliasi/smoke → traffic/pemantauan.
4. Digest image sebelumnya dan konfigurasi yang kompatibel tetap tersedia untuk rollback aplikasi; state skema/data yang tidak kompatibel memerlukan restore snapshot yang terverifikasi.

Pemeriksaan build/runtime G7 lokal level repositori yang historis lolos pada checkpoint tersebut. Gate G7 tetap **tidak tertutup untuk produksi** karena pemeriksaan build/runtime kandidat rilis saat ini, digest/pemindaian image yang disetujui, topologi/konfigurasi produksi, latihan deployment, dan bukti rollback masih belum ada. Tidak ada endpoint produksi yang telah di-deploy.

## 4. Strategi migrasi data

### 4.1 Otoritas dan aturan konflik

| Domain data | Otoritas kanonik | Aturan konflik |
|---|---|---|
| Identitas trafo, feeder, teks kapasitas, koordinat | CSV trafo | Nilai CSV menang; HTML hanya boleh memasok objek periode pengukuran yang tidak konflik. |
| ID pelanggan, nama, tarif, daya, alamat | CSV pelanggan | XLSX harus sama dengan CSV setelah normalisasi encoding/tipe yang dideklarasikan; perbedaan memblokir migrasi. |
| Nilai periode kelistrikan | HTML statis | Lampirkan hanya ketika nama trafo rekonsiliasi; pertahankan tanggal/waktu sumber yang null. |
| Nilai yang hilang | Ketiadaan dalam sumber | Simpan null; jangan pernah mengganti dengan default atau menyimpulkan nilai dari sumber lain. |
| Nama HTML-saja yang konflik | Tidak ada otoritas kanonik sampai disetujui | Biarkan catatan nama/periode tetap unresolved dan wajibkan catatan alias eksplisit. |

### 4.2 Urutan migrasi

```mermaid
flowchart TD
    S1["Sumber yang disediakan, read-only"] --> S2["Dry run spesifik sumber"]
    S2 --> T0["Stage trafo\nharapan baris sumber: 1.238"]
    T0 --> T1["Validasi BOM UTF-8, CSV titik koma,\nkeunikan nama, nullability, WKT"]
    T1 --> T2["Stage upsert trafo berdasarkan nameKey"]
    S2 --> C0["Stage CSV/XLSX pelanggan\nharapan baris sumber: 68.742 masing-masing"]
    C0 --> C1["Urai dan bandingkan setiap baris"]
    C1 --> C2["Stage upsert pelanggan berdasarkan customerId"]
    S2 --> M0["Stage HTML\n53 nama / 106 objek periode"]
    M0 --> M1["Resolusi 46 nama secara langsung"]
    M1 --> M2["Stage 92 catatan periode memenuhi syarat"]
    M0 --> M3["Biarkan 7 nama / 14 catatan unresolved"]
    T2 --> G1["Apply trafo yang disetujui"]
    C2 --> G2["Apply pelanggan yang disetujui"]
    M2 --> G3["Apply pengukuran memenuhi syarat yang disetujui"]
    G1 --> V["Rekonsiliasi pasca-tulis"]
    G2 --> V
    G3 --> V
```

### 4.3 Identitas trafo

Pasangan tampilan/bisnis kanonik adalah:

- `name`: trim + Unicode NFC;
- `nameKey`: NFC + trim + Unicode full case folding.

Perintah persisnya adalah:

```bash
npm run migrate:transformer-name-keys
```

Perintah ini default dry-run dan mendukung `--apply` dan `--report`.

- Kunci hilang/tidak cocok: `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`.
- Kunci kanonik duplikat: `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`; batalkan tanpa menggabungkan atau menghapus catatan.
- Index kanonik: `transformer_name_key_unique` pada `{nameKey: 1}`.
- Startup produksi menggunakan analisis readiness yang sama dan gagal secara fail-closed sebelum menerima traffic.

### 4.4 Aturan transformasi trafo/pelanggan

1. Decode CSV trafo sebagai UTF-8 dengan BOM dan urai catatan berdelimiter titik koma dengan parser CSV yang patuh standar.
2. Biarkan feeder/kapasitas yang tidak ada bernilai null; pertahankan label kapasitas asli.
3. Isi `capacityKva` hanya untuk satu nilai numerik positif yang tidak ambigu atau pemetaan eksplisit yang disetujui. Label gabungan tetap mentah dengan kapasitas numerik null.
4. Urai WKT `POINT (longitude latitude)` tanpa membalik urutan kanonik dan pertahankan `rawCoordinates`.
5. Validasi bujur/lintang yang berhingga dan envelope yang diaudit: bujur `98.631590–98.731016`, lintang `3.639622–3.735425`.
6. Decode CSV pelanggan sebagai CP1252 dan tolak decode yang tidak valid.
7. Urai catatan RFC 4180 berdelimiter titik koma sehingga titik koma internal yang dikutip tetap satu kolom.
8. Validasi `customerId` sebagai tepat 12 digit ASCII dan simpan sebagai string.
9. Pertahankan teks daya mentah dan turunkan VA integer dengan aturan ribuan Indonesia yang eksplisit.
10. Biarkan tarif, daya, atau alamat yang hilang bernilai null.
11. Bandingkan setiap baris CSV dengan XLSX; XLSX tidak boleh overriding CSV secara diam-diam.
12. Upsert berdasarkan `customerId` yang unik.

### 4.5 Aturan pengukuran dan alias

1. Ekstrak 53 nama trafo dan 106 objek periode; pertahankan `updatedAt`/`updatedTime` sumber yang tidak ada sebagai null.
2. Cocokkan 46 nama secara langsung ke ID trafo kanonik menggunakan aturan nama ternormalisasi yang disetujui.
3. Jangan membuat trafo untuk nama yang hanya ada di HTML.
4. Upsert paling banyak satu pengukuran saat ini per `(transformerId, period)`.
5. Biarkan tujuh nama/14 catatan periode ini unresolved sampai alias eksplisit disetujui:
   - `ML Pancing 1 6`
   - `ML Pancing V 1`
   - `ML Pancing V 2`
   - `ML Pancing V 3`
   - `ML Pancing V 4`
   - `ML.592`
   - `PDAM TIRTANADI`
6. Registry alias menyimpan `aliasName`, `aliasKey` unik, `transformerId`, `reason`, `approvedBy`, `approvedAt`, `source`, dan `sourceVersion`.

### 4.6 Idempotensi, checkpoint, dan rollback

- Kunci stabil adalah `nameKey` trafo, `customerId` pelanggan, `(transformerId, period)` pengukuran, dan `aliasKey` alias.
- Tulis menggunakan batch terbatas dan melaporkan progres yang sesuai untuk coba ulang.
- Menjalankan ulang terhadap sumber yang tidak berubah tidak membuat catatan kanonik duplikat dan tidak ada pembaruan yang tidak disengaja.
- Tulis pertama ke produksi memerlukan snapshot pra-migrasi yang terverifikasi.
- Rollback aplikasi dan rollback data adalah keputusan terpisah. Restore snapshot ketika kompatibilitas aplikasi sebelumnya tidak dapat dibuktikan.
- Rollback tidak pernah menghapus atau memodifikasi `.temp/sigap/`.

## 5. Matriks test

| Area | Kasus representatif | Oracle/bukti | State saat ini |
|---|---|---|---|
| Sumber trafo | 1.238 baris; feeder/kapasitas kosong; kapasitas gabungan; urutan WKT | Hitung/validasi dry-run | Bukti terisolasi |
| Encoding pelanggan | CP1252; decoding tidak valid; titik koma dikutip; CRLF | Fixture parser dan perilaku RFC 4180 | Unit/integration test |
| Daya pelanggan | `900`; `1.300`; hilang/ambigu | Teks mentah tidak berubah; VA terskala tepat; yang hilang null | Unit/integration test |
| Ekuivalensi pelanggan | Setiap baris CSV/XLSX; kolom yang berubah | Setiap perbedaan memblokir migrasi | Bukti terisolasi nol-ketidakcocokan |
| Pengukuran HTML | 53 nama/106 objek periode; 46/92 memenuhi syarat; 7/14 unresolved; tanggal/waktu null | Laporan rekonsiliasi tepat | Bukti terisolasi |
| Identitas trafo | Kunci hilang; kunci duplikat; rencana/apply index | Kode error tepat; tanpa merge/delete | Unit/integration + bukti terisolasi |
| Siklus hidup impor | Pratinjau penuh; baris tidak valid; job kedaluwarsa/user salah/sumber berubah | Pemilik/hash/token/state job yang dipersistenkan | Integration test |
| GeoJSON | `[longitude, latitude]`; pasangan tidak valid; envelope teraudit | Titik yang benar atau error eksplisit | Unit/integration test |
| Keunikan pengukuran | Trafo/periode yang sama berulang | Satu dokumen saat ini per periode | Integration test |
| Session/CSRF/Origin | Login/logout/kedaluwarsaan/pencabutan; token/cookie/session tidak cocok; origin | Route terproteksi ditolak kecuali kasus valid | Unit/integration test |
| Envelope/paginasi | Sukses/error; page/pageSize; urutan tetap | Gate kontrak API dan perilaku integration | Contract gate + test |
| Analisis kelistrikan | Batas ketat 10/15/20/40/80; input hilang | Perhitungan dan status yang sadar-null | Unit/kontrak test frontend |
| Dashboard/anomali | Periode terpilih; jumlah; endpoint anomali | Rekonsiliasi dengan query terfilter | Unit/integration/frontend test |
| Ekspor | Populasi penuh; teks seperti formula; batas terlampaui | Jumlah baris lengkap; BOM/CSV aman; error eksplisit | Integration test |
| Sinkronisasi tamu/relay foto | Branch token daftar/relay terpisah; valid/duplikat/rusak/timeout/konfigurasi; kasus redirect resmi; pemetaan relay-error; penyimpanan lokal/akses admin; isolasi kegagalan/coba ulang; budget 50-upaya/30-detik | Tanpa fallback; jumlah ketat; tanpa tautan/biner publik di MongoDB; kegagalan gambar diringkas | Unit/integration test |
| Frontend | Login, session kedaluwarsa, error API, peta, form, impor; halaman pelanggan/tamu terpisah; state `Foto Dokumentasi` | Bukti component/E2E/visual | Frontend + Playwright |
| Kontrol keamanan/rilis | CORS, batas, pemeriksaan dependensi/lisensi/kontrol | Tanpa CORS wildcard; disposisi temuan yang disetujui | Gate repositori |
| Deployment kontainer | Build image, health, migrasi, smoke, rollback | Rekaman CI/rilis dan latihan restore | **Build/runtime lokal lolos; publikasi/deployment produksi terbuka** |

Matriks ini mendefinisikan cakupan dan bukti; matriks ini tidak mengubah gate produksi yang terbuka menjadi lolos.

## 6. Gate deployment dan rollback

### 6.1 Gate pra-deployment

- Domain produksi, DNS, firewall, TLS, dan kepemilikan VPS disetujui.
- Topologi MongoDB, kredensial, jadwal backup, retensi, dan target restore disetujui.
- Base image kontainer dan versi runtime di-pin dan didukung.
- Secret runtime diinjeksikan dari secret store yang disetujui; tidak ada secret default/pengembangan yang diterima di produksi.
- Dry run migrasi target produksi ditinjau terhadap 1.238 catatan trafo, 68.742 catatan pelanggan, 53 nama/106 objek periode, serta hasil rekonsiliasi 46/92 ditambah 7/14.
- Identitas trafo kanonik dan ter-index unik.
- Tujuh nama yang unresolved diselesaikan atau secara eksplisit dikecualikan oleh pemilik data.
- Backup MongoDB telah dibuat dan berhasil di-restore di target terisolasi.
- Jika penyimpanan avatar, foto trafo, atau foto tamu produksi diaktifkan, tersedia snapshot `uploads_data` yang konsisten dan terpisah, latihan restore volume gambar terisolasi, salinan terenkripsi off-host, dan keputusan retensi live-file/backup yang disetujui. Bukti backup MongoDB tidak memenuhi gate ini.
- CI hijau, artefak dipindai, dan kandidat rilis diidentifikasi oleh digest yang immutable.

### 6.2 Alur rollout

```mermaid
flowchart TD
    A["Setujui kandidat rilis"] --> B["Buat dan verifikasi backup pra-rilis"]
    B --> C["Deploy image backend/frontend\nPertahankan image sebelumnya tetap tersedia"]
    C --> D["Jalankan pemeriksaan readiness"]
    D --> E["Jalankan dry run migrasi"]
    E --> F{"Dry run cocok dengan jumlah\ndan diff yang disetujui?"}
    F -->|Tidak| R["Berhenti; amankan backup\nSelidiki tanpa tulis ke produksi"]
    F -->|Ya| G["Apply migrasi yang disetujui\ndengan checkpoint"]
    G --> H["Jalankan smoke test API dan UI"]
    H --> I{"Pemeriksaan health dan rekonsiliasi\nlolos?"}
    I -->|Tidak| RB["Eksekusi keputusan rollback"]
    I -->|Ya| J["Alihkan traffic dan amati"]
    RB --> K["Restore image aplikasi sebelumnya"]
    RB --> L{"Migrasi basis data\nmemerlukan restore?"}
    L -->|Ya| M["Restore backup pra-rilis yang terverifikasi"]
    L -->|Tidak| N["Biarkan skema/data tetap kompatibel\ndan deploy rilis perbaikan ke depan"]
    K --> O["Verifikasi pemulihan dan tutup rollout"]
    M --> O
    N --> O
```

### 6.3 Pemicu rollback wajib

- Kegagalan health/readiness, kenaikan rate 5xx, kegagalan autentikasi, atau kegagalan rekonsiliasi integritas data.
- Tulis tanpa otorisasi, business key duplikat, ekspor terpotong, atau penggantian nilai sumber yang tidak terduga.
- Hash commit impor, pemilik, state job, atau diff yang diharapkan tidak cocok dengan pratinjau yang disetujui.
- Integritas backup atau restore tidak dapat ditegakkan.

### 6.4 Batasan rollback

- Rollback aplikasi menggunakan digest image immutable yang telah dicatat sebelumnya.
- Migrasi skema/data di-rollback dengan me-restore snapshot pra-migrasi terverifikasi ketika aplikasi sebelumnya tidak kompatibel. Down-migration destruktif tidak diasumsikan.
- Prosedur rollback tidak memodifikasi `.temp/sigap/`.
- Jumlah, business key, autentikasi, dan perilaku dashboard read-only diverifikasi ulang sebelum traffic normal dilanjutkan.

### 6.5 Otomasi kontrol rilis yang diimplementasikan

Repositori mengimplementasikan bagian mekanis dari alur rollout; persetujuan manusia dan infrastruktur masih terbuka.

| Kontrol | Implementasi | Perilaku saat gagal |
|---|---|---|
| Penandatanganan manifest rilis | `scripts/create-release-manifest.js` menandatangani manifest dengan kunci operator; job publish mewajibkan `RELEASE_MANIFEST_SIGNING_KEY_B64` dan menolak manifest yang tidak ditandatangani | Job publish gagal sebelum artefak rilis ada |
| Verifikasi signature | `scripts/validate-release-manifest.js` memverifikasi signature detached dengan kunci publik operator; job deploy selalu menetapkan `REQUIRE_RELEASE_MANIFEST_SIGNATURE=true` | Rollout ditolak untuk signature yang hilang, kunci salah, atau direkayasa |
| Integritas bundle | `SHA256SUMS` wajib dalam bundle rilis, dan checksum manifest yang dicatat diverifikasi terhadap byte arsip aktual | Verifikasi bundle dan gate manifest gagal secara fail-closed |
| Pemindaian image yang dipublikasikan | Job publish memindai digest backend/frontend yang tepat dipublikasikan dengan image Trivy yang di-pin dan direferensikan digest | Job publish gagal pada setiap temuan HIGH/CRITICAL |
| Himpunan image yang disetujui di host | `scripts/verify-host-image-set.sh` membandingkan himpunan image Compose efektif dengan digest di manifest bertanda tangan; rollout lebih dulu menghapus keempat variabel image dari lingkungan sekitar | Rollout ditolak ketika host akan men-deploy image yang tidak disetujui |
| Referensi rollback | `scripts/prepare-release-env.sh` mencatat himpunan lengkap empat image (backend, frontend, MongoDB, Caddy) dari revisi sebelumnya; himpunan yang tidak lengkap ditolak | Rollout ditolak kecuali referensi rollback lengkap ada, atau instalasi awal dicatat secara eksplisit |

Kontrol-kontrol ini diverifikasi oleh suite script kontrol rilis dan oleh simulasi rilis end-to-end lokal. Kontrol ini tidak menggantikan persetujuan produksi, pasangan kunci penandatanganan, penyiapan VPS/TLS, atau environment dan ruleset `production` GitHub remote, yang belum ada.

## 7. Catatan bukti historis 27 November 2026

Baris-baris di bagian ini adalah checkpoint historis, bukan bukti ekspansi saat ini. Hasil ekspansi SIGAP 16 Desember 2026 tercatat di [bagian 11.5 strategi pengujian](testing/strategy.md#115-validasi-ekspansi-sigap-16-desember-2026).

| Bukti | Hasil | Cakupan |
|---|---|---|
| Dry run migrasi agregat | Lolos di DB terisolasi `sigap_ulp_labuhan_migration_dry_run`; 70.033 catatan sumber dibaca; 0 tidak valid; 69.980 upsert trafo/pelanggan terencana; 106 objek periode; 92 memenuhi syarat/14 unresolved; 0 ketidakcocokan CSV/XLSX; 0 tulis | Terisolasi saja |
| Dry run identitas trafo | Lolos terhadap DB kosong terisolasi: 0 pembaruan tertunda/duplikat; rencana untuk `transformer_name_key_unique` | Terisolasi saja |
| Apply identitas trafo | Lolos pada DB legacy terisolasi; `Trafo Legacy` → `trafo legacy`, `Café Trafo` → `café trafo`; index unik dibuat | Terisolasi saja |
| Skenario identitas duplikat | Exit 1; kedua catatan dipertahankan tidak berubah dan tanpa `nameKey`; tanpa index kanonik; tanpa merge/penghapusan | Terisolasi saja |
| Playwright E2E/visual | 4/4 lolos pada Chromium desktop/mobile menggunakan DB MongoMemoryServer terisolasi `sigap_ulp_labuhan_e2e` | Rerun historis; listener Mongo terisolasi disediakan di 127.0.0.1:27018 |
| Matriks test/gate repositori | Suite root agregat 272/272 (31 file) dan frontend 39/39 lolos; gate lint/typecheck/build/kontrak API/keamanan/lisensi/action-pin/ground-truth lolos; actionlint, `bash -n`, Gitleaks, pemindaian filesystem dan image Trivy, parse Mermaid, dan pemeriksaan tautan Markdown lolos | Checkpoint repositori historis saja |
| Build image Docker | Lolos untuk image backend/frontend disposable di bawah project Compose `sigap-validation`, dibangun ulang dari tree final saat itu setelah hardening ekspor/alias/rilis | Build lokal historis saja; tanpa publikasi image produksi |
| Runtime Docker | Lolos pada tree saat itu: kontainer MongoDB, backend, dan frontend sehat; `/healthz` frontend dan `/api/ready` backend mengembalikan `200` | Runtime lokal disposable historis saja; tanpa deployment produksi |
| Pemindaian image kontainer dan dependensi | Lolos: Trivy 0.58.1 (digest ter-pin) melaporkan 0 temuan HIGH dan 0 CRITICAL untuk filesystem dan untuk kedua image aplikasi yang dibangun ulang saat itu | Pemindaian lokal historis saja; pemindaian image produksi tetap berjalan di CI dan workflow deploy |
| Migrasi/deployment produksi | Tidak dilakukan pada checkpoint itu dan tetap tidak diklaim | Secara eksplisit tidak diklaim |

## 8. Keputusan unresolved yang eksplisit

Ini adalah blocker atau keputusan produk yang terbatas, bukan fakta yang diasumsikan. Masing-masing memiliki perilaku aman saat ini.

| ID | Keputusan yang diperlukan | Peran yang bertanggung jawab | Memblokir | Perilaku aman saat ini |
|---|---|---|---|---|
| UD-01 | Setujui trafo/alias kanonik untuk masing-masing dari tujuh nama HTML unresolved | Pemilik data dan pemilik operasional | Migrasi pengukuran untuk 14 catatan periode | Biarkan 7 nama/14 catatan unresolved; lampirkan hanya 46 nama/92 catatan memenuhi syarat |
| UD-02 | Setujui kontrak respons/deployment Apps Script untuk produksi; sediakan dan rotasi Script Property di host produksi; verifikasi penegakan autentikasi langsung dan status berbagi Drive unggahan asli; jalankan smoke test sintetis daftar/foto produksi | Pemilik integrasi dan operator akun Google | Sinkronisasi tamu terproteksi produksi | **Kontrak autentikasi/respons repositori diimplementasikan:** token daftar/relay terpisah, penanganan respons ketat, redirect aman, relay foto in-place lazy, penyimpanan foto lokal, isolasi kegagalan, dan perilaku daftar fail-closed ada di tree. Deployment terproteksi dipublikasikan dan satu smoke test nyata sintetis daftar/foto telah lolos; persetujuan dan penyediaan produksi tetap terbuka. |
| UD-03 | Pilih domain produksi, pemilik DNS, VPS, cakupan firewall, dan pemilik perpanjangan TLS | Pemilik operasional | Deployment produksi | Jangan mengekspos endpoint produksi |
| UD-04 | Pilih topologi MongoDB, kredensial, jadwal backup, retensi, dan target restore | Pemilik operasional dan peran DBA | Migrasi data/operasi produksi | Gunakan hanya basis data terisolasi non-produksi |
| UD-05 | Setujui akses, ekspor, audit, dan kebijakan retensi PII pelanggan | Pemilik tata kelola data | Akses/ekspor pelanggan produksi | Batasi ke peran minimum yang diperlukan dan jangan perluas ekspor |
| UD-06 | Konfirmasi versi Node.js, MongoDB, Mongoose, dan base image kontainer yang didukung untuk produksi | Pemilik engineering | Komitmen dukungan produksi | Gunakan floor engine repositori hanya untuk pengembangan |
| UD-07 | Putuskan apakah retensi pengukuran historis diperlukan di luar dokumen periode saat ini | Pemilik produk dan data | Fitur riwayat pengukuran di masa depan | Simpan satu dokumen saat ini per trafo/periode |
| UD-08 | Kebijakan pembuatan akun administratif | Pemilik keamanan | — | **Selesai di implementasi:** hanya `superadmin` terautentikasi yang boleh membuat administrator lain |
| UD-09 | Batas jumlah baris ekspor | Pemilik produk dan operasional | — | **Diimplementasikan:** maksimum 100.000 baris untuk semua jenis ekspor; himpunan yang lebih besar gagal secara eksplisit. Batas maksimum 64 MiB byte keluaran, generasi streaming dari file sementara terbatas, dan batas ekspor konkuren diimplementasikan dalam kontrol yang sama |
| UD-10 | Setujui digest/pemindaian image produksi dan sediakan lingkungan eksekusi CI untuk validasi rilis | Pemilik engineering | Publikasi dan otomasi deployment produksi | Pertahankan batas project disposable; jangan buat klaim image/deployment produksi |
| UD-11 | Putuskan kontrol rate-limit khusus sinkronisasi tamu | Pemilik keamanan | Eksposur sinkronisasi tamu produksi | **Diimplementasikan:** rate limiter khusus per-pengguna/per-alamat (`429 RATE_LIMITED`) dan single-flight coalescing untuk sinkronisasi konkuren; peran/CSRF/origin dan panggilan upstream terbatas tetap ditegakkan |
| UD-12 | Setujui dan latih migrasi target produksi | Pemilik data, pemilik operasional, peran DBA | Tulis data produksi | Terus gunakan basis data terisolasi; rilis tetap NO-GO |
| UD-13 | Setujui dan latih backup/restore `uploads_data`, salinan off-host, dan retensi live-file/backup untuk foto avatar, trafo, dan tamu | Pemilik operasional, pemilik tata kelola data, dan peran DBA | Rilis gambar tamu/trafo/avatar produksi | Perkakas backup yang hanya MongoDB secara eksplisit tidak diperlakukan sebagai backup gambar; tidak ada foto tamu live yang dihapus oleh periode retensi yang disimpulkan; rilis gambar produksi tetap NO-GO |

## 9. Keputusan rilis

Repositori belum siap rilis. Keputusan rilis minimum memerlukan semua berikut:

1. dry run migrasi target produksi yang ditinjau dan disetujui dengan rekonsiliasi kunci/jumlah yang tepat;
2. identitas trafo kanonik ditambah index unik `transformer_name_key_unique` di target;
3. tujuh nama unresolved diselesaikan atau secara eksplisit dikecualikan;
4. kontrak respons/deployment Google Apps Script untuk produksi yang disetujui, Script Property yang disediakan dan dirotasi, deployment terproteksi yang dipublikasikan (dipublikasikan; satu hasil smoke sintetis dicatat), penegakan token langsung dan status berbagi Drive unggahan asli yang terverifikasi, serta hasil smoke sintetis daftar/foto produksi;
5. topologi produksi, secret, kebijakan PII, latihan backup/restore MongoDB, bukti terpisah backup/restore/retensi `uploads_data`, dan bukti kontrol rilis yang disetujui;
6. gate ESLint root yang bersih untuk revisi kandidat rilis yang tepat; dan
7. digest/pemindaian image produksi yang disetujui serta catatan deployment/latihan serupa produksi.

Sampai kondisi-kondisi itu terpenuhi dan dicatat, status rilis tetap **NO-GO**.