# ADR-0008: Deployment Terkontainerisasi di VPS Docker-Host

> Terjemahan bahasa Indonesia dari [ADR-0008: Containerized Deployment on a Docker-Host VPS](../../decisions/ADR-0008-docker-compose-vps-deployment.md).

## Status

Diterima — artefak repository mengimplementasikan topologi yang dimaksudkan, direkonsiliasi pada 16 Desember 2026, termasuk volume unggahan privat terpisah. Build image lokal sekali pakai dan pemeriksaan kesehatan runtime Compose lolos pada checkpoint historis 27 November 2026; pohon kerja ekspansi tidak dijalankan ulang dengan Docker atau Trivy, dan tidak ada deployment produksi yang diklaim.

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27; rekonsiliasi ekspansi 2026-12-16.

## Konteks

SIGAP memerlukan deployment yang dapat direproduksi untuk lingkungan operasi internal PLN dengan:

- frontend browser dan API Node.js;
- MongoDB dengan data persisten dan tanpa port database publik;
- terminasi TLS dan ingress publik terkontrol;
- secret hanya saat runtime;
- health check, backup, migrasi, rollback, dan bukti audit.

Audit Phase 0 menemukan CLI Docker/Compose tetapi daemon yang tidak aktif dan tidak ada artefak container yang terlacak pada titik itu. Pohon kerja saat ini kini berisi Dockerfile, konfigurasi Compose, konfigurasi Nginx, file CI/release-control, penyimpanan image privat persisten, dan tooling backup/restore. Build image backend/frontend lokal sekali pakai dan pemeriksaan kesehatan runtime Compose lolos pada checkpoint historis 27 November 2026 setelah jalur inisialisasi MongoDB dikoreksi, dan Trivy (digest `0.58.1` yang dipatok) melaporkan 0 temuan HIGH dan 0 CRITICAL untuk filesystem dan untuk kedua image aplikasi yang di-build ulang pada checkpoint itu. Pohon kerja ekspansi 16 Desember tidak dijalankan ulang dengan Docker atau Trivy; hasil historis itu bukan bukti pohon kerja saat ini. Infrastruktur produksi, pemindaian/publikasi image produksi, dan deployment produksi tetap belum terselesaikan.

## Keputusan

### 1. Topologi VPS Docker-host

```mermaid
flowchart TB
    Internet["Internet"] --> Proxy["Reverse proxy\nTerminasi TLS"]
    Proxy --> Web["Container frontend\nimage statis immutable"]
    Proxy --> API["Container backend\nproses Node.js non-root"]

    subgraph Internal["Jaringan Docker internal"]
        API --> Mongo[("MongoDB\ntanpa port publik yang dipublikasikan")]
        API --> Uploads[("Volume unggahan image privat persisten")]
        API --> Data[("Volume data MongoDB")]
    end

    Data --> Backup["Target backup MongoDB terenkripsi yang disetujui"]
    Uploads --> UploadBackup["Backup volume image terenkripsi yang disetujui"]
```

1. Gunakan Docker Compose di VPS Linux yang disetujui untuk layanan frontend, backend, dan MongoDB, atau topologi MongoDB yang dikelola Compose yang setara.
2. Ekspos hanya reverse proxy ke jaringan publik. MongoDB tidak boleh memiliki port publik yang dipublikasikan.
3. Jaga frontend dan API di jaringan internal dan route `/api/v1` ke backend.
4. Persist data MongoDB dan data gambar privat avatar/trafo/tamu di volume bernama yang terpisah satu sama lain (`mongo_data` dan `uploads_data`). Setiap cakupan memerlukan backup yang disetujui sendiri, latihan restore terisolasi, salinan off-host, dan keputusan retensi; keberhasilan backup MongoDB bukan bukti backup volume image.
5. Jalankan backend sebagai user non-root dan gunakan filesystem terbatas di mana praktis.
6. Sediakan health check liveness, readiness, dan dependensi.
7. Patok versi base/runtime/container ke matriks yang didukung dan publikasikan image berdasarkan digest immutable. Matriks tepatnya tetap menjadi keputusan rilis yang belum terselesaikan.
8. Suplai secret hanya saat runtime dari secret store yang disetujui/lingkungan deployment terproteksi.
9. Jangan memanggang `.temp/sigap/`, data pelanggan, atau kredensial pengembangan ke dalam image.

### 2. CI/CD dan batas rilis

```mermaid
flowchart LR
    A["Pull request"] --> B["Lint/type/unit/integration/contract/build"]
    B --> C["Gate keamanan/lisensi/ground-truth"]
    C --> D["Build image"]
    D --> E["Scan/SBOM/provenance"]
    E --> F{"Event rilis terproteksi\ndan persetujuan?"}
    F -->|Tidak| G["Tidak ada deployment produksi"]
    F -->|Ya| H["Verifikasi backup"]
    H --> I["Deployment image terpatok"]
    I --> J["Migrasi dry-run"]
    J --> K["Migrasi yang disetujui"]
    K --> L["Health, rekonsiliasi, smoke test"]
    L --> M["Traffic/monitoring"]
```

1. CI menjalankan lint, typecheck, uji unit/integration/contract, build frontend, dan uji end-to-end/visual yang relevan.
2. CI membangun image, memindai dependensi/image/secret, dan menghasilkan SBOM/provenance.
3. Publikasi/deployment produksi dilindungi oleh batas persetujuan eksplisit.
4. Urutan deployment adalah: verifikasi artefak sebelumnya → buat/verifikasi backup → deploy aplikasi → health check → migrasi dry run → migrasi yang disetujui → rekonsiliasi/smoke → traffic/monitoring.
5. Alur kerja deployment tidak menjalankan migrasi produksi yang belum ditinjau.

### 3. Gate rilis dan rollback

1. Pemeriksaan CI dan pemindaian keamanan yang diperlukan lolos tanpa temuan critical/high yang tidak disetujui.
2. Konfigurasi produksi dan semua dependensi eksternal disetujui.
3. Backup MongoDB ada dan latihan restore terisolasi berhasil sebelum data produksi disentuh. Jika image produksi diaktifkan, snapshot `uploads_data` yang konsisten dan terpisah, latihan restore volume image terisolasi, salinan off-host terenkripsi, dan keputusan retensi live-file/backup yang disetujui juga harus ada.
4. Dry run migrasi cocok dengan jumlah/diff yang ditinjau dan identitas trafo kanonik/terindeks unik.
5. Pemeriksaan health/readiness, smoke API, login, dan dashboard read-only lolos.
6. Manifest rilis ditandatangani dengan kunci operator dan diverifikasi dengan kunci publik operator sebelum rollout; manifest yang tidak ditandatangani atau dirusak ditolak.
7. Referensi rollback yang dicatat menyebut set lengkap empat image yang disetujui (backend, frontend, MongoDB, Caddy) dari revisi sebelumnya; set yang tidak lengkap ditolak, dan set image host efektif dibandingkan dengan manifest bertanda tangan sebelum rollout.
8. Jika kompatibilitas aplikasi/skema rusak, pulihkan snapshot database pra-rilis yang terverifikasi.
9. Setelah rollback, verifikasi ulang jumlah/kunci, login, kesehatan API, perilaku dashboard read-only, dan status import-job.
10. Rollback tidak pernah memodifikasi `.temp/sigap/`.

## Konsekuensi

### Positif

- Lingkungan frontend, API, dan database dapat direproduksi dan terpatok versinya.
- Isolasi jaringan mengurangi eksposur database.
- Injeksi secret runtime menghindari kredensial di source/image.
- Backup, image sebelumnya yang immutable, dan rollback yang telah dilatih memberikan jalur pemulihan terkontrol.
- Manifest rilis bertanda tangan, referensi rollback empat image yang dicatat, dan perbandingan set image host membuat rollout dapat diaudit dan menolak set image yang tidak disetujui.

### Negatif dan operasional

- Tim harus mengoperasikan Docker, Compose, reverse proxy, perpanjangan TLS, MongoDB, backup, monitoring, dan perencanaan kapasitas.
- Image container dan dependensi memerlukan pemindaian/build ulang berkelanjutan.
- Backup/restore MongoDB dan volume image privat serta upgrade Compose memerlukan pemeliharaan yang disiplin.
- Pemeriksaan runtime lokal yang lolos tidak membuktikan pemindaian/publikasi image produksi, topologi, rollback, atau deployment.
- Kontainerisasi saja tidak memberikan ketersediaan tinggi atau operasi database terkelola.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Jalankan Node/MongoDB langsung di host | Meningkatkan drift dan melemahkan isolasi dependensi/jaringan. |
| Publikasikan MongoDB secara publik | Meningkatkan permukaan serangan database langsung. |
| Panggang secret ke file Compose/environment yang di-commit | Menciptakan kebocoran kredensial persisten dan masalah rotasi. |
| Deploy pada setiap pull request | Memungkinkan perubahan kode/data yang belum ditinjau mencapai produksi. |
| Jalankan migrasi produksi sebelum tinjauan | Dapat menulis data yang salah/tidak rekonsiliasi. |
| Asumsikan rollback berarti menjalankan ulang container lama | Mungkin tidak kompatibel dengan snapshot skema/data yang lebih baru. |
| Gunakan down-migration database destruktif secara default | Meningkatkan risiko kehilangan data setelah rilis gagal. |

## Dokumen terkait

- [Arsitektur deployment](../architecture/deployment.md)
- [Gate deployment/rollback rencana implementasi](../implementation-plan.md#6-gate-deployment-dan-rollback)
- [Strategi migrasi database](../database/migration.md)
- [Audit Phase 0](../audit/phase-0-audit.md)