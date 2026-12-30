# Arsitektur Backend yang Terimplementasi — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented Backend Architecture — SIGAP ULP Labuhan](../../architecture/backend.md).

**Status:** Implementasi backend repository seperti direkonsiliasi pada 16 Desember 2026. Dokumen ini menggambarkan perilaku CommonJS/Express/Mongoose saat ini dan tidak menyatakan bahwa konfigurasi produksi, persetujuan migrasi, publikasi deployment yang dilindungi, atau operasi eksternal telah berhasil.
**Kontrak:** [Kontrak API](../api/overview.md), [skema terimplementasi](../database/schema.md), [ADR-0002](../decisions/ADR-0002-modular-backend-express-mongoose.md), [ADR-0005](../decisions/ADR-0005-secure-cookie-session-auth.md), [ADR-0006](../decisions/ADR-0006-import-preview-and-upsert.md).

## 1. Baseline runtime

| Item | State terimplementasi |
|---|---|
| Sistem modul | CommonJS |
| Framework HTTP | Express 5 |
| ODM | Dependensi Mongoose 9; model menggunakan skema ketat dan index eksplisit |
| Runtime | Repository mendeklarasikan Node.js `>=22.13.0` |
| Autentikasi | Session server-side opaque yang dapat dicabut, bukan JWT stateless |
| Penyimpanan session token | HMAC-SHA-256 dengan kunci `SESSION_SECRET` |
| Penyimpanan token CSRF | Hash SHA-256 yang terikat pada sesi terautentikasi |
| Validasi | Skema permintaan AJV ditambah validasi service/domain dan Mongoose |
| Kontrak error | Middleware terpusat `{ "error": { "code", "message", "details"? } }` |
| Korelasi | Setiap permintaan menerima `X-Request-ID` |
| Endpoint operasional | `/api/health` dan `/api/ready`, di luar API bisnis berversi |
| Kredensial cabang Google | Token daftar/relay terpisah khusus server, masing-masing minimal 32 karakter saat dikonfigurasi; token daftar wajib di produksi dan token relay opsional |

Matriks MongoDB/Mongoose/base-image produksi yang didukung tetap merupakan keputusan rilis operasional. Lantai runtime repository bukan klaim dukungan produksi.

## 2. Pelapisan dan arah dependensi

```mermaid
flowchart TD
    Request["Permintaan HTTP"] --> Routes["Definisi route\nmethod/path dan urutan middleware"]
    Routes --> Guards["Middleware lintas concern\nrequest ID, CORS, session, CSRF, Origin, rate limit"]
    Guards --> Validator["Validasi permintaan AJV\nbatas DTO/skema"]
    Validator --> Controller["Controller\npeta permintaan/respons HTTP"]
    Controller --> Service["Service domain\naturan bisnis dan orkestrasi persistensi"]
    Service --> Model["Model Mongoose\nskema, validasi, index"]
    Model --> Mongo[("MongoDB")]
    Service --> Shared["Utilitas bersama\nerror, validasi, name key, GeoJSON, analisis"]
    Controller --> Error["Middleware error\nenvelope error publik yang stabil"]
```

Dependensi mengarah ke service domain. Parsing HTTP tidak masuk ke aturan listrik, impor, migrasi, atau sinkronisasi. Lapisan repository terpisah bukan bagian dari implementasi saat ini; service melakukan query langsung ke model Mongoose di tempat yang sesuai.

## 3. Modul domain yang terimplementasi

```mermaid
flowchart TB
    Shared["Kontrak bersama\nAppError, skema AJV, nameKey,\nGeoJSON, kalkulator listrik"]

    Auth["auth\nlogin, sessions, profile, avatar"]
    Transformer["transformers\nCRUD, peta, query anomali, alias"]
    Measurement["measurements\npenggantian WBP/LWBP terkini"]
    Customer["customers\nCRUD, pencarian, paginasi"]
    Dashboard["dashboard\nringkasan periode dan peta"]
    Guest["guests\ndaftar, sinkronisasi backend, relay foto privat"]
    Import["imports\npreview, job, issues, commit"]
    Export["exports\npembuatan CSV/XLSX"]

    Auth --> Shared
    Transformer --> Shared
    Transformer --> Measurement
    Measurement --> Shared
    Customer --> Shared
    Dashboard --> Shared
    Dashboard --> Transformer
    Dashboard --> Customer
    Guest --> Shared
    Import --> Shared
    Import --> Transformer
    Import --> Customer
    Export --> Shared
    Export --> Transformer
    Export --> Customer
    Export --> Guest
```

| Modul | Tanggung jawab terimplementasi | Batas |
|---|---|---|
| `auth` | Verifikasi kredensial, session opaque, penerbitan/pengikatan CSRF, operasi profil/akun/avatar | Tidak pernah mengembalikan token mentah; tidak ada pendaftaran publik; tidak ada kata sandi administrator default yang dapat digunakan |
| `transformers` | CRUD trafo kanonik, titik peta, query anomali terfilter, registri alias | Tidak pernah mengarang feeder/kapasitas/koordinat; mempertahankan identitas kanonik |
| `measurements` | Dokumen WBP/LWBP terkini per trafo/periode | Tidak pernah memfabrikasi tanggal/waktu sumber; tulis manual mengganti alih-alih diam-diam menggabungkan |
| `customers` | CRUD pelanggan kanonik, pencarian terbatas, paginasi | Menyimpan ID 12 digit sebagai string; tidak memberi default tarif/daya |
| `dashboard` | Ringkasan periode terpilih, pratinjau anomali, data peta GeoJSON | Ketersediaan periode terpilih menentukan status anomali dan peta; kedua ringkasan periode tetap tersedia |
| `guests` | Daftar tamu, sinkronisasi Google khusus server, relay foto dengan proteksi token, dan penyimpanan foto lokal persisten | Tidak pernah menyisipkan baris fallback, menerima URL dari klien, menyematkan byte gambar di MongoDB, atau mengembalikan tautan Drive publik |
| `imports` | Mengurai, membandingkan setiap baris, mempersist job preview/issues, commit upsert yang tervalidasi | Tidak pernah hanya menyimpan preview otoritatif di memori; tidak pernah menghapus baris kanonik |
| `exports` | Pembuatan CSV/XLSX lengkap/terbatas yang di-stream dari berkas sementara terbatas | Gagal secara eksplisit di atas 100.000 baris atau di atas batas maksimum byte keluaran; tidak pernah memotong secara diam-diam; ekspor konkuren dibatasi |

## 4. Siklus hidup permintaan

```mermaid
sequenceDiagram
    autonumber
    participant C as Klien
    participant E as Express
    participant S as Guard Session/CSRF
    participant V as Validator
    participant D as Service domain
    participant M as MongoDB
    participant X as Penanganan error

    C->>E: Permintaan HTTPS + cookies + headers
    E->>E: Tetapkan/gunakan ulang X-Request-ID dan terapkan header keamanan
    E->>S: Autentikasi sesi jika route dilindungi
    S->>M: Muat sesi dari hash token HMAC
    M-->>S: Sesi atau tidak ada
    S->>S: Periksa kedaluwarsa/pencabutan, CSRF, Origin tepat
    alt Autentikasi/CSRF gagal
        S->>X: Error publik yang stabil
        X-->>C: Envelope JSON 401/403
    else Permintaan lolos guard
        E->>V: Validasi body/query/params
        alt Validasi gagal
            V->>X: Issue per field
            X-->>C: Envelope JSON 422
        else Permintaan valid
            V->>D: Data permintaan tervalidasi
            D->>M: Query/upsert melalui model
            M-->>D: Hasil
            D-->>E: Hasil domain
            E-->>C: Envelope JSON 200/201
        end
    end
```

Setiap respons menyertakan `X-Request-ID`. Nilai inbound yang valid yang cocok dengan `[A-Za-z0-9._:-]{1,128}` digunakan kembali setelah trimming; semua nilai lainnya diganti dengan UUID. Pesan exception internal, stack trace, error basis data, secret, dan body upstream tidak dikembalikan.

## 5. Autentikasi dan keamanan permintaan

### 5.1 Session server-side opaque

- Login menghasilkan token opaque acak 32 byte dan token CSRF acak independen 32 byte.
- Session token mentah hanya dikirim di `sigap_session`. Token disimpan sebagai hash HMAC-SHA-256 dengan kunci `SESSION_SECRET`; token mentah tidak pernah disimpan.
- Cookie session bersifat `HttpOnly`, `SameSite=Lax`, `Path=/`, dan `Secure` di produksi.
- Umur absolut default adalah delapan jam (`SESSION_TTL_HOURS`, dibatasi 1–168 jam).
- `lastUsedAt` adalah metadata dan tidak memperpanjang kedaluwarsa absolut.
- Logout, perubahan kata sandi, deaktivasi akun, dan pencabutan eksplisit membatalkan akses sisi server bahkan jika penghapusan cookie browser belum selesai.
- Respons autentikasi menggunakan `Cache-Control: no-store`.
- Model sesi tidak menyimpan alamat IP mentah, teks user-agent, hash IP, atau hash user-agent.

### 5.2 CSRF dan origin yang terikat sesi

- Token CSRF hanya disimpan sebagai hash SHA-256 di catatan sesi.
- Cookie `sigap_csrf` sengaja dapat dibaca oleh SPA dan menggunakan `SameSite=Lax`, `Path=/`, `Secure` di produksi, serta umur sesi yang sama.
- Metode yang tidak aman memerlukan semua hal berikut:
  1. cookie `sigap_session` yang valid;
  2. `Origin` yang tepat dan diizinkan (origin `null`, yang tidak ada, dan yang tidak terdaftar ditolak);
  3. cookie `sigap_csrf` yang dapat dibaca;
  4. `X-CSRF-Token` yang sama dengan cookie, dibandingkan dalam waktu konstan; dan
  5. sesi yang hash CSRF-nya cocok dengan hash token.
- Login memerlukan `Origin` yang diizinkan tetapi tidak memiliki token CSRF pra-sesi.
- Tidak ada token mentah yang dikembalikan dalam JSON.
- `SameSite=Lax` adalah pertahanan berlapis, bukan kontrol CSRF yang lengkap.

### 5.3 CORS, limit, dan provisioning

- CORS ber-kredensial hanya mengizinkan origin eksplisit yang dikonfigurasi (`CLIENT_URL` ditambah `CLIENT_URLS` opsional). Origin arbitrer tidak direfleksikan.
- Input JSON, URL-encoded, multipart, avatar, dan impor memiliki batas ukuran/tipe eksplisit.
- Login memiliki rate limiter khusus.
- Endpoint sinkronisasi tamu memiliki rate limiter sendiri, dengan cakupan pengguna terautentikasi dan alamat klien terpercaya, ditambah koordinasi single-flight yang hanya mempertahankan satu pengambilan upstream dan upsert basis data aktif pada satu waktu.
- Administrator pertama diprovisi melalui CLI sisi server terkontrol dengan input eksplisit. API publik hanya dapat membuat administrator lain untuk `superadmin` yang terautentikasi.
- Startup produksi menolak secret placeholder yang hilang/pendek dan mensyaratkan `CLIENT_URL` dan `MONGODB_URI`.

## 6. Kontrak validasi dan error

```mermaid
flowchart LR
    A["Input HTTP mentah"] --> B["Validasi sintaks\nJSON/multipart"]
    B --> C["Validasi semantik\nrequired, enum, rentang, field tak dikenal"]
    C --> D["Validasi domain\nkunci bisnis dan aturan sumber"]
    D --> E["Kendala MongoDB\nvalidator skema dan index unik"]
    E --> F["Envelope error stabil"]
```

Contoh error yang representatif:

| Lapisan kegagalan | Contoh kode | HTTP |
|---|---|---:|
| Sintaks JSON/multipart | `MALFORMED_JSON`, `MALFORMED_MULTIPART` | 400 |
| Field permintaan | `VALIDATION_ERROR`, `UNEXPECTED_FIELD` | 422 |
| Autentikasi | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 |
| CSRF/origin/otorisasi | `CSRF_FAILED`, `FORBIDDEN` | 403 |
| Kunci duplikat | `DUPLICATE_RESOURCE` | 409 |
| Sumber daya tidak ada | `RESOURCE_NOT_FOUND` | 404 |
| Limit/tipe unggahan | `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE` | 413/415 |
| Rate limit | `RATE_LIMITED` | 429 |
| Upstream | `UPSTREAM_INVALID_RESPONSE`, `UPSTREAM_TIMEOUT` | 502/504 |
| Dependensi/konfigurasi | `DEPENDENCY_UNAVAILABLE` | 503 |

Daftar lengkap per endpoint bersifat normatif dalam [kontrak API](../api/overview.md#14-kode-error).

## 7. Analisis listrik null-aware

```mermaid
flowchart TD
    A["Pengukuran periode terpilih"] --> B{"Arus R/S/T ada,\nnon-negatif, rata-rata positif,\ncapacityKva positif?"}
    B -->|Tidak| U["not_applicable\nfield numerik nullable"]
    B -->|Ya| C["averageCurrent\n(R + S + T) / 3"]
    C --> D["unbalancePercent\nsimpangan fase maks / rata-rata * 100"]
    D --> E["nominalCurrent\nkVA * 1000 / (sqrt(3) * 400)"]
    E --> F["loadingPercent\naverageCurrent / nominalCurrent * 100"]
    F --> G{"Ambang ketat"}
    G --> H["normal / warning / critical / overload"]
```

Aturan:

- Pincang secara ketat `>10%`; overload secara ketat `>80%`.
- Rekomendasi critical adalah unbalance `>15%` atau arus netral `>40 A`; warning adalah unbalance `>10%` saat critical tidak terpenuhi.
- Unbalance visual adalah warning `>10%` dan critical `>20%`.
- Overload memiliki prioritas di atas label rekomendasi.
- Status analisis operasional adalah `normal`, `warning`, `critical`, `overload`, atau `not_applicable`; status visual/peta/rekomendasi yang tidak tersedia adalah `unknown`.
- Input wajib yang hilang menghasilkan metrik `null`. Service tidak mengganti dengan nol, tanggal hari ini, atau kapasitas default.

## 8. Gate startup identitas trafo

```mermaid
flowchart TD
    A["Startup produksi"] --> B["Pindai nama/nameKey trafo"]
    B --> C{"Kunci kanonik untuk setiap catatan?"}
    C -->|Tidak| X["TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED\nJangan terima traffic"]
    C -->|Ya| D{"Kunci kanonik duplikat?"}
    D -->|Ya| Y["TRANSFORMER_IDENTITY_DUPLICATE_KEYS\nTidak ada penggabungan atau penghapusan"]
    D -->|Tidak| E{"Index unik nameKey ada?"}
    E -->|Tidak| Z["Fail closed\nTinjau konflik index"]
    E -->|Ya| F["Mulai service HTTP"]
```

CLI backfill yang tepat adalah `npm run migrate:transformer-name-keys`. Dry-run default-nya melaporkan rencana; `--apply` menjalankan backfill/rekonsiliasi index yang telah ditinjau. Kunci kanonik duplikat membatalkan perintah tanpa menggabungkan atau menghapus catatan.

## 9. Pemrosesan impor

```mermaid
flowchart TD
    Upload["Unggahan multipart"] --> Limit["Pemeriksaan ukuran, ekstensi, konten"]
    Limit --> Parse["Parsing sadar-encoding\nCP1252 atau UTF-8 sesuai deklarasi"]
    Parse --> Normalize["Normalisasi sadar-sumber\npertahankan ID, daya raw, null"]
    Normalize --> Validate["Validasi setiap baris"]
    Validate --> Compare["Bandingkan setiap baris dengan kunci kanonik"]
    Compare --> Persist["Persist ImportJob\nringkasan, issues, hash, kedaluwarsa"]
    Persist --> Staged["Simpan sumber dan diff di GridFS"]
    Staged --> Preview["Kembalikan ringkasan preview dan token opaque"]
    Preview --> Commit["Commit dengan pemeriksaan owner/token/hash/state"]
    Commit --> Upsert["Lease + upsert idempoten terbatas"]
    Upsert --> Result["Persist dan kembalikan hasil commit"]
```

Aturan:

1. Delimiter kanonik adalah titik koma. Delimiter/konten yang ambigu ditolak alih-alih ditebak.
2. Preview membandingkan setiap baris dan melaporkan jumlah insert, update, unchanged, dan rejected.
3. State preview dipersist di `import_jobs`; token preview mentah tidak disimpan.
4. Sumber dan diff yang ditinjau disimpan di GridFS dan diikat dengan SHA-256.
5. Commit terikat pada owner job, kedaluwarsa, state job, dan hash sumber bertahap. Lease 15 menit yang dapat diperpanjang dan batch 1.000 baris mendukung coba ulang idempoten.
6. Target yang berubah setelah preview mengembalikan `409 IMPORT_TARGET_CONFLICT` dan memerlukan preview baru.
7. Baris yang ditolak tidak pernah ditulis. Importer tidak pernah menghapus catatan.
8. Default impor tidak mengarang nilai tarif, daya, kapasitas, alias, tanggal, atau waktu.
9. Provenance trafo/pelanggan yang di-commit adalah `source: "operator_import"`, berkas/baris sumber, dan `sourceMetadata.importJobId`.

## 10. Konkurensi dan idempotensi

| Operasi | Aturan konkurensi/idempotensi terimplementasi |
|---|---|
| Upsert trafo | `nameKey` kanonik ditambah `transformer_name_key_unique` yang unik |
| Upsert pelanggan | `customerId` string 12 digit yang unik |
| Tulis pengukuran | `(transformerId, period)` unik; tulis manual mengganti dokumen periode |
| Sinkronisasi tamu | Fingerprint berversi yang unik; baris sumber duplikat dilewati |
| Commit impor | Lease yang dapat diperpanjang dan transisi status; commit yang berhasil diulang mengembalikan hasil yang tersimpan |
| Pembuatan alias | `aliasKey` unik; alias yang konflik mengembalikan konflik |
| Pembuatan sesi | Token opaque acak; tidak ada identifier yang dapat digunakan ulang |

Transaksi MongoDB tidak diasumsikan untuk operasi multi-dokumen. Topologi deployment dan kebutuhan transaksional tetap merupakan keputusan terpisah.

## 11. Cabang Google Form, relay privat, dan foto persisten

### 11.1 Cabang daftar dan gambar terpisah khusus server

Adapter tamu keluar menggunakan satu URL deployment Apps Script yang dikonfigurasi tetapi menjaga respons daftar dan gambar pada cabang terautentikasi yang terpisah:

| Cabang | Kontrak permintaan | Kredensial | Batas dan hasil |
|---|---|---|---|
| Daftar (default) | Array JSON top-level dari catatan tamu tervalidasi | `GOOGLE_FORM_LIST_TOKEN` | Timeout 10 detik, batas maksimum respons 5 MiB, validasi array/catatan ketat, tanpa baris fallback statis |
| Relay foto (`action=image`) | Satu file id tervalidasi dan satu payload gambar base64 | `GOOGLE_FORM_IMAGE_RELAY_TOKEN` independen | Paling lama 10 detik per permintaan tetapi dibatasi oleh sisa jendela agregat gambar; batas maksimum respons ter-enkode 8 MiB dan batas maksimum foto ter-decode 5 MiB |

Kedua cabang menggunakan validasi host/path khusus HTTPS dan kebijakan redirect yang sama yang ketat: paling banyak dua redirect, masing-masing hanya diterima untuk path `exec` Apps Script yang dikonfigurasi di `script.google.com` atau bentuk resmi `https://script.googleusercontent.com/macros/echo` dengan `user_content_key` yang tidak kosong (dan `lib` opsional). Target redirect sementara tidak pernah disimpan.

Setiap token khusus server, minimal 32 karakter saat dikonfigurasi, dan independen dari token lainnya. Token daftar wajib untuk startup produksi; token relay bersifat kondisional dan boleh tidak ada saat relay foto tidak diaktifkan. Runtime menerima nilai inline atau path `*_FILE` yang cocok, tidak pernah keduanya. Kontrak Compose meneruskan kedua bentuk dan me-mount direktori secret read-only di bawah `/run/secrets`; tidak ada token yang dibundel, dikembalikan oleh API, atau ditulis ke log normal.

### 11.2 Salinan lokal persisten dan pengambilan terbatas

Foto yang direlay divalidasi untuk tipe MIME, signature berkas, dan ukuran, lalu ditulis dengan nama file acak yang dibuat server di bawah `storage/uploads/guests`. Volume unggahan Compose mempertahankan direktori itu melampaui penggantian kontainer. MongoDB hanya menyimpan metadata dan status terbatas; byte gambar tidak pernah di-embed di MongoDB.

Desain repository tidak membuat atau mengembalikan tautan Drive publik. Browser hanya menerima URL relatif yang dilindungi `GET /api/v1/guests/:id/image`, yang memerlukan `admin` atau `superadmin` terautentikasi dan menyajikan salinan lokal dengan `Cache-Control: private, no-store`. File id Drive upstream, token relay, path filesystem, dan kode kegagalan internal tidak terlihat oleh browser.

Ini adalah desain privasi repository, bukan bukti state akun Google yang sebenarnya. Relay membaca unggahan Form asli di tempat (tidak ada salinan folder yang dibuat), sehingga izin berbagi Drive yang sudah ada dan visibilitasnya masih harus diperiksa oleh operator pada akun target.

### 11.3 Budget gambar agregat, isolasi kegagalan, dan coba ulang

Satu eksekusi sinkronisasi mengizinkan paling banyak **50 percobaan relay** dalam **jendela agregat gambar 30 detik** yang ketat. Setiap percobaan hanya menerima sisa jendela sebagai timeout-nya, sehingga relay yang lambat tidak dapat menambahkan timeout per-permintaan penuh di luar budget agregat tersebut.

- `imageFetchedCount`, `imageStoredCount`, `imageFailedCount`, `imageSkippedCount`, dan `imageDeferredCount` memisahkan percobaan, tulis lokal yang berhasil, kegagalan, salinan tersimpan yang tidak berubah, dan penundaan karena budget.
- Kegagalan relay, validasi, atau penyimpanan lokal per gambar tidak menghapus atau membatalkan catatan tamu. Tamu tetap dengan `imageStatus: "failed"` dan kode diagnostik internal, dan sinkronisasi berikutnya mencoba ulangnya. Tulis lokal yang gagal dinormalisasi menjadi `IMAGE_STORAGE_ERROR`, menghapus berkas parsial secara best-effort, dan tidak mencegah pemrosesan gambar berikutnya dalam batch.
- Budget 50 percobaan atau 30 detik yang habis menandai pekerjaan gambar yang tersisa sebagai ditunda dan menambah `imageDeferredCount`; sinkronisasi berikutnya dapat mencobanya ulang.
- Kegagalan mempersist metadata tamu/gambar wajib tidak dikonversi menjadi ringkasan sukses palsu; kegagalan dependensi basis data tetap terlihat.
- Kegagalan autentikasi, respons, redirect, dan timeout pada cabang daftar tetap berupa envelope error HTTP. Kegagalan relay atau penyimpanan lokal per gambar terisolasi dan biasanya menghasilkan ringkasan sinkronisasi `200` yang sukses dengan `imageFailedCount` atau `imageDeferredCount`; kode gambar internal tidak pernah disajikan sebagai error envelope HTTP.

## 12. Observability dan health

| Sinyal | Perilaku terimplementasi |
|---|---|
| Request ID | Dikembalikan di `X-Request-ID`; tersedia untuk penanganan permintaan/error |
| Envelope error | Kode/pesan stabil dan detail field aman opsional |
| Health | `/api/health` melaporkan liveness proses tanpa kredensial |
| Readiness | `/api/ready` melaporkan state koneksi MongoDB tanpa mengekspos URI |
| Pembersihan impor | Pembersihan terjadwal menghapus artefak/issue bertahap yang kedaluwarsa dan mencegah commit terlambat |
| Startup produksi | Gagal secara fail-closed pada konfigurasi tidak aman atau identitas trafo non-kanonik |

Repository tidak berisi pipeline metrics/trace produksi yang lengkap. Hal itu tetap menjadi kekhawatiran operasional alih-alih klaim arsitektur yang terimplementasi.

## 13. Batas verifikasi backend

Bukti backend terdiri dari suite unit/integration, gate kontrak API statis, verifier ground-truth, gate lint/type/build, pemeriksaan kontrol rilis, dan pemeriksaan runtime Compose lokal sekali pakai yang dicatat dalam [strategi testing](../testing/strategy.md). Suite repository yang hijau tidak membuktikan konfigurasi produksi, migrasi produksi, sinkronisasi eksternal yang berhasil, publikasi image produksi, atau deployment produksi.