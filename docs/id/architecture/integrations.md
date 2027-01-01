# Arsitektur Integrasi Eksternal yang Terimplementasi — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented External Integration Architecture — SIGAP ULP Labuhan](../../architecture/integrations.md).

**Status:** Implementasi integrasi repository seperti direkonsiliasi pada 16 Desember 2026 dan diperbarui untuk relay foto lazy pada 29 Desember 2026. Dokumen ini menggambarkan sinkronisasi tamu khusus backend, daftar tamu dan relay foto yang masing-masing dilindungi token terpisah, serta perilaku Leaflet/OpenStreetMap. Repository berisi sumber Apps Script kanonik, kontrak token/respons, dan kebijakan redirect yang ketat. Sebuah deployment Apps Script yang dilindungi telah dipublikasikan dan satu foto sintetis nyata telah direlay dan disimpan end to end; penyediaan secret, rotasi, dan persetujuan produksi tetap menjadi gate rilis milik operator.

**Keputusan:** [ADR-0007](../decisions/ADR-0007-google-form-sync-integration.md)

**Kontrak API:** [endpoint tamu dan kode error](../api/overview.md#10-tamu-dan-sinkronisasi-google).

**Sumber Apps Script:** [integrations/google-apps-script](../../../integrations/google-apps-script/README.md).

## 1. Dependensi eksternal

| Dependensi | Arah | Paparan browser | Batas saat ini |
|---|---|---|---|
| Sumber tamu Google Apps Script | Backend mengambil dari Google; Google tidak menulis ke MongoDB secara langsung | Tidak ada | URL berasal dari konfigurasi server; sumber skrip kanonik ada di repository, tetapi versi yang di-deploy masih harus dipublikasikan dan smoke-tested |
| Unggahan Google Drive di balik Form | Cabang daftar lazy hanya membaca jawaban Form dan mengekstrak file id Drive asli; backend menarik byte setiap file asli sesuai kebutuhan melalui relay yang dilindungi token | Tidak ada | Sumber tidak meminta izin berbagi publik dan file id tetap internal, tetapi file asli mempertahankan state berbagi Drive yang sudah ada, yang tetap menjadi item pemeriksaan milik operator |
| Tile OpenStreetMap | Browser meminta tile publik untuk merender peta | Hanya URL tile; tanpa endpoint atau kredensial Google | Ketersediaan eksternal dan kebijakan penggunaan tetap merupakan dependensi operasional |

Browser boleh mengetahui URL tile OpenStreetMap yang diperlukan untuk merender peta. Browser tidak boleh mengetahui endpoint Google Apps Script, token daftar, token relay, file id Google, URI MongoDB, atau secret server apa pun.

## 2. Sinkronisasi tamu Google yang terimplementasi

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as React SPA
    participant API as API tamu
    participant Sync as Service sinkronisasi tamu
    participant Client as HTTP client keluar
    participant GAS as Aplikasi web Google Apps Script
    participant DB as MongoDB guest_visits

    Admin->>SPA: Klik sinkronisasi buku tamu
    SPA->>API: POST /api/v1/guests/sync dengan session + CSRF + Origin
    API->>API: Autentikasi dan syaratkan admin/superadmin
    API->>Sync: Mulai sinkronisasi terbatas
    Sync->>Client: Permintaan ke endpoint khusus server yang dikonfigurasi dengan token daftar
    Client->>GAS: HTTPS GET dengan redirect terbatas
    alt Timeout
        GAS--xClient: Tidak ada respons sebelum batas waktu
        Client-->>Sync: Timeout
        Sync-->>API: 504 UPSTREAM_TIMEOUT
        API-->>SPA: Ringkasan error tanpa baris fallback
    else Respons invalid/tidak terotorisasi
        GAS-->>Client: Payload invalid atau token daftar ditolak
        Client-->>Sync: Respons upstream invalid atau tidak terotorisasi
        Sync-->>API: 502 UPSTREAM_INVALID_RESPONSE / UPSTREAM_AUTH_FAILED
        API-->>SPA: Ringkasan error tanpa baris fallback
    else Respons valid
        GAS-->>Client: Array JSON terbatas
        Client-->>Sync: Respons mentah
        Sync->>Sync: Validasi envelope dan setiap catatan
        Sync->>Sync: Turunkan fingerprint SHA-256 versi-2
        Sync->>DB: Bulk upsert yang baru dan lewati fingerprint yang sudah ada
        DB-->>Sync: jumlah inserted / duplicate
        Sync-->>API: ringkasan fetched / inserted / skipped / rejected
        API-->>SPA: Envelope ringkasan 200
    end
```

Frontend hanya mengirim `{}` ke endpoint sinkronisasi. URL yang diberikan klien diabaikan. Route saat ini memerlukan `admin` atau `superadmin` terautentikasi; login dan route guest-sync masing-masing memiliki rate limiter khusus, dan route guest-sync secara tambahan menggabungkan permintaan konkuren menjadi satu pengambilan upstream dan upsert basis data yang aktif.

### 2.1 Relay foto tamu

```mermaid
sequenceDiagram
    autonumber
    participant Sync as Service sinkronisasi tamu
    participant Client as HTTP client keluar
    participant GAS as Aplikasi web Google Apps Script
    participant Drive as Unggahan Form asli (Drive)
    participant FS as Volume unggah persisten
    participant DB as MongoDB guest_visits

    Sync->>Client: Baca images[].fileId dari payload daftar (per foto)
    Client->>GAS: GET /exec?action=image&fileId=…&token=…
    GAS->>GAS: Bandingkan token dengan Script Property
    GAS->>Drive: Baca byte unggahan asli
    Drive-->>GAS: Byte (≤ 5 MiB)
    GAS-->>Client: JSON {mimeType, size, base64}
    Client-->>Sync: Payload base64 terbatas
    Sync->>Sync: Validasi MIME, signature, dan ukuran
    Sync->>FS: Tulis nama file acak di bawah storage/uploads/guests
    Sync->>DB: Simpan imageMetadata + imageStatus=available
    Note over FS,DB: File sebelumnya dihapus hanya setelah metadata baru tersimpan
```

Cabang relay adalah respons terpisah dari cabang daftar sehingga payload daftar tamu
tetap kecil dan sama sekali tidak melakukan pekerjaan Drive: cabang itu mengekstrak file id
setiap foto dari jawaban Form dan menyerahkan transfer byte ke panggilan relay per-foto
di dalam budget gambar terpisah milik backend. Setiap cabang memiliki token
bersamanya sendiri, dan skrip repository membandingkan kedua token melalui
digest SHA-256 berukuran tetap sebelum menyajikan data Form atau Drive. Token
tidak pernah dikembalikan kepada pemanggil. Backend menyimpan byte secara lokal;
browser hanya pernah memuat `GET /api/v1/guests/:id/image`, yang memerlukan
sesi `admin` atau `superadmin` terautentikasi. Ini adalah jalur privasi repository yang
terimplementasi. Relay membaca unggahan asli di tempat, sehingga state berbagi
Drive yang sudah ada pada file asli tetap menjadi item pemeriksaan milik operator.

## 3. Konfigurasi dan batas keluar

| Pengaturan/perilaku | Implementasi saat ini |
|---|---|
| URL Google Apps Script | Variabel lingkungan runtime backend `GOOGLE_FORM_APPS_SCRIPT_URL`; tidak pernah dibundel atau dikembalikan; hanya bentuk stabil `https://script.google.com/macros/s/<deployment-id>/exec` yang diterima |
| Token daftar tamu | Variabel lingkungan runtime backend `GOOGLE_FORM_LIST_TOKEN` atau `GOOGLE_FORM_LIST_TOKEN_FILE` berbasis file (tepat salah satu); nilai yang sama disimpan sebagai Script Property Apps Script `GOOGLE_FORM_LIST_TOKEN`; minimal 32 karakter, independen dari token relay, tidak pernah dibundel, dikembalikan, atau di-log; startup produksi mewajibkannya ketika `GOOGLE_FORM_APPS_SCRIPT_URL` dikonfigurasi |
| Token relay foto tamu | Variabel lingkungan runtime backend `GOOGLE_FORM_IMAGE_RELAY_TOKEN` atau `GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE` berbasis file (tepat salah satu); nilai yang sama disimpan sebagai Script Property Apps Script `GOOGLE_FORM_IMAGE_RELAY_TOKEN`; minimal 32 karakter saat dikonfigurasi, independen dari token daftar, tidak pernah dibundel, dikembalikan, atau di-log; kondisional/opsional saat relay foto tidak diaktifkan |
| Validasi URL | Hanya HTTPS; tanpa kredensial tersemat; port HTTPS standar; bentuk host/path yang disetujui; tanpa query, fragment, atau segmen traversal pada URL yang dikonfigurasi; tanpa fallback localhost/demo |
| Allowlist host awal | Tepat `script.google.com` dengan path `/macros/(s/)?<deployment-id>/exec` |
| Kebijakan redirect | Paling banyak dua redirect; setiap tujuan harus berupa path `exec` Apps Script yang disetujui di `script.google.com` atau tepat `https://script.googleusercontent.com/macros/echo` pada port 443 dengan parameter query `user_content_key` yang tidak kosong (parameter `lib` opsional ditoleransi), dan tanpa kredensial, fragment, kunci duplikat, kunci query tambahan, atau segmen traversal |
| Timeout | 10 detik untuk permintaan daftar dan paling banyak 10 detik untuk setiap permintaan relay; satu eksekusi sinkronisasi memproses paling banyak 50 percobaan relay dalam jendela gambar 30 detik yang ketat, dan setiap timeout relay dibatasi oleh sisa jendela |
| Respons maksimum | 5 MiB untuk respons daftar, 8 MiB untuk respons relay base64; keduanya diperiksa dari `Content-Length` dan selama streaming |
| Ukuran foto tersimpan | 5 MiB per foto tamu, 5 MiB per foto trafo, 2 MiB per avatar |
| URL tile OpenStreetMap | Konfigurasi runtime/build publik frontend; tidak berisi secret |

Runtime menerima satu sumber inline atau satu sumber berbasis file per token dan menolak keduanya secara bersamaan. Kontrak Compose meneruskan kedua variabel `*_FILE` dan me-mount direktori secret yang dikelola operator read-only di bawah `/run/secrets`; di produksi, satu sumber token daftar diwajibkan saat `GOOGLE_FORM_APPS_SCRIPT_URL` dikonfigurasi dan boleh tidak ada selain itu, sedangkan sumber token relay selalu boleh tidak ada.

Tidak ada fallback `localhost`/development, endpoint demo, URL skrip publik yang di-hard-code, atau seed tamu statis di jalur produksi.

## 4. Kontrak validasi payload

Envelope upstream yang terimplementasi adalah array JSON. Setiap objek divalidasi secara independen:

1. Respons harus JSON valid dan nilai top-level harus berupa array.
2. Alias kunci sumber yang diterima diperiksa untuk timestamp, ID sumber, nama tamu, nama petugas, telepon, ID pelanggan, dan keperluan.
3. Nama tamu wajib, di-trim, dan maksimal 200 karakter.
4. Nama petugas opsional untuk respons legacy, di-trim, dan maksimal 200 karakter. Nilai upstream yang tidak kosong memperbarui kunjungan yang sudah ada tanpa mengubah fingerprint-nya.
5. Telepon wajib dan harus berisi 9–15 digit setelah karakter non-digit dihapus. String asli dipertahankan, sehingga digit nol di depan tidak hilang.
6. Keperluan wajib, di-trim, dan maksimal 1.000 karakter.
7. ID pelanggan opsional dan dibatasi 64 karakter; tidak pernah dikarang.
8. Teks timestamp sumber dibatasi 100 karakter. Nilai yang dapat diurai menjadi `timestamp`; nilai yang tidak dapat diurai membiarkan `timestamp: null` dan mempertahankan `timestampRaw`.
9. ID catatan sumber opsional dan dipertahankan saat disediakan.
10. Field tak dikenal diabaikan alih-alih menjadi kolom kanonik.
11. Catatan yang formatnya rusak dihitung/dilaporkan dan tidak pernah diganti dengan placeholder.
12. Field foto opsional (`imageStatus`, array `images` berisi `{ fileId }`, dan `imageErrorCode`) divalidasi terpisah dari field kunjungan. Sebuah respons boleh membawa beberapa foto. Payload daftar tidak membawa nama foto, tipe MIME, atau ukuran; hal itu diturunkan dari respons relay saat backend mengambil setiap foto. Field-field itu tidak pernah memengaruhi `syncFingerprint`, sehingga sebuah foto tidak dapat membuat atau memecah sebuah kunjungan, dan kegagalan relay/penyimpanan per foto terisolasi dari foto lainnya dan dari catatan tamu.

Sumber Apps Script kanonik ada di
[`integrations/google-apps-script`](../../../integrations/google-apps-script/README.md).
Sumber itu mengembalikan daftar tamu sebagai array JSON top-level dan menjaga cabang foto
terpisah. Alias kunci toleran milik repository adalah perilaku kompatibilitas yang
terimplementasi, bukan bukti bahwa deployment nyata telah
diuji kontrak.

## 5. Idempotensi dan fingerprinting

```mermaid
flowchart LR
    A["Catatan sumber tervalidasi"] --> B["Kanonisasi timestamp raw,\nnama tamu, dan digit telepon"]
    B --> C["Pembatas panjang per field\ndengan prefiks v2"]
    C --> D["Fingerprint SHA-256"]
    D --> E{"Fingerprint sudah ada?"}
    E -->|Ya| F["Lewati duplikat\nhitung duplicateSkipped"]
    E -->|Tidak| G["Sisipkan catatan baru\nhitung insertedCount"]
```

- Fingerprint versi-2 mencakup teks timestamp sumber yang ternormalisasi, nama tamu, dan digit telepon.
- Nilai field dibatasi panjangnya dan berversi sehingga ambiguitas pemisah tidak dapat menimbulkan tabrakan.
- Index MongoDB unik pada `syncFingerprint` adalah pertahanan duplikat terakhir.
- Sinkronisasi berulang terhadap baris sumber yang tidak berubah tidak menghasilkan dokumen tamu tambahan.
- Timestamp kunjungan sumber dan waktu sinkronisasi server tetap field terpisah. `syncedAt` tidak pernah disalin ke `timestamp`.

## 6. Perilaku kegagalan

| Kondisi | HTTP/hasil | Perilaku data |
|---|---|---|
| Konfigurasi integrasi tidak ada/invalid | `503 DEPENDENCY_UNAVAILABLE` | Tanpa pengambilan dan tanpa penyisipan |
| Token daftar tamu tidak ada | `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` | Tanpa pengambilan dan tanpa penyisipan |
| Upstream menolak token daftar tamu | `502 UPSTREAM_AUTH_FAILED` | Hasil pengambilan tidak diurai dan tanpa penyisipan |
| Autentikasi daftar upstream tidak dikonfigurasi | `503 UPSTREAM_AUTH_NOT_CONFIGURED` | Hasil pengambilan tidak diurai dan tanpa penyisipan |
| Timeout DNS/TLS/koneksi/baca | `504 UPSTREAM_TIMEOUT` | Tanpa catatan fallback parsial |
| Upstream non-sukses/bentuk/body invalid | `502 UPSTREAM_INVALID_RESPONSE` | Tidak ada catatan tak tervalidasi yang disisipkan |
| Redirect di luar bentuk echo resmi Google | `502 UPSTREAM_INVALID_RESPONSE` | Tanpa pengambilan target redirect dan tanpa penyisipan |
| Satu catatan rusak | Ringkasan `200` dengan `rejectedCount` saat array pembungkusnya valid | Catatan valid boleh disisipkan; catatan rusak tidak |
| Fingerprint sudah ada | Ringkasan `200` dengan jumlah duplikat | Tanpa penyisipan duplikat |
| Token relay tidak dikonfigurasi | Ringkasan `200` dengan `imageFailedCount` dan `imageErrorCode: "IMAGE_RELAY_NOT_CONFIGURED"` | Catatan tamu dipertahankan; tidak ada foto yang disimpan |
| Relay foto tidak terjangkau, timeout, atau invalid | Ringkasan `200` dengan `imageFailedCount` | Catatan tamu dipertahankan dengan `imageStatus: "failed"`; sinkronisasi berikutnya mencoba ulang |
| Tulis ke volume unggahan lokal gagal | Ringkasan `200` dengan `imageFailedCount` dan `imageErrorCode: "IMAGE_STORAGE_ERROR"` internal | Catatan tamu dipertahankan; berkas parsial dihapus best-effort; gambar berikutnya dilanjutkan dan sinkronisasi berikutnya mencoba ulang |
| Foto sudah tersimpan dan tidak berubah | Ringkasan `200` dengan `imageSkippedCount` | Tanpa permintaan relay dan tanpa berkas baru |
| Budget percobaan relay atau waktu gambar habis | Ringkasan `200` dengan `imageDeferredCount` | Catatan tamu dipertahankan dengan `imageStatus: "failed"` dan `imageErrorCode: "IMAGE_SYNC_DEFERRED"`; sinkronisasi berikutnya mencoba ulang |
| MongoDB tidak tersedia | `503 DEPENDENCY_UNAVAILABLE` | Tanpa ringkasan sukses palsu |
| Kegagalan CSRF/origin/peran | `403 CSRF_FAILED` atau `403 FORBIDDEN` | Tanpa pengambilan/penyisipan |

Nilai `imageErrorCode` yang disebutkan dalam tabel ini adalah diagnostik internal baris tamu, bukan kode envelope API HTTP. Kegagalan relay dan penyimpanan lokal biasanya menyelesaikan sinkronisasi daftar yang membungkusnya sebagai HTTP `200` dan menambah `imageFailedCount`; pekerjaan yang dilewati karena budget gambar agregat habis menambah `imageDeferredCount`.

Implementasi saat ini tidak menyisipkan tamu fallback statis apa pun.

## 7. Integrasi OpenStreetMap

```mermaid
flowchart LR
    SPA["Peta Leaflet"] -->|"GET resource tile"| OSM["Layanan tile OpenStreetMap"]
    API["GeoJSON dashboard/peta backend"] --> SPA
    OSM -->|"Gambar tile"| SPA
    SPA --> Popup["Popup trafo dan aksi detail"]
```

- Leaflet mengonsumsi data GeoJSON `FeatureCollection` dari backend.
- Koordinat backend berurutan longitude-first; frontend tidak menukarnya.
- Hanya feature point valid yang menerima marker.
- Atribusi OpenStreetMap tetap terlihat.
- Kegagalan tile menampilkan state error peta; tidak menciptakan posisi trafo palsu atau mengubah data kanonik.
- Layanan tile kustom/internal dapat dipilih nanti, tetapi aturan atribusi dan urutan data tetap tidak berubah.

## 8. Keamanan dan privasi

1. Endpoint Google tidak ada di source map frontend, bundle, respons API, maupun penyimpanan browser.
2. Permintaan keluar hanya HTTPS dan memvalidasi setiap tujuan redirect.
3. Ukuran respons dan timeout membatasi operasi upstream.
4. Log/respons berisi jumlah dan error aman, bukan dataset tamu penuh atau body upstream.
5. Akses, ekspor, audit, dan retensi PII tamu/pelanggan memerlukan kebijakan yang masih belum disetujui.
6. Route guest-sync memiliki rate limiter khusus per-pengguna/per-alamat dan koordinasi single-flight, sehingga lonjakan permintaan tidak dapat melipatgandakan panggilan upstream atau tulisan basis data.
7. Desain foto tamu repository menghindari tautan berbagi publik: sumber Apps Script tidak meminta izin publik dan tidak pernah menyalin foto, cabang relay memerlukan token independennya, backend menyimpan salinan lokal, dan browser hanya dapat membaca salinan lokal itu melalui endpoint admin terautentikasi. Relay membaca unggahan asli di tempat, sehingga state berbagi Drive yang sudah ada tetap menjadi item pemeriksaan milik operator.
8. Cabang daftar tamu juga memerlukan token bersamanya sendiri, jadi mengetahui URL deployment tidak cukup untuk membaca PII tamu.
9. Token daftar, token relay, dan file id upstream tidak pernah diserialisasi ke respons API, baris log, atau berkas ekspor.

## 9. Batas verifikasi

Test integrasi menggunakan payload upstream yang di-mock untuk membuktikan penyisipan valid,
lewati duplikat, penolakan baris rusak, tanpa penyisipan fallback, batas respons,
validasi redirect/host, perilaku timeout/error, penggabungan single-flight dari
permintaan konkuren, batas rate khusus, coba ulang setelah sinkronisasi yang gagal,
penyimpanan dan pengambilan foto tamu privat, isolasi kegagalan foto tamu,
serta siklus hidup unggah/ganti/hapus foto trafo.

Test tersebut tidak membuktikan bahwa deployment Apps Script yang dilindungi terjangkau,
disetujui, atau kompatibel, dan tidak membuktikan perilaku Drive akun Google nyata
di luar smoke test yang telah dijalankan. Sebuah deployment yang dilindungi telah
dipublikasikan dan satu foto sintetis nyata telah direlay dan disimpan end to end,
tetapi persetujuan operator, penyediaan dan rotasi Script Property, serta
pemeriksaan state berbagi Drive nyata pada unggahan asli tetap
diperlukan sebelum jalur yang dilindungi dapat dinyatakan terbukti untuk produksi.