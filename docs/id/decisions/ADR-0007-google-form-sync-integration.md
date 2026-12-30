# ADR-0007: Sinkronisasi Tamu Google Server-Only dengan Idempotensi Fingerprint

> Terjemahan bahasa Indonesia dari [ADR-0007: Server-Only Google Guest Synchronization with Fingerprint Idempotency](../../decisions/ADR-0007-google-form-sync-integration.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 16 Desember 2026. Sumber Apps Script kanonik, kebijakan redirect Google yang sempit, kontrak token list/relay terpisah, dan desain relay foto tamu privat adalah bagian dari repository. Diamandemen pada 29 Desember 2026: relay foto bersifat lazy (cabang list mengekstrak ID file Drive tanpa pekerjaan Drive apa pun; cabang relay membaca unggahan asli di tempat alih-alih menyalinnya ke folder privat), batas foto tamu adalah 5 MiB, dan deployment yang dilindungi telah dipublikasikan dan di-smoke test dengan foto sintetis nyata. Persetujuan operator, penyediaan dan rotasi Script Property, dan pemeriksaan status berbagi Drive unggahan asli tetap menjadi gate rilis milik operator.

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27; rekonsiliasi redirect, relay foto, dan halaman pelanggan 2026-12-16; diamandemen relay foto lazy dan foto tamu 5 MiB 2026-12-29.

## Konteks

Buku tamu diisi melalui Google Form/Apps Script. SIGAP harus memungkinkan administrator mengambil catatan tersebut tanpa mengekspos endpoint eksternal atau kredensial ke browser, menduplikasi catatan pada sinkronisasi berulang, atau menyisipkan data fallback ketika layanan upstream tidak tersedia.

Audit Phase 0 menemukan bahwa baseline dapat menyisipkan catatan fallback statis. Audit itu juga menetapkan bahwa URL Apps Script nyata, identitas deployment, kontrak payload yang diharapkan, dan strategi autentikasi belum disediakan. Dependensi eksternal tersebut tidak dapat disimpulkan dengan aman.

## Keputusan

### 1. Integrasi server-only

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as SPA React
    participant API as API tamu backend
    participant Client as Klien HTTP keluar
    participant GAS as Web app Google Apps Script
    participant DB as MongoDB guest_visits

    Admin->>SPA: Minta sinkronisasi
    SPA->>API: POST /api/v1/guests/sync dengan session + CSRF + Origin
    API->>API: Autentikasi dan perlukan admin/superadmin
    API->>Client: Ambil endpoint yang terkonfigurasi server
    Client->>GAS: HTTPS GET dengan redirect terbatas
    GAS-->>Client: Respons terbatas
    Client-->>API: Respons mentah
    API->>API: Validasi envelope dan setiap catatan
    API->>API: Turunkan fingerprint versi-2
    API->>DB: Insert fingerprint baru dan lewati yang sudah ada
    DB-->>API: Jumlah inserted dan duplicate
    API-->>SPA: ringkasan fetched / inserted / skipped / rejected
```

1. Browser hanya memanggil `POST /api/v1/guests/sync` di backend SIGAP dan hanya mengirim `{}`.
2. URL Apps Script adalah konfigurasi server runtime. URL ini tidak tertanam di source frontend, source map, respons API, penyimpanan browser, atau log normal.
3. URL yang disediakan klien dan nilai body lain diabaikan.
4. Backend melakukan permintaan HTTPS keluar dengan timeout 10 detik, limit respons 5 MiB, dan paling banyak dua redirect.
5. Endpoint terkonfigurasi harus berbentuk stabil `https://script.google.com/macros/s/<deployment-id>/exec`. URL ephemeral `script.googleusercontent.com/macros/echo?...` tidak pernah disimpan dalam konfigurasi.
6. Setiap tujuan redirect divalidasi ulang. Redirect diterima hanya ketika itu adalah jalur `exec` Apps Script yang disetujui di `script.google.com` atau tepat `https://script.googleusercontent.com/macros/echo` di port 443 dengan parameter query `user_content_key` yang tidak kosong (parameter `lib` opsional ditoleransi). Tidak boleh berisi kredensial, fragment, kunci duplikat, kunci query ekstra, atau segmen traversal di dalamnya. Tujuan lain lainnya menggagalkan permintaan dengan `502 UPSTREAM_INVALID_RESPONSE` sebelum target diambil.
7. Konfigurasi URL yang hilang atau tidak valid gagal secara fail-closed dengan `503 DEPENDENCY_UNAVAILABLE`; token list yang hilang gagal secara fail-closed sebelum permintaan apa pun dengan `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED`. Tidak ada fallback localhost, demo, atau produksi.
8. Layanan eksternal tidak dapat menulis MongoDB secara langsung. Backend adalah satu-satunya penulis integrasi.
9. Cabang daftar tamu memerlukan token bersama server-only miliknya sendiri (`GOOGLE_FORM_LIST_TOKEN`). Cabang relay foto tamu memerlukan token server-only terpisah dan independen (`GOOGLE_FORM_IMAGE_RELAY_TOKEN`). Setiap token terkonfigurasi harus berisi setidaknya 32 karakter, nilainya harus berbeda, dan tidak boleh salah satunya masuk ke kode frontend, penyimpanan browser, respons API, atau log normal. Startup produksi memerlukan token list; token relay bersifat kondisional dan boleh tetap tidak ada ketika relay foto tidak diaktifkan. Untuk setiap token, runtime menerima nilai inline atau path `*_FILE` yang cocok, tidak keduanya, dan kontrak Compose meneruskan kedua bentuk sambil me-mount secret berbasis file read-only di bawah `/run/secrets`. Token dibandingkan dalam constant time.
10. Route memiliki rate limiter khusus yang terikat user terautentikasi dan alamat klien tepercaya. Budget default adalah 10 permintaan per 60 detik per bucket (`GUEST_SYNC_RATE_LIMIT_MAX`, `GUEST_SYNC_RATE_LIMIT_WINDOW_MS`) dan permintaan yang ditolak mengembalikan `429 RATE_LIMITED` tanpa mencapai integrasi upstream.
11. Permintaan sinkronisasi konkuren digabungkan menjadi satu fetch upstream dan upsert database yang aktif. Pemanggil pertama dan setiap pemanggil yang menunggu menerima hasil yang sama, dan operasi yang gagal melepaskan slot aktif sehingga permintaan berikutnya mencoba ulang.
12. Sinkronisasi tetap manual. Scheduler memerlukan model ancaman dan fase terpisah.

### 2. Validasi catatan strict dan tanpa placeholder

1. Validasi envelope respons dan setiap catatan secara independen di bawah kontrak kompatibilitas yang diimplementasikan.
2. Respons top-level harus berupa array JSON.
3. Perlukan nama tamu yang tidak kosong maksimum 200 karakter, purpose maksimum 1,000 karakter, dan telepon yang berisi 9–15 digit setelah karakter non-digit dihapus.
4. Pertahankan teks telepon asli sehingga nol di depan tidak hilang.
5. Jaga ID pelanggan tetap opsional dan terbatas; jangan pernah mengarangnya.
6. Jaga nama petugas tetap opsional untuk respons legacy dan terbatas 200 karakter. Nilai yang tidak kosong memperbarui kunjungan yang ada tanpa mengubah fingerprint-nya.
7. Pertahankan teks timestamp sumber. Nilai yang dapat di-parse menjadi `timestamp`; nilai yang tidak dapat di-parse membiarkan `timestamp: null` dan mempertahankan `timestampRaw`. Jangan pernah menggantikan waktu sinkronisasi server.
8. Pertahankan ID catatan sumber opsional.
9. Abaikan kolom upstream yang tidak dikenal alih-alih mempromosikannya menjadi kolom kanonik.
10. Tolak catatan yang rusak dan laporkan `rejectedCount`; jangan menyisipkan placeholder, tamu fallback, atau kolom kanonik sintetis.
11. Envelope upstream yang tidak valid, respons yang tidak berhasil, redirect yang tidak valid, atau timeout menghasilkan error dan tidak ada penyisipan fallback.

Alias kunci sumber yang diterima dan diimplementasikan terdokumentasi di [arsitektur integrasi](../architecture/integrations.md#4-kontrak-validasi-payload). Ini adalah perilaku kompatibilitas, bukan bukti bahwa deployment nyata telah diuji kontrak.

### 3. Idempotensi

1. Turunkan fingerprint SHA-256 versi-2 dari teks timestamp sumber ternormalisasi, nama tamu, dan digit telepon menggunakan kolom yang dibatasi panjang.
2. Tegakkan index unik pada `syncFingerprint`.
3. Sisipkan catatan valid baru ketika fingerprint tidak ada; lewati ketika ada.
4. Sinkronisasi berulang baris sumber yang tidak berubah tidak menghasilkan dokumen tamu tambahan.
5. Nama petugas yang tidak kosong dapat memperbarui kunjungan yang ada tanpa mengubah fingerprint atau membuat duplikat.
6. Simpan `syncedAt` terpisah dari timestamp kunjungan sumber.

```mermaid
flowchart LR
    A["Catatan sumber tervalidasi"] --> B["Normalisasi teks timestamp,\nnama tamu, dan digit telepon"]
    B --> C["Batas panjang kolom\ndengan prefiks v2"]
    C --> D["Fingerprint SHA-256"]
    D --> E{"Fingerprint ada?"}
    E -->|Ya| F["Lewati duplikat\nhitung duplicateSkipped"]
    E -->|Tidak| G["Sisipkan catatan baru\nhitung insertedCount"]
```

### 4. Pelaporan hasil dan kegagalan

Sinkronisasi yang berhasil mengembalikan jumlah catatan fetched, inserted, duplicate-skipped, dan rejected ditambah waktu penyelesaian server. Respons error menggunakan kode API yang tepat dan tidak pernah mengekspos body, endpoint, atau kredensial upstream.

| Kegagalan | Hasil | Perilaku insert |
|---|---|---|
| Konfigurasi URL hilang atau tidak valid | `503 DEPENDENCY_UNAVAILABLE` | Tidak ada insert |
| Token list hilang | `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` | Tidak ada permintaan upstream dan tidak ada insert |
| Upstream menolak token list | `502 UPSTREAM_AUTH_FAILED` | Tidak ada insert tanpa validasi |
| Autentikasi list upstream tidak terkonfigurasi | `503 UPSTREAM_AUTH_NOT_CONFIGURED` | Tidak ada insert tanpa validasi |
| Timeout | `504 UPSTREAM_TIMEOUT` | Tidak ada insert fallback |
| Payload tidak valid/tidak berhasil dari upstream | `502 UPSTREAM_INVALID_RESPONSE` | Tidak ada insert tanpa validasi |
| Tujuan redirect ditolak | `502 UPSTREAM_INVALID_RESPONSE` | Tidak ada insert; target redirect tidak diambil |
| Catatan individual rusak | ringkasan `200` dengan jumlah rejected ketika payload pembungkusnya valid | Hanya catatan valid yang boleh insert |
| Fingerprint sudah ada | ringkasan `200` dengan jumlah duplicate | Tidak ada insert duplikat |
| Rate permintaan di atas batas maksimum khusus | `429 RATE_LIMITED` | Tidak ada panggilan upstream dan tidak ada insert |
| Database tidak tersedia | `503 DEPENDENCY_UNAVAILABLE` | Tidak ada sukses palsu |
| Token relay tidak ada, satu relay foto gagal, atau write unggahan lokal gagal | ringkasan `200` dengan `imageFailedCount` dan `imageErrorCode` internal tamu | Catatan tamu dipertahankan; foto dicoba ulang oleh sinkronisasi berikutnya |
| Budget 50 percobaan atau 30 detik untuk gambar habis | ringkasan `200` dengan `imageDeferredCount` | Catatan tamu dipertahankan; foto ditunda dan dicoba ulang oleh sinkronisasi berikutnya |

Kode gambar yang digunakan ringkasan itu adalah diagnostik baris tamu internal, bukan error envelope API HTTP. Pemetaan stabil error-relay-ke-internal bersifat normatif dalam [kontrak API](../api/overview.md#141-nilai-imageerrorcode-internal-tamu).

### 5. Relay foto tamu privat

1. Google Form memiliki satu pertanyaan unggah file opsional berjudul `Foto Dokumentasi`. Sumber Apps Script repository mengekstrak ID Drive file yang diunggah secara lazy dan membaca aslinya di tempat selama relay; ini tidak pernah menyalin foto ke folder dan tidak meminta izin berbagi publik. Apakah unggahan asli dibagikan dengan tepat di akun Google target tetap menjadi gate verifikasi operator.
2. Cabang daftar tamu mengembalikan array JSON top-level dan memerlukan `GOOGLE_FORM_LIST_TOKEN` server-only. Nilai yang sama disimpan sebagai Script Property Apps Script dengan nama itu. Token terkonfigurasi harus berisi setidaknya 32 karakter, dan startup produksi menolak berjalan tanpanya.
3. Cabang daftar hanya mengembalikan metadata internal untuk foto (`imageStatus` dan array `images` berisi `{ fileId }`, satu entri per foto yang diunggah). Byte foto dilayani oleh cabang `action=image` terpisah sehingga payload daftar tetap kecil dan tidak melakukan pekerjaan Drive.
4. Cabang relay memerlukan token kedua yang independen `GOOGLE_FORM_IMAGE_RELAY_TOKEN`, disimpan di environment backend dan Script Property Apps Script yang cocok. Penggunaan ulang token list ditolak oleh runtime maupun skrip. Kedua token dibandingkan dalam constant time, dapat dirotasi, dan tidak pernah dikembalikan ke browser, ditulis ke log, atau tertanam di bundle frontend.
5. Backend memvalidasi tipe MIME yang di-relay, tanda tangan file, dan ukurannya (maksimum 5 MiB), menyimpan byte di volume unggahan persisten, dan hanya menyimpan metadata di MongoDB. Byte gambar tidak pernah tertanam di MongoDB, dan desain repository tidak membuat maupun mengembalikan tautan Drive publik.
6. Browser membaca foto tersimpan hanya melalui `GET /guests/:id/image`, yang memerlukan session `admin` atau `superadmin` yang terautentikasi dan mengembalikan `Cache-Control: private, no-store`.
7. Kolom foto bukan bagian dari `syncFingerprint`. Tamu yang disinkronkan tanpa foto menerimanya pada sinkronisasi berikutnya tanpa membuat kunjungan duplikat, dan unduhan yang gagal atau write volume unggahan lokal tidak pernah menghapus catatan tamu. Ringkasan melaporkan `imageFetchedCount`, `imageStoredCount`, `imageFailedCount`, `imageSkippedCount`, dan `imageDeferredCount` sehingga operator dapat melihat bahwa jalur foto perlu perhatian. Satu run sinkronisasi melakukan paling banyak 50 percobaan relay dalam jendela gambar 30 detik yang strict; setiap percobaan dibatasi oleh sisa jendela sehingga tidak dapat memperluas jendela itu sebesar timeout penuh per permintaan.
8. Foto trafo mengikuti aturan penyimpanan yang sama dengan limit 5 MiB dan endpoint `POST|GET|DELETE /transformers/:id/image` miliknya sendiri. Foto avatar, trafo, dan tamu berbagi satu layanan penyimpanan sehingga validasi, pemeriksaan traversal, dan pembersihan berperilaku identik.

## Konsekuensi

### Positif

- URL eksternal tetap di sisi server.
- Sinkronisasi berulang bersifat idempoten dan dapat diaudit.
- Burst permintaan menghasilkan satu fetch upstream dan satu upsert alih-alih satu per permintaan.
- Data upstream yang hilang/rusak tidak dapat menjadi catatan tamu karangan.
- Waktu kunjungan sumber dan waktu sinkronisasi tetap dapat dibedakan.
- Operator menerima ringkasan jumlah yang jelas dan kode error yang dapat ditindaklanjuti.
- Redirect resmi Google berfungsi tanpa memperluas kebijakan host awal atau mengikuti redirect yang tidak tervalidasi.
- Jalur foto tamu repository menghindari tautan berbagi publik, menjaga binary di luar MongoDB, dan hanya melayani salinan lokal ke administrator terautentikasi. Status berbagi akun Google nyata masih memerlukan verifikasi operator.

### Negatif dan operasional

- Sinkronisasi bergantung pada deployment Apps Script eksternal yang telah dipublikasikan sebagai versi terproteksi dan di-smoke test sekali untuk akun Google sebenarnya, tetapi masih memerlukan persetujuan operator, penyediaan dan rotasi Script Property, dan smoke test berulang setelah setiap perubahan deployment.
- Backend harus memelihara dan melindungi konfigurasi runtime, termasuk token list dan relay independen serta path secret berbasis file yang dikelola operator apa pun.
- Kedua token berjalan sebagai parameter query karena Google Apps Script tidak mengekspos mekanisme custom-header yang andal untuk permintaan web-app; URL-nya karena itu dapat muncul di log permintaan sisi Google. Token harus diperlakukan sebagai secret dengan prosedur rotasi yang terdefinisi.
- Validasi strict per catatan dapat menolak catatan yang sebelumnya tampak sebagai data fallback.
- Semantik fingerprint harus berversi sehingga perubahan kanonikasi di masa depan tidak diam-diam melakukan deduplikasi secara berbeda. Normalisasi telepon ke E.164 adalah fase terpisah yang berversi eksplisit.
- Koordinator single-flight bersifat lokal-proses. Deployment yang menjalankan lebih dari satu instance backend memerlukan lock bersama untuk menjaga satu panggilan upstream tetap aktif lintas instance.
- Layanan upstream masih bisa tidak tersedia; perilaku fail-closed disengaja.
- Menyimpan foto di volume unggahan persisten membuat volume itu menjadi aset sensitif-privasi yang memerlukan keputusan backup, retensi, dan kontrol akses.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Biarkan browser memanggil Apps Script langsung | Mengekspos endpoint/kredensial dan melewati validasi, otorisasi, dan deduplikasi. |
| Biarkan Google menulis MongoDB langsung | Mengekspos akses database dan menciptakan jalur tulis kedua yang tidak diaudit. |
| Sisipkan tamu fallback ketika upstream gagal | Mengarang kunjungan dan mencemari catatan operasional/hukum. |
| Percayai setiap kolom upstream dan paksa nilai rusak menjadi nol/kosong | Menghancurkan perbedaan sumber dan menyembunyikan cacat integrasi. |
| Gunakan hanya timestamp sebagai kunci idempotensi | Dua kunjungan sah dapat berbagi timestamp kasar. |
| Sertakan purpose yang berubah-ubah dalam fingerprint | Koreksi purpose di kemudian hari menciptakan kunjungan duplikat. |
| Poll terus-menerus dari browser | Menjaga dependensi eksternal terekspos dan membuat perilaku coba ulang/beban tidak terkendali. |
| Gunakan URL Apps Script publik opaque tanpa autentikasi permintaan | Kerahasiaan URL saja bukan strategi autentikasi dan dapat mengizinkan pengambilan data tanpa otorisasi. |
| Ikuti redirect secara otomatis dengan `redirect: "follow"` | Menghapus validasi host/path/query per tujuan yang menjaga batas upstream tetap sempit. |
| Simpan tautan berbagi Google Drive untuk foto tamu | Mempublikasikan dokumentasi tamu privat dan mengikat ketersediaan pada izin berbagi eksternal. |
| Tertanamkan byte gambar di dokumen tamu MongoDB | Membengkakkan koleksi operasional dan menghapus siklus hidup file yang terbatas dan tervalidasi. |
| Sertakan foto dalam `syncFingerprint` | Foto yang terlambat atau dikoreksi akan memecah satu kunjungan menjadi dua catatan. |

## Dokumen terkait

- [Skema kanonik](../database/schema.md#9-guestvisits)
- [Kontrak API](../api/overview.md#10-tamu-dan-sinkronisasi-google)
- [Arsitektur integrasi](../architecture/integrations.md)
- [Keputusan yang belum terselesaikan pada rencana implementasi](../implementation-plan.md#8-keputusan-unresolved-yang-eksplisit)