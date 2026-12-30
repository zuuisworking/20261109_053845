# Strategi Pengujian dan Gate Kualitas — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Testing Strategy and Quality Gates — SIGAP ULP Labuhan](../../testing/strategy.md).

**Status:** Matriks test/gate repository sudah ada. Catatan bukti ekspansi telah direkonsiliasi pada 16 Desember 2026; hasil 27 November dipertahankan di bawah sebagai bukti historis.
**Status rilis:** **NO-GO**. Bukti repository tidak menutup gate migrasi produksi, alias, integrasi eksternal, backup/restore MongoDB, backup/restore/retensi upload-volume privat, maupun gate gambar produksi/publikasi/deployment.
**Kontrak:** [kontrak API](../api/overview.md), [skema yang diimplementasikan](../database/schema.md), [panduan migrasi](../database/migration.md), [implementation plan](../implementation-plan.md).

## 1. Lapisan test

```mermaid
flowchart TD
    Static["Pemeriksaan statis\nESLint, TypeScript, API contract,\ngate security/license/action-pin"]
    Unit["Backend unit tests\nkalkulasi, parser, kanonikasi, helper keamanan"]
    Contract["Backend API/integration tests\nenvelope, status/error code, pagination,\nindex MongoDB dan alur kerja"]
    Script["Script test release-control\nbackup/restore, manifest, bundle, kontrol keamanan"]
    Frontend["Frontend unit/component tests\nAPI contract, CSRF, form, normalisasi"]
    E2E["Playwright end-to-end tests\nalur kerja operator di Chromium"]
    Visual["Playwright visual tests\nperbandingan login + layout responsif"]
    GroundTruth["Ground-truth verifier\ninventaris dan hash SHA-256"]
    Docker["Validasi container\nbuild image/kesehatan runtime"]

    Static --> Unit --> Contract --> Script
    Contract --> Frontend --> E2E --> Visual
    GroundTruth --> Docker
    Static --> Docker
```

Lapisan yang lebih rendah harus hijau sebelum lapisan yang lebih tinggi yang bergantung padanya diterima. Test yang dilewati (skipped) memerlukan pengecualian yang disetujui dengan owner dan penanganan risiko; itu bukan pass.

## 2. Inventaris fixture

Test dan rehearsal migrasi tidak boleh memodifikasi `.temp/sigap/`. Fixture dibuat sebagai data test yang disetujui secara eksplisit di direktori sementara/test.

| Profil fixture | Assertion yang wajib |
|---|---|
| CSV trafo | 1,238 baris sumber; UTF-8 BOM; titik koma/CRLF; feeder/kapasitas kosong; kapasitas compound; WKT longitude-first; envelope koordinat yang diaudit |
| CSV pelanggan | 68,742 baris sumber; byte CP1252; titik koma/CRLF; titik koma internal yang di-quote; ID tepat 12 digit; daya format ribuan Indonesia |
| XLSX pelanggan | 68,742 baris ekuivalen; daya numerik cocok setelah normalisasi yang dideklarasikan |
| Ekstrak pengukuran HTML | 53 nama trafo / 106 objek periode; 46 nama rekonsiliasi / 92 catatan periode eligible; 7 nama unresolved / 14 catatan periode unresolved; semua tanggal/waktu sumber null |
| Kasus unauthorized/negatif | Encoding invalid, header salah, key duplikat, daya malformed, field hilang, koordinat invalid, job impor kedaluwarsa/ditamper |
| Branch token list Google | Token list valid; token hilang/salah; token lebih pendek dari 32 karakter; production startup tanpa token list; varian token list inline dan file-backed; nilai yang sama ditolak untuk token relay |
| Branch token image-relay Google | Token relay independen yang valid; token relay opsional yang hilang; token lebih pendek dari 32 karakter; nilai yang sama ditolak untuk token list; varian token relay inline dan file-backed; tidak ada nilai token di artefak browser/client |
| Kasus redirect Google | Redirect `exec` Apps Script yang disetujui dan redirect resmi `script.googleusercontent.com/macros/echo` dengan `user_content_key` non-kosong dan `lib` opsional; tepat dua redirect diterima; host/path/query/port salah, key hilang/duplikat/ekstra, credentials, fragment, traversal, dan redirect ketiga ditolak |
| Pemetaan error relay | `UNAUTHORIZED`, `INVALID_FILE_ID`, `FILE_NOT_FOUND`, `UNSUPPORTED_IMAGE_TYPE`, `IMAGE_SIZE_INVALID`, `IMAGE_UNAVAILABLE`, `IMAGE_RELAY_NOT_CONFIGURED`, dan error relay yang tidak dikenal dipetakan ke nilai `imageErrorCode` tamu internal yang stabil alih-alih error envelope HTTP |
| Fixture gambar avatar | Deklarasi dan signature JPEG/PNG/WebP, ukuran, pengambilan hanya oleh owner, pembersihan penggantian, akses terautentikasi |
| Fixture foto trafo | Deklarasi dan signature JPEG/PNG/WebP, penolakan zero-byte/oversize, lifecycle create/replace/delete, preservation saat edit JSON, pembersihan saat hapus trafo, dan `500 IMAGE_STORAGE_ERROR` dengan penghapusan file parsial |
| Penyimpanan/akses foto tamu persisten | Root unggahan persisten sementara; hanya metadata MongoDB tanpa binary gambar; path lokal acak; pengambilan `admin`/`superadmin` terautentikasi; penolakan tanpa autentikasi/bukan admin; tidak ada tautan Drive publik atau file id upstream di respons list/gambar |
| Isolasi/retry kegagalan gambar | Penolakan relay, payload malformed, referensi file invalid, timeout, dan kegagalan penyimpanan mempertahankan catatan tamu; sinkronisasi berikutnya mencoba ulang; hitungan failed/deferred dan perilaku penggantian salinan tersimpan bersifat eksplisit |
| Budget gambar agregat | Paling banyak 50 percobaan relay dalam satu run; jendela agregat 30 detik yang ketat; timeout per percobaan dibatasi oleh sisa waktu; kehabisan budget menghasilkan `imageDeferredCount` dan tidak mencegah sinkronisasi berikutnya mencoba ulang |
| Fixture manajemen/ekspor pelanggan | Pencarian ID/nama/alamat, pagination/urutan terbatas, halaman di luar jangkauan, penghapusan terbatas peran, format ekspor tidak didukung, batas maksimum 100.000 baris, penolakan autentikasi, netralisasi formula spreadsheet, dan penghapusan `RT/RW` di akhir pada write/impor/migrasi |
| Fixture petugas tamu | Pemetaan `Nama Petugas` kanonik, nilai legacy opsional, panjang terbatas, pencarian/tampilan/ekspor, dan pembaruan tamu yang ada tanpa duplikasi |

Fixture produksi berukuran penuh boleh bersifat opsional dalam unit test pull-request, tetapi release candidate harus menjalankan rekonsiliasi populasi penuh dalam job integrasi terisolasi.

## 3. Cakupan unit test backend

### 3.1 Analisis listrik

- Arus rata-rata `(R + S + T) / 3`.
- Persentase ketidakseimbangan dari deviasi fasa maksimum.
- Arus nominal dari kVA numerik dan formula statis 400 V.
- Persentase pembebanan.
- Batas status visual: di atas 10% warning, di atas 20% critical.
- Batas rekomendasi: di atas 10% warning, di atas 15% critical, arus netral di atas 40 A critical.
- Overload di atas 80% mengambil prioritas.
- Input yang hilang atau rata-rata non-positif menghasilkan hasil nullable yang terdokumentasi, bukan pengganti yang dikarang.

### 3.2 Parsing dan kanonikasi

- CSV trafo UTF-8 BOM.
- CSV pelanggan CP1252 dan penolakan decoding yang invalid.
- Quoting RFC 4180, termasuk alamat yang berisi titik koma internal.
- Penegakan delimiter titik koma.
- Daya pelanggan `900` dan `1.300`; nilai yang hilang dan ambigu.
- ID pelanggan tepat 12 digit dan pelestarian leading zeros.
- Parsing WKT longitude-first dan retensi koordinat raw.
- Konversi adapter latitude-first HTML.
- Normalisasi nama tampilan/`nameKey` trafo dan normalisasi alias.
- Stabilitas fingerprint tamu berversi dan ketahanan terhadap tabrakan batas field.

### 3.3 Aturan request dan keamanan

- Error sintaks JSON dan multipart.
- Field wajib/tidak dikenal dan validasi enum/range.
- Batas page/pageSize dan urutan tetap spesifik endpoint.
- Entropy session-token, penyimpanan hash HMAC-SHA-256, expiry, dan revocation.
- Generation token CSRF independen per session dan penyimpanan hash SHA-256.
- Ketidakcocokan cookie/header/session-hash CSRF, termasuk cookie hilang, header hilang, cookie/header tidak cocok, dan token yang diterbitkan untuk session lain.
- Perilaku origin yang diizinkan secara eksak dan origin yang tidak diizinkan.
- Allowlist CORS dan penolakan credential untuk origin wildcard/tidak terdaftar.
- Netralisasi formula spreadsheet.
- Redaksi envelope error.
- Konfigurasi token list/relay Google terpisah: panjang minimum, nilai independen, kewajiban token list di production, token relay opsional, dan sumber inline/file-backed yang saling eksklusif.

## 4. Cakupan integration test backend

Suite ini menggunakan database test MongoDB terisolasi dan konfigurasi aplikasi khusus test.

| Area | Assertion |
|---|---|
| Model Mongoose | Perilaku wajib/null/default dan penolakan field tak dikenal secara ketat |
| Unique index | Name key trafo, ID pelanggan, fingerprint tamu, token/ID job impor, alias key |
| Identitas trafo | Backfill kanonik, kode error startup eksak, abort key duplikat tanpa merge/delete, rencana/apply unique index |
| Keunikan pengukuran | Paling banyak satu dokumen terkini per trafo/periode; update mempertahankan key |
| Session | Lookup session berdasarkan hash token; penolakan expiry/revocation; pembersihan TTL akhirnya menghapus baris kedaluwarsa |
| Job impor | Preview yang dipersistenkan bertahan melampaui batas layanan; pemeriksaan owner/hash/expiry/state; TTL dan pembersihan |
| Commit impor | Insert/update valid, skip unchanged, pengecualian baris rejected, idempotensi commit berulang, konflik target |
| Impor pelanggan penuh | Parsing CP1252/RFC 4180, ekuivalensi CSV/XLSX setiap baris, 68,742 business key |
| Migrasi pengukuran | 53 nama/106 objek periode, 46 nama/92 catatan eligible, 7 nama/14 catatan unresolved kecuali alias disetujui |
| Ekspor | Populasi pelanggan lengkap, UTF-8 BOM, delimiter titik koma, quoting/netralisasi formula yang aman, error maksimum 100.000 baris eksplisit, error batas byte output, penolakan ekspor bersamaan, format tidak didukung, dan penolakan autentikasi |
| Manajemen pelanggan | Pencarian ID/nama/alamat, pagination/urutan terbatas, halaman di luar jangkauan, ID invalid/hilang, penolakan penghapusan oleh admin, dan penghapusan oleh superadmin |
| Fixture sync Google | Insert valid, skip duplikat, penolakan baris malformed, tanpa insert fallback, permintaan token list/relay terpisah, kasus redirect resmi yang ketat, dan tujuan redirect yang ditolak |
| Fixture pemetaan relay Google | Error relay terstruktur dipetakan ke nilai `imageErrorCode` tamu internal yang stabil; nilai internal tidak ada dalam respons API |
| Fixture gambar avatar/trafo | Avatar dan foto trafo persisten di root unggahan sementara dengan hanya metadata di MongoDB; lifecycle owner/admin, validasi, pembersihan penggantian, dan kegagalan tulis lokal ternormalisasi tercakup |
| Fixture persistensi/akses foto tamu | Byte persisten di bawah root unggahan sementara, MongoDB hanya berisi metadata, dan hanya administrator terautentikasi yang dapat mengambil salinan lokal |
| Fixture kegagalan/retry foto tamu | Kegagalan relay mempertahankan tamu, menaikkan `imageFailedCount`, dan sukses pada sinkronisasi berikutnya; budget agregat yang habis menaikkan `imageDeferredCount` dan tetap dapat dicoba ulang |
| Fixture atomisitas penggantian foto tamu | Penggantian yang gagal mempertahankan salinan lokal sebelumnya; penggantian sukses berikutnya meng-commit metadata baru sebelum menghapus salinan lama |
| Fixture budget gambar agregat | Batas maksimum lima puluh percobaan, deadline agregat 30 detik, dan batas timeout sisa waktu |
| Health/readiness | Perilaku dependency/konfigurasi tanpa pengungkapan secret |

## 5. Gate API-contract

`npm run lint:contracts` membandingkan inventaris route yang terdokumentasi dan yang diimplementasikan serta panggilan client frontend. Hasil saat ini adalah:

```text
Contract gate: 41 documented, 41 implemented, 32 client-called, 2 operational endpoint(s).
Static API contract gate passed.
```

Gate ini melengkapi, bukan menggantikan, test perilaku endpoint. Ini adalah pemeriksaan inventaris statis, bukan bukti deployment produksi atau operasi eksternal.

## 6. Test frontend

Suite frontend mencakup:

1. panggilan API bertipe (typed), response envelope, dan normalizer defensif;
2. `X-CSRF-Token` dilampirkan untuk method unsafe dan tidak ada retry unsafe setelah kegagalan CSRF;
3. perilaku session-expiry;
4. pagination trafo, penggunaan endpoint anomali, dan payload form full-replacement;
5. semantik payload pengukuran manual;
6. perilaku envelope/periode dashboard;
7. navigasi dan representasi **Data Pelanggan** dan **Daftar Tamu** yang terpisah;
8. CRUD pelanggan, pencarian/pagination sisi server, serta kontrol impor dan ekspor;
9. sinkronisasi tamu read-only dengan payload server-only `{}` dan tanpa permukaan create/edit/delete/import tamu;
10. state tersedia/gagal/tidak ada untuk `Foto Dokumentasi` dan pratinjau gambar lokal terproteksi tanpa kode error internal atau referensi Drive;
11. insertion/duplicate/rejection sinkronisasi tamu yang terlihat oleh operator dan hitungan percobaan/tersimpan/gagal/dilewati/ditunda untuk gambar tanpa diagnostik gambar internal;
12. lifecycle unggah/ganti/hapus avatar profil dan foto trafo, validasi, serta penanganan error partial-save;
13. kontrak preview/commit impor;
14. perilaku sukses ekspor dan error/download, termasuk penolakan byte output dan ekspor bersamaan yang ditampilkan tanpa menyimpan respons error sebagai file data; dan
15. konstruksi popup Leaflet tanpa interpolasi HTML yang tidak aman.

## 7. Alur kerja end-to-end dan visual Playwright

Inventaris alur kerja release-candidate tetap:

1. Login, `/auth/me`, navigasi terproteksi, logout, dan kembali ke login saat session kedaluwarsa.
2. Hitungan dashboard, daftar anomali, dan popup/detail aksi peta.
3. Daftar trafo: pencarian/filter/detail/buat/edit/hapus dan lifecycle foto.
4. Entri pengukuran WBP/LWBP dan perilaku update periode terkini.
5. Daftar/pencarian/detail/buat/edit/hapus **Data Pelanggan** dengan ID string dipertahankan, plus titik masuk impor/ekspor pelanggan.
6. Daftar **Daftar Tamu**, perilaku ringkasan/error sync server-only, dan state `Foto Dokumentasi` tersedia/gagal/tidak ada; tidak ada kontrol mutasi atau impor tamu yang hadir.
7. Preview impor trafo/pelanggan, review issue, commit, dan perilaku commit kedaluwarsa/replayed.
8. Download ekspor trafo/pelanggan/tamu dan error limit yang eksplisit.

Fixture E2E harus sintetis atau data test yang disetujui dan tidak boleh menggunakan PII produksi. Bukti browser repository saat ini mencakup login/navigasi terautentikasi, kontrol pelanggan/tamu terpisah, dan computed layout desktop/mobile terautentikasi untuk Dashboard, Manajemen Trafo, Data Pelanggan, dan Daftar Tamu. Inventaris alur kerja yang lebih luas di atas tetap menjadi bukti release-candidate yang ditutup pada rehearsal production-boundary; ini tidak diklaim sebagai tercakup oleh permukaan Playwright sempit saat ini.

Rerun 27 November 2026 mencatat **4/4 Playwright end-to-end/visual tests passed** pada Chromium desktop dan mobile menggunakan database MongoMemoryServer terisolasi `sigap_ulp_labuhan_e2e`. Konfigurasi/global setup Playwright mengasumsikan listener Mongo terisolasi itu sudah tersedia di `127.0.0.1:27018`; rerun yang sukses menyediakannya secara eksplisit sebelum memanggil Playwright dan menghentikannya setelahnya. Pemanggilan langsung tanpa listener itu gagal saat startup web-server sebelum test dijalankan. Bukti 16 Desember 2026 yang telah direkonsiliasi dicatat di bagian 11.5. Ini adalah bukti browser/repository, bukan bukti produksi.

Bukti visual terdiri dari perbandingan login yang sudah disanitasi plus tangkapan layar desktop/mobile terautentikasi yang dilampirkan oleh test responsive-layout. Halaman yang digerakkan data menggunakan assertion computed-layout yang stabil untuk padding responsif, clearance tepi konten, overflow seluruh halaman, scrolling horizontal kontainer tabel, dan containment pagination; halaman-halaman itu tidak memiliki baseline pixel yang rapuh. Pernyataan penerimaannya adalah preservation state yang didukung dengan bukti terdokumentasi, bukan klaim tanpa syarat bahwa setiap pixel yang dirender identik.

## 8. Bukti performa dan kapasitas

Populasi target adalah 1,238 trafo dan 68,742 pelanggan.

| Skenario | Target bukti |
|---|---|
| Daftar/filter trafo | Pagination sisi database dan query plan/latensi representatif |
| Pencarian pelanggan | Predicate ter-index terbatas (bounded) dan query plan/latensi representatif |
| Peta | Perilaku rendering dengan populasi trafo kanonik |
| Ekspor pelanggan | Ekspor lengkap tanpa beban memori browser atau pemotongan diam-diam |
| Preview impor | Perbandingan populasi penuh dalam jendela operasional yang disetujui |
| Tulis pengukuran bersamaan | Konflik unique-key ditangani seperti diharapkan; tidak ada dokumen terkini duplikat |

Target latensi non-fungsional adalah persyaratan, bukan bukti bahwa profil produksi memenuhinya.

## 9. Pemeriksaan keamanan dan release-control

- Scan dependency, action-pin, license, exception-registry, container, dan secret.
- Tidak ada kredensial administrator default yang dapat dipakai atau fallback secret produksi.
- Tidak ada CORS wildcard bercredential.
- Tidak ada raw session/CSRF token, password, URI MongoDB, endpoint Google, token list/relay Google, atau PII yang tidak diperlukan di log/respons/snapshot.
- Batas ukuran/konten/tipe unggahan dan batas ukuran request.
- Rate limiting login dan batas rate khusus guest-sync, coalescing single-flight, serta retry setelah sinkronisasi yang gagal.
- Konfigurasi token list/relay terpisah, termasuk panjang minimum, nilai independen, kewajiban token list di production, token relay opsional, dan eksklusivitas sumber inline/file-backed.
- Persistensi foto tamu dengan hanya metadata MongoDB, pengambilan oleh administrator terautentikasi, tidak ada tautan/file id Drive publik, isolasi dan retry kegagalan relay/penyimpanan-lokal per gambar, serta budget gambar agregat 50-percobaan/30-detik.
- Proteksi injeksi formula spreadsheet.
- `.temp/sigap/` tidak berubah setelah test run lengkap.

Rerun ekspansi 16 Desember lulus gate API contract, exception registry keamanan, license, action-pin, dan ground-truth terproteksi. Build image Docker lokal yang disposable, health check runtime Compose, scan filesystem/image Trivy, scan history/working-tree Gitleaks, actionlint, parsing Mermaid, dan pemeriksaan link Markdown lulus pada checkpoint historis 27 November. Pohon ekspansi tidak dijalankan ulang dengan Docker, Trivy, Gitleaks, atau `actionlint`; hasil-hasil itu bukan bukti current-tree. Publikasi gambar produksi, deployment produksi, dan kontrol remote release GitHub tetap terbuka.

## 10. Command

```bash
# Backend and release-control suites
npm test
npm run test:unit
npm run test:integration
npm run test:scripts

# Frontend
npm --prefix frontend test
npm run typecheck
npm run build

# Static contracts and release controls
npm run lint
npm run lint:contracts
npm run lint:security
npm run lint:licenses
npm run lint:action-pins
npm run verify:ground-truth

# Browser evidence
npm run test:e2e
npm run test:visual
```

Keberadaan sebuah command di `package.json` bukan bukti bahwa test-nya ada atau lulus. Tabel bukti di bawah mencatat run aktual.

## 11. Catatan bukti — 27 November 2026, direkonsiliasi 16 Desember 2026

### 11.1 Rerun historis 27 November 2026

| Pemeriksaan | Hasil historis | Environment/scope historis |
|---|---|---|
| Unit backend | **54/54 passed**, 9 file | Pohon checkpoint 27 November |
| Integration backend | **119/119 passed**, 12 file | Database test MongoDB terisolasi |
| Aggregate root suite | **272/272 passed**, 31 file | Rerun sekuensial stabil final; 54 unit + 119 integration + 99 script test |
| Script test release-control | **99/99 passed**, 10 file | Permukaan script-test checkpoint 27 November |
| Unit/component frontend | **39/39 passed**, 14 file | jsdom/Vitest |
| Typecheck frontend | **Passed** | `tsc --noEmit` |
| Build produksi frontend | **Passed** | Build Vite; hanya peringatan chunk-size |
| Playwright E2E/visual | **4/4 passed**, 2 file | Chromium desktop/mobile; DB MongoMemoryServer terisolasi `sigap_ulp_labuhan_e2e` |
| Gate API-contract | **Passed** | 37 terdokumentasi / 37 diimplementasikan / 30 dipanggil client / 2 operasional |
| Gate exception keamanan | **Passed** | Tidak ada exception kedaluwarsa |
| Gate lisensi | **Passed** | 637 paket terinstal discan |
| Gate action-pin | **Passed** | 35 penggunaan di dua workflow, semua di-pin ke SHA terdaftar |
| Ground-truth verifier | **Passed** | Inventaris terproteksi dan hash SHA-256 |
| Root ESLint | **Passed** | `eslint backend/src tests scripts` pada pohon final |
| Sintaks shell (`bash -n`) | **Passed** | Seluruh 9 script shell di bawah `scripts/` |
| Actionlint | **Passed** | `actionlint 1.7.7` pada kedua workflow; exit 0 |
| Gitleaks 8.24.2 | **Passed** | History commit dan working tree; tidak ada kebocoran |
| Scan filesystem Trivy | **Passed** | Scanner ter-pin `aquasec/trivy:0.58.1@sha256:ab70a022…`; 0 HIGH / 0 CRITICAL |
| Parse Mermaid | **Passed** | 68 blok Mermaid di 38 file Markdown di-parse dengan Mermaid parser |
| Pemeriksaan link/fence Markdown | **Passed** | 38 file; 203 link relatif ter-resolve; semua fence seimbang |
| Build image Docker | **Passed** | Proyek Compose disposable `sigap-validation`; image backend dan frontend dibangun ulang dari pohon final |
| Runtime Docker | **Passed** | Container MongoDB, backend, dan frontend sehat; frontend `/healthz` dan backend `/api/ready` mengembalikan `200`; lihat 11.4 |
| Scan image Trivy | **Passed** | Kedua image aplikasi yang dibangun ulang: 0 HIGH / 0 CRITICAL dengan scanner ter-pin |

Permukaan test berubah secara bersamaan selama sesi ini. Pemanggilan `npm test` agregat pertama tumpang tindih dengan pemanggilan `npm run test:scripts` terpisah, sehingga file restore-reconciliation yang sama dieksekusi dua kali sekaligus dan menghasilkan satu kegagalan transien sementara 197/198 test lulus. Permukaan stabil berikutnya lulus **198/198 di 24 file**. Selanjutnya beberapa file script-test ditambahkan atau diubah; sebuah agregat antara melaporkan **213/213** sementara tulisan masih terjadi, sehingga jumlah itu tidak diterima sebagai bukti final. Setelah sebagian besar tulisan mereda, lapisan terisolasi lulus **32/32 unit**, **96/96 integration**, dan **96/96 script** test, dan agregat lulus **224/224 di 27 file**. `release-env.test.js` kemudian menerima satu test tambahan final; rerun script terisolasi lulus **97/97**, dan agregat sekuensial final lulus **225/225 di 27 file**. Satu pemanggilan frontend yang dijalankan bersamaan dengan typecheck/build menghasilkan enam kegagalan timeout 5 detik akibat kontensi CPU; rerun frontend terisolasi segera setelahnya lulus **39/39 di 14 file**.

Tiga alur kerja hardening yang didelegasikan (sumber daya ekspor, registry alias, kontrol rilis) kemudian menambahkan regresi mereka sendiri dan mengubah permukaan lagi. Setelah alur kerja-alur kerja itu diintegrasikan, rerun sekuensial final pada pohon yang sudah mapan lulus **54/54 unit**, **119/119 integration**, **99/99 script**, dan **272/272 di 31 file** untuk agregat root suite; suite frontend secara independen lulus **39/39 di 14 file**, dan suite Playwright E2E/visual lulus **4/4**. Jumlah antara yang lebih awal di atas dipertahankan agar terlihat sehingga tidak ada jumlah antara yang disalahartikan sebagai bukti final.

### 11.2 Checkpoint waktu-pembaruan yang disediakan dan permukaan test bersamaan

Sebelum penambahan script-test berikutnya mengubah permukaan lint/test, checkpoint 27 November 2026 yang disediakan mencatat:

- lint root lulus;
- typecheck dan build frontend lulus;
- gate API-contract, keamanan, dan lisensi lulus;
- script test **54/54 passed**; dan
- verifikasi hash ground-truth lulus.

Hasil checkpoint tersebut tetap menjadi bukti historis. Catatan ekspansi 16 Desember di bagian 11.5 menggantikan jumlah test mereka karena permukaan test meluas. Riwayat tulisan bersamaan di atas tetap terlihat agar jumlah antara tidak disalahartikan sebagai bukti final.

### 11.3 Rehearsal migrasi dan identitas

| Item bukti | Hasil |
|---|---|
| Dry run agregat | Lulus di DB terisolasi `sigap_ulp_labuhan_migration_dry_run`; 70,033 catatan sumber dibaca; 0 invalid; 69,980 upsert trafo/pelanggan terencana; 106 objek periode; 92 eligible/14 unresolved; 0 mismatch CSV/XLSX; 0 tulisan |
| Dry run identitas | Lulus terhadap DB kosong terisolasi: 0 update/duplikat tertunda; rencana untuk `transformer_name_key_unique` |
| Apply identitas | Lulus pada DB legacy terisolasi; `Trafo Legacy` → `trafo legacy`, `Café Trafo` → `café trafo`; unique index dibuat |
| Skenario identitas duplikat | Exit 1; kedua catatan dipertahankan tanpa perubahan dan tanpa `nameKey`; tidak ada index kanonik; tidak ada merge/penghapusan |

Hasil ini membuktikan perilaku command terisolasi. Hasil ini tidak membuktikan migrasi produksi atau status index produksi yang disetujui.

### 11.4 Validasi container disposable

| Pemeriksaan | Hasil 27 November | Environment/scope |
|---|---|---|
| Ketersediaan daemon Docker | **Available** | Docker Desktop 4.96.2 / Engine 29.9.2 di workstation lokal |
| Upaya runtime sebelumnya | **Failed, then superseded** | Pohon awal menolak `restore` sebagai aksi privilege MongoDB saat inisialisasi MongoDB; script inisialisasi kemudian dikoreksi di working tree |
| Build image backend/frontend | **Passed** | Proyek Compose disposable `sigap-validation`; kedua image aplikasi dibangun ulang dari pohon final setelah hardening export/alias/release |
| Runtime Compose | **Passed** | Container MongoDB, backend, dan frontend dilaporkan sehat; MongoDB membuat identitas app/backup/restore; frontend `/healthz` mengembalikan `200 ok`; backend `/api/ready` mengembalikan `200` dengan `status: "ok"` dan `database: "connected"` |
| Rehearsal identitas backup/restore ter-scope | **Passed** | Proyek disposable `sigap-validation`; identitas backup membuat arsip gzip untuk koleksi smoke, identitas restore memulihkannya dengan `--drop` ke database terpisah dan merekonsiliasi nilai yang diharapkan, tulis backup ditolak, dan tulis restore lintas-database ditolak |
| Scan image Trivy | **Passed** | Kedua image aplikasi yang dibangun ulang discan dengan image ter-pin `aquasec/trivy:0.58.1@sha256:ab70a022…`: 0 temuan HIGH dan 0 temuan CRITICAL |
| Pembersihan | **Passed** | Proyek disposable sebelumnya (`sigap-doc-validation-current`) beserta volume, network, dan image-nya dihapus setelah pemeriksaan itu; stack `sigap-validation` final dibongkar setelah rerun ini |

Ini hanya bukti build/runtime/scan lokal. Ini bukan publikasi image produksi, deployment produksi, rehearsal rollback yang disetujui produksi, maupun persetujuan untuk deploy. Gate rilis produksi dalam implementation plan tetap terbuka.

### 11.5 Validasi ekspansi SIGAP — 16 Desember 2026

| Pemeriksaan | Hasil 16 Desember | Environment/scope |
|---|---|---|
| Aggregate root suite | **408/408 passed**, 39 file | Working tree saat ini yang belum di-commit; database test MongoDB terisolasi |
| Unit/component frontend | **117/117 passed**, 27 file | jsdom/Vitest |
| Root ESLint | **Passed** | `eslint backend/src tests scripts` |
| Gate API-contract | **Passed** | 41 terdokumentasi / 41 diimplementasikan / 32 dipanggil client / 2 operasional |
| Gate exception keamanan | **Passed** | Tidak ada exception kedaluwarsa |
| Gate lisensi | **Passed** | 637 paket terinstal discan |
| Gate action-pin | **Passed** | 35 penggunaan di dua workflow, semua di-pin ke SHA terdaftar |
| Ground-truth verifier | **Passed** | Inventaris terproteksi dan hash SHA-256 |
| Typecheck/build frontend | **Passed** | `tsc --noEmit` dan build produksi Vite; hanya peringatan chunk-size |
| Playwright E2E/visual | **6/6 passed**, 2 file | Chromium desktop/mobile; database lokal terisolasi `sigap_ulp_labuhan_e2e` |
| Rerun Playwright visual-only | **4/4 passed**, 2 file | Chromium desktop/mobile; perbandingan login plus layout responsif empat halaman terautentikasi |
| Sintaks shell/Compose/workflow | **Passed** | Git Bash `bash -n`, ekspansi Compose produksi, dan parse YAML kedua workflow |
| Pemeriksaan link/fence Markdown | **Passed** | 39 file; 217 link relatif ter-resolve; semua fence seimbang; 69 blok Mermaid non-kosong diperiksa secara struktural. Mermaid parser tidak tersedia, jadi parsing sintaks Mermaid saat ini tidak diklaim. |
| Higienitas diff | **Passed** | `git diff --check`; hanya peringatan line-ending yang sudah ada sebelumnya di repository yang tercetak |

Catatan ini terikat pada base `HEAD` `387f2d2` plus working tree
dirty yang belum di-commit seperti dijelaskan di atas. Catatan ini sengaja
tidak disajikan sebagai revisi rilis yang immutable; catatan bukti produksi harus
dibuat ulang dari commit yang sudah direview dan benar-benar diusulkan untuk
rilis.

Pemanggilan E2E pertama dalam rekonsiliasi ini ditolak sebelum test browser apa
pun karena listener default terkonfigurasi di `127.0.0.1:27018` tidak berjalan.
Suite dijalankan ulang terhadap listener MongoDB lokal yang tersedia dan database
`_e2e` terisolasi. Run visual desktop berikutnya mengungkap kegagalan transien
pada pemuatan Tailwind CDN di halaman referensi statis, yang membuat referensi
tanpa style dan menghasilkan diff pixel besar palsu. Visual test kini menunggu
utility style referensi yang diketahui, aset image/font, dan reload terbatas
sebelum capture. Run final-layout pertama juga mengungkap dua locator spec
aplikasi yang rapuh: label sidebar mobile sengaja disembunyikan, dan heading
trafo ada baik di header maupun di bagian halaman. Spec kini cakupan
assertion-nya dibatasi ke ID halaman/konten yang stabil. Run Playwright penuh
yang sudah mapan lulus **6/6**, run visual-only lulus **4/4**, dan test layout
terautentikasi memverifikasi keempat halaman di kedua proyek Chromium.
Workstation saat ini tidak menyediakan binary `actionlint`, daemon Docker yang
berjalan, maupun Mermaid parser, sehingga rerun ini tidak mengulangi
`actionlint`, build/runtime image disposable, scan image Trivy, atau parsing
sintaks Mermaid; semua itu tetap hanya bukti historis. Pemeriksaan Markdown
yang tersedia me-resolve link relatif, menyeimbangkan fence, dan memastikan
semua blok Mermaid non-kosong, tetapi itu bukan pengganti Mermaid parser. Ini
hanya bukti browser/repository saat ini. Deployment Apps Script terproteksi
telah dipublikasikan dan satu smoke test list/foto sintetis nyata telah lulus,
tetapi bukti repository ini tidak menyetujui secret produksi atau rencana
backup/retensi upload-volume, mempublikasikan image, melakukan deploy, atau
menyetujui rilis.

## 12. Bukti dan sign-off

Setiap catatan rilis produksi harus menyertakan:

- revisi sumber dan versi runtime/toolchain;
- command dan environment yang persis;
- jumlah/hasil test dan laporan relevan;
- fixture/profil dan identifier MongoDB terisolasi;
- referensi screenshot/diff visual;
- disposisi scan keamanan/dependency;
- test failed/skipped dan pengecualian yang disetujui;
- rehearsal migrasi, backup/restore, dan referensi persetujuan; dan
- bukti bahwa tidak ada data yang disediakan atau file `.temp/sigap/` yang berubah.

[Implementation plan](../implementation-plan.md#9-keputusan-rilis) mendefinisikan gate produksi yang tersisa dan keputusan **NO-GO**.