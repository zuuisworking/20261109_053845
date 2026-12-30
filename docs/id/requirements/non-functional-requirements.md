# Persyaratan Non-Fungsional — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Non-Functional Requirements — SIGAP ULP Labuhan](../../requirements/non-functional-requirements.md).

Persyaratan ini membedakan kontrol repository yang sudah diimplementasikan dari bukti produksi yang masih diperlukan. Gate repository yang hijau dengan sendirinya tidak menyetujui deployment produksi.

## 1. Performa dan skalabilitas

- **NFR-01**: Pencarian pelanggan terhadap populasi kanonik 68,742 catatan harus menggunakan predicate yang ter-index, terbatas (bounded), dan di sisi database. Target latensi operasional awal adalah di bawah 500 ms pada profil/environment yang disetujui; test repository tidak membuktikan target produksi tersebut.
- **NFR-02**: Pagination trafo/pelanggan harus terjadi di database; browser dan API tidak boleh memuat seluruh populasi hanya untuk memfilternya.
- **NFR-03**: Peta Leaflet harus tetap dapat digunakan dengan populasi target 1,238 trafo. Clustering atau pemfilteran viewport boleh mengoptimalkan rendering, tetapi jumlah dan ekspor tidak boleh diam-diam menghilangkan catatan.
- **NFR-04**: Ekspor tidak boleh menggunakan potongan (cut-off) 20,000 baris yang implisit. Maksimum aman yang diimplementasikan adalah 100,000 baris; set yang lebih besar harus menghasilkan error eksplisit dan tanpa file parsial. Batas maksimum baris saja tidak membatasi byte yang dihasilkan, jadi ekspor juga harus menegakkan batas maksimum 64 MiB byte output, tidak pernah mem-buffer seluruh ekspor di memori, dan membatasi jumlah ekspor yang dihasilkan secara bersamaan (concurrent).
- **NFR-05**: Preview impor harus membandingkan setiap baris sumber. Optimisasi performa tidak boleh mengurangi populasi yang diperiksa menjadi sekadar sampel.
- **NFR-06**: Commit impor harus menggunakan batch 1,000 baris yang terbatas. Lease 15 menit yang dapat diperpanjang dan progres yang dipersistenkan harus membuat retry/recovery menjadi terbatas.

## 2. Keamanan dan kepatuhan

- **NFR-07**: Password hanya boleh disimpan sebagai hash bcrypt dengan work factor minimal 10.
- **NFR-08**: Session harus menggunakan token acak yang opaque, cookie `HttpOnly`/`SameSite=Lax`/secure untuk production, penyimpanan hash sisi server HMAC-SHA-256, absolute expiry, dan revocation.
- **NFR-09**: Permintaan yang tidak aman (unsafe) harus memerlukan token CSRF yang terikat session dan `Origin` yang diizinkan secara persis; `SameSite` tidak boleh menjadi satu-satunya kontrol.
- **NFR-10**: CORS dengan credential harus mengizinkan hanya origin yang dikonfigurasi secara persis. Refleksi origin arbitrer dan kredensial wildcard dilarang.
- **NFR-11**: Login harus dibatasi rate limit-nya. Rute guest-sync harus memiliki rate limit khusus sendiri yang terikat pada user terautentikasi dan alamat client yang tepercaya, dan permintaan guest-sync bersamaan harus digabungkan (coalesced) menjadi satu fetch upstream dan database upsert yang aktif.
- **NFR-12**: Ukuran request, unggahan, avatar, impor, respons upstream, dan ekspor harus dibatasi secara eksplisit.
- **NFR-13**: Ekspor CSV/XLSX harus menetralkan formula spreadsheet dan meng-quote konten yang tidak aman.
- **NFR-14**: MongoDB tidak boleh terekspos ke jaringan publik dalam topologi deployment yang disetujui.
- **NFR-15**: Production tidak boleh dimulai dengan password administrator default, secret yang dapat dipakai ulang, atau fallback secret yang dapat diprediksi.
- **NFR-16**: Hasil scan dependency/container/secret harus menjadi bukti rilis; temuan critical/high harus memblokir rilis kecuali ada pengecualian yang disetujui dan bertanggal.
- **NFR-17**: Endpoint Google dan kredensial branch harus tetap di sisi server. Permintaan list dan photo-relay harus menggunakan HTTPS, validasi host/path, redirect yang terbatas, timeout, dan batas ukuran respons.
- **NFR-18**: Repository ini mengimplementasikan token branch Google terpisah yang hanya ada di server: `GOOGLE_FORM_LIST_TOKEN` dan `GOOGLE_FORM_IMAGE_RELAY_TOKEN` masing-masing harus berisi minimal 32 karakter ketika dikonfigurasi, harus berupa nilai yang independen, dan tidak boleh pernah masuk ke kode frontend, penyimpanan browser, respons API, atau log normal. Production startup mewajibkan token list; token photo-relay bersifat kondisional dan boleh tetap absen ketika photo relay tidak diaktifkan. Runtime dan kontrak Compose mendukung varian inline atau file-backed (`*_FILE`), dengan tepat satu sumber yang dipilih per token. Kontrol repository ini sudah diimplementasikan, deployment terproteksi telah dipublikasikan, dan satu smoke test enforcement/sintetis nyata telah lulus untuk akun Google yang sebenarnya; persetujuan operator produksi, provisioning dan rotasi Script Property, serta verifikasi berulang setelah perubahan deployment tetap menjadi gate rilis yang masih terbuka.

## 3. Keandalan dan integritas data

- **NFR-19**: `.temp/sigap/` tidak boleh dimodifikasi, dipindahkan, atau dihapus oleh runtime, migrasi, test, maupun deployment.
- **NFR-20**: Nilai dan tanggal sumber yang hilang harus tetap null; tidak boleh ada default diam-diam yang mengubah fakta sumber.
- **NFR-21**: `nameKey` trafo, ID pelanggan, fingerprint tamu, token/ID job impor, alias key, dan `(transformerId, period)` harus dilindungi oleh unique index.
- **NFR-22**: Migrasi dan impor harus mendukung dry-run, memahami encoding, tervalidasi skema, idempoten, melaporkan progres, dan melaporkan mismatch.
- **NFR-23**: CSV/XLSX pelanggan harus direkonsiliasi untuk seluruh 68,742 baris; mismatch harus memblokir migrasi.
- **NFR-24**: Preview/commit impor harus terikat pada owner, token, expiry, status, dan hash sumber. Job yang kedaluwarsa, ditamper, milik owner lain, atau replayed tidak boleh menulis.
- **NFR-25**: Ekspor tidak boleh memotong (truncate) secara diam-diam; hasil di atas maksimum harus menghasilkan error eksplisit dan tanpa file parsial.
- **NFR-26**: Sinkronisasi Google harus fail-closed dan tidak boleh menyisipkan catatan fallback/statis.
- **NFR-27**: Session dan job impor harus memiliki expiry/revocation sisi server dan pembersihan TTL. Penghapusan TTL bersifat asinkron dan tidak boleh menggantikan pemeriksaan otorisasi.
- **NFR-28**: Backup dan restore harus di-rehearse di environment terisolasi. Migrasi produksi harus memiliki snapshot MongoDB dan prosedur rollback yang disetujui; byte gambar privat memerlukan bukti upload-volume terpisah pada NFR-49.
- **NFR-29**: Health/readiness harus tersedia tanpa mengungkap secret. Repository ini tidak mengklaim pipeline metrics/trace produksi yang lengkap.

## 4. Privasi dan auditabilitas

- **NFR-30**: Akses, ekspor, audit, dan retensi PII pelanggan harus mengikuti kebijakan yang disetujui sebelum produksi.
- **NFR-31**: Log normal tidak boleh berisi raw session/CSRF token, password, URI MongoDB, endpoint Google, token list/relay Google atau isi token file-backed, body upstream, atau PII yang tidak diperlukan.
- **NFR-32**: `X-Request-ID` harus menghubungkan respons dan penanganan internal tanpa mengungkap detail exception internal.
- **NFR-33**: Actor impor, hash sumber, ringkasan diff, hasil commit, dan persetujuan alias harus dapat diaudit.
- **NFR-34**: Waktu kunjungan sumber, tanggal/waktu sumber, dan waktu pemrosesan/sinkronisasi server harus tetap dapat dibedakan.

## 5. Usability dan fidelitas visual

- **NFR-35**: Frontend harus mempertahankan identitas dan state alur kerja yang disediakan: Plus Jakarta Sans, palet/aset PLN, sidebar/header, tabel/filter, modal, dan notifikasi.
- **NFR-36**: Preservation harus dibuktikan melalui visual regression dan bukti end-to-end untuk state yang didukung, bukan klaim pixel-identity tanpa syarat yang tidak didukung.
- **NFR-37**: UI harus responsif mulai dari baseline laptop/tablet yang disetujui.
- **NFR-38**: State error harus membedakan kegagalan validasi, autentikasi/session, otorisasi/CSRF, rate limit, dependency, dan upstream tanpa mengungkap error internal.
- **NFR-39**: Kontrol interaktif harus dapat dioperasikan dengan keyboard, memiliki nama yang accessible, dan mempertahankan state focus yang terlihat.
- **NFR-40**: Tidak ada state UI yang menampilkan data fallback/placeholder sebagai data kanonik.
- **NFR-41**: Frontend harus menggunakan endpoint anomali untuk tampilan anomali, mengonsumsi GeoJSON backend tanpa membalik koordinat, dan mempertahankan nilai nullable.

## 6. Maintainability dan observability

- **NFR-42**: API, skema, migrasi, ADR, persyaratan, dan tipe frontend harus berubah bersama-sama ketika kontrak representasi atau validasi berubah.
- **NFR-43**: Error harus memiliki kode machine-readable yang stabil dan detail tingkat field yang aman.
- **NFR-44**: Versi dependency/runtime/container harus di-pin dan didukung. Matriks dukungan produksi tetap menjadi keputusan rilis yang belum terselesaikan.
- **NFR-45**: CI harus menjalankan gate lint, typecheck, unit, integration, contract, build, end-to-end/visual, security, license, dan ground-truth yang relevan serta menyimpan buktinya.
- **NFR-46**: Identitas trafo harus ditegakkan secara konsisten oleh migrasi, pencocokan impor, hook model, dan gate startup produksi.
- **NFR-47**: Key trafo kanonik yang duplikat harus menggagalkan proses tanpa menggabungkan atau menghapus catatan; pencocokan migrasi/impor kanonik harus menggunakan aturan `nameKey` yang sama.
- **NFR-48**: Binary gambar tamu, trafo, dan avatar harus berada di volume unggahan persisten, bukan di MongoDB. Browser tidak boleh menerima tautan Drive publik atau file id upstream; gambar tamu hanya boleh disajikan dari salinan lokal melalui endpoint administrator terautentikasi. Desain repository ini menghindari permintaan sharing Drive publik, tetapi state sharing akun target yang sebenarnya tetap unverified sampai dilakukan inspeksi operator.
- **NFR-49**: Kesuksesan backup MongoDB tidak boleh disajikan sebagai kesuksesan backup volume gambar. Sebelum gambar tamu/trafo/avatar produksi dirilis, volume `uploads_data` harus memiliki backup konsisten yang disetujui, rehearsal restore terisolasi, salinan off-host terenkripsi, dan keputusan retensi live-file/backup yang eksplisit.

## 7. Batas bukti saat ini

Catatan bukti SIGAP-expansion 16 Desember 2026 pada [strategi pengujian](../testing/strategy.md#115-validasi-ekspansi-sigap-16-desember-2026) menggantikan jumlah test sebelumnya untuk permukaan repository yang sudah diperluas. Hasil 27 November 2026 tetap menjadi bukti historis: hasil itu mencakup test unit/integration/script/frontend, typecheck, build, API-contract, security/license, action-pin, actionlint, shell-syntax, Gitleaks, Trivy filesystem dan container-image, Mermaid-parse, Markdown-link, dan pemeriksaan ground-truth, plus Chromium desktop/mobile pada database terisolasi serta pemeriksaan runtime Docker/Compose lokal yang disposable.

Hasil repository tersebut tidak membuktikan migrasi produksi, rehearsal backup/restore MongoDB yang disetujui produksi, rencana backup/restore/retensi volume gambar `uploads_data` yang disetujui, persetujuan operator dan provisioning Script Property untuk Google Apps Script, publikasi deployment terproteksi, enforcement sintetis Google/Drive yang sebenarnya, publikasi gambar produksi, atau deployment.