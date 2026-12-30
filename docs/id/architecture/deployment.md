# Arsitektur Deployment dan CI Target — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Target Deployment and CI Architecture — SIGAP ULP Labuhan](../../architecture/deployment.md).

**Catatan rekonsiliasi (16 Desember 2026):** Working tree saat ini berisi Dockerfile, artefak deployment Compose/Caddy, workflow CI/kontrol rilis, penyimpanan gambar privat persisten, dan perkakas backup/restore. Build image backend/frontend lokal sekali pakai dan health check runtime Compose telah lolos pada checkpoint historis 27 November 2026; pohon ekspansi 16 Desember tidak dijalankan ulang dengan Docker atau Trivy, dan tidak ada deployment produksi yang diklaim. Rumusan target/status Phase 0 di bawah dipertahankan sebagai baseline historis, sehingga baris bertanda "Akan diimplementasi" menggambarkan baseline tersebut, bukan inventaris artefak saat ini. Status dan gate saat ini bersifat normatif dalam [ADR-0008](../decisions/ADR-0008-docker-compose-vps-deployment.md) dan [rencana implementasi](../implementation-plan.md).

**Status:** Target deployment yang diperlukan. Baseline Phase 0 melaporkan CLI Docker dan Docker Compose tetapi daemon Docker tidak aktif, dan tidak ada Dockerfile, file Compose, maupun workflow GitHub Actions yang ditemukan di repository pada saat itu. Dokumen ini karena itu menentukan pekerjaan yang akan diimplementasi, bukan otomasi yang sudah ada.

**Keputusan:** [ADR-0008](../decisions/ADR-0008-docker-compose-vps-deployment.md)

**Gate rilis:** [rencana implementasi](../implementation-plan.md#6-gate-deployment-dan-rollback).

## 1. Asumsi deployment dan input yang belum terselesaikan

| Item | Target | Status |
|---|---|---|
| Host runtime | Linux VPS dengan Docker Engine dan plugin Compose | UD-03 |
| Entry publik | DNS plus reverse proxy dengan TLS terkelola | UD-03 |
| Runtime aplikasi | Image Node.js yang di-pin memenuhi lantai engine repository | Versi produksi pasti adalah UD-06 |
| Basis data | Layanan/kontainer MongoDB terisolasi tanpa port publik | Topologi/versi adalah UD-04 dan UD-06 |
| Frontend | Image statis immutable disajikan oleh Nginx atau setara | Akan diimplementasi |
| Backend | Image API Node.js immutable dengan user runtime non-root | Akan diimplementasi |
| CI | Pipeline terkontrol yang membangun, men-test, men-scan, dan memublikasikan artefak immutable | Akan diimplementasi |
| Secret | Injeksi runtime dari secret store yang disetujui | Manager/proses secret tetap UD-03/UD-04 |

Rilis produksi diblokir sampai dependensi eksternal yang berlaku disetujui dan disediakan.

## 2. Topologi VPS target

```mermaid
flowchart TB
    Internet["Internet"] -->|"TCP 443"| Proxy["Reverse proxy\nTerminasi TLS, HSTS, limit ukuran"]
    Internet -->|"TCP 80"| Redirect["Redirect HTTP ke HTTPS"]

    subgraph Host["Host Docker / VPS"]
        Proxy -->|"Statis /"| Web["Kontainer frontend\nImage/berkas read-only"]
        Proxy -->|"/api/v1"| API["Kontainer backend\nProses Node.js non-root"]

        subgraph PrivateNetwork["Jaringan sigap_internal"]
            API -->|"Protokol MongoDB"| Mongo[("Kontainer MongoDB\nTanpa port yang dipublikasikan")]
            API --> Uploads[("uploads_data\nObjek gambar privat")]
        end

        subgraph PersistentVolumes["Volume host persisten"]
            Data[("mongo_data")]
            UploadsData[("uploads_data\nGambar avatar, trafo, tamu")]
        end

        Mongo --> Data
        Uploads --> UploadsData
    end

    Monitor["Kolektor metrics/log"] -.-> API
    Backup["Target backup MongoDB terenkripsi"] -.-> Data
    UploadBackup["Backup volume gambar terenkripsi yang disetujui"] -.-> UploadsData
```

### 2.1 Aturan jaringan

- Hanya reverse proxy yang mengekspos port aplikasi secara publik.
- MongoDB tidak memiliki port host yang dipublikasikan dan hanya terjangkau pada jaringan internal.
- Backend mengekspos port health hanya pada jaringan internal kecuali proxy memerlukannya.
- Kontainer frontend menyajikan aset statis dan hanya mem-proxy path `/api/v1` yang disetujui saat topologi kontainer terpisah digunakan.
- Akses keluar dibatasi pada endpoint integrasi paket, peta, dan Google yang diperlukan.

### 2.2 Aturan persistensi

| Volume | Isi | Siklus hidup |
|---|---|---|
| `mongo_data` | Data MongoDB kanonik | Persisten; termasuk dalam kebijakan backup/restore |
| Staging impor | Artefak sumber/diff impor bertahap berumur pendek | Penyapuan kedaluwarsa; fallback metadata TTL; bukan arsip sumber |
| `uploads_data` | Hanya objek avatar, foto trafo, dan foto tamu yang disetujui | Persisten; privat; memerlukan backup volume unggah, rehearsal restore, dan kebijakan retensi berkas hidup yang disetujui terpisah |
| Scratch ekspor | Berkas ekspor hasil generate berumur pendek di direktori temp kontainer | Dihapus saat transfer berakhir; penggunaan puncak dibatasi oleh `EXPORT_MAX_BYTES` × `EXPORT_MAX_CONCURRENT` |
| TLS/sertifikat | Sertifikat proxy terkelola | Diperpanjang oleh proses sertifikasi yang disetujui; tidak pernah berada di dalam image |

`.temp/sigap/` tidak di-mount ke kontainer aplikasi sebagai penyimpanan yang dapat ditulis.

## 3. Tanggung jawab kontainer target

```mermaid
flowchart LR
    subgraph Frontend["Image frontend"]
        Build["Build produksi Vite"]
        Serve["Server statis Nginx"]
        Health["Health check HTTP"]
        Build --> Serve
        Serve --> Health
    end

    subgraph Backend["Image backend"]
        Runtime["Proses produksi Node.js\nUser non-root"]
        API["API Express"]
        Worker["Pembersihan background yang disetujui\nKedaluwarsa session/impor"]
        Runtime --> API
        Runtime --> Worker
    end

    subgraph Database["Image/layanan MongoDB"]
        Engine["Engine MongoDB"]
        Health["Health check MongoDB"]
        Engine --> Health
    end

    Frontend --> Backend
    Backend --> Database
```

Persyaratan image:

- Pin digest base-image dan versi runtime yang didukung.
- Instal dependensi produksi secara reproducibel; jangan menyalin perkakas development ke dalam image runtime.
- Berjalan sebagai user non-root dengan root filesystem read-only di mana praktis.
- Jangan memanggang secret, kredensial sumber, data pelanggan, atau `.temp/sigap/` ke dalam image.
- Sertakan metadata provenance/SBOM dan hasil scan.
- Definisikan health check yang menguji proses tanpa mengekspos konfigurasi sensitif.

## 4. Pipeline CI target

```mermaid
flowchart TD
    Event["Pull request atau event protected-branch"] --> Checkout["Checkout revisi pasti"]
    Checkout --> Toolchain["Instal toolchain Node.js yang disetujui"]
    Toolchain --> Install["Instal dependensi reproducibel"]
    Install --> Static["Lint dan pemeriksaan tipe TypeScript"]
    Static --> Unit["Unit test"]
    Unit --> Integration["Integration test dengan MongoDB terisolasi"]
    Integration --> Contract["Test kontrak API dan skema"]
    Contract --> FrontendBuild["Build produksi frontend"]
    FrontendBuild --> E2E["Test end-to-end/visual sesuai ketersediaan"]
    E2E --> DepScan["Scan kerentanan dependensi"]
    DepScan --> Images["Build image frontend/backend immutable"]
    Images --> ImageScan["Scan kerentanan dan secret image"]
    ImageScan --> SBOM["Generate SBOM dan provenance"]
    SBOM --> Publish{"Event main/release yang dilindungi?"}
    Publish -->|Tidak| Retain["Simpan bukti test saja"]
    Publish -->|Ya| Registry["Dorong artefak bertanda tangan/di-pin ke registry yang disetujui"]
    Registry --> DeployGate["Gate deployment manual/tersetujui"]
    DeployGate --> Deploy["Workflow deployment VPS"]
```

### 4.1 Aturan kualitas CI

1. Sebuah pull request tidak dapat memublikasikan image produksi kecuali workflow yang dilindungi secara eksplisit mengizinkannya.
2. Test tidak boleh bergantung pada endpoint Google produksi atau data pelanggan produksi.
3. Integration test menggunakan instance/basis data MongoDB terisolasi dan fixture deterministik yang diturunkan dari profil yang diaudit.
4. Build frontend harus menggunakan konfigurasi yang kompatibel dengan TypeScript 7.
5. Scan dependensi, secret, kontainer, dan lisensi merupakan bukti wajib.
6. Temuan critical/high memblokir rilis kecuali pemilik keamanan mencatat pengecualian yang disetujui dan terbatas waktu.
7. Artefak yang di-deploy diidentifikasi oleh digest immutable, bukan hanya tag yang dapat berubah.

## 5. Workflow CD/rilis target

```mermaid
flowchart TD
    A["Kandidat rilis yang disetujui"] --> B["Catat digest image dan checksum konfigurasi"]
    B --> C["Buat backup basis data pra-rilis"]
    C --> D["Verifikasi integritas backup dan kesiapan restore"]
    D --> E["SSH ke VPS yang disetujui menggunakan deploy key terbatas"]
    E --> F["Ambil image yang di-pin dan konfigurasi compose"]
    F --> G["Jalankan dry-run migrasi di lingkungan rilis"]
    G --> H{"Dry-run cocok dengan diff yang disetujui?"}
    H -->|Tidak| X["Berhenti sebelum tulis produksi"]
    H -->|Ya| I["Deploy kontainer aplikasi"]
    I --> J{"Health/readiness lolos?"}
    J -->|Tidak| RB["Rollback aplikasi atau snapshot data"]
    J -->|Ya| K["Terapkan migrasi yang disetujui dengan checkpoint"]
    K --> L{"Rekonsiliasi pasca-migrasi lolos?"}
    L -->|Tidak| RB
    L -->|Ya| M["Smoke test API/UI"]
    M --> N{"Smoke test lolos?"}
    N -->|Tidak| RB
    N -->|Ya| O["Alihkan/konfirmasi traffic dan pantau"]
```

Mekanisme deployment boleh berupa GitHub Actions, penyedia CI lain, atau workflow yang dikendalikan operator. Arsitektur mensyaratkan gate dan artefak immutable, bukan vendor tertentu sebelum UD-03/UD-06 diselesaikan.

## 6. Konfigurasi dan penanganan secret

| Kelas | Contoh | Aturan |
|---|---|---|
| Konfigurasi build/runtime publik | URL tile OpenStreetMap, label versi aplikasi | Boleh disematkan hanya jika benar-benar publik |
| Konfigurasi khusus backend | Origin API publik, umur sesi, rate limit, limit unggahan | Environment/konfigurasi runtime; divalidasi saat startup |
| Secret | URI/kata sandi MongoDB, endpoint/kredensial Google, materi kunci session/CSRF jika digunakan, deploy key | Secret store yang disetujui atau file runtime terproteksi; tidak pernah di Git/image/log |
| Data | Trafo, pelanggan, pengukuran, tamu | Kebijakan basis data/staging runtime; tidak pernah di artefak CI |

Validasi konfigurasi gagal secara fail-closed di produksi:

- Nilai wajib yang hilang menghentikan startup.
- Contoh development tidak diterima sebagai nilai produksi.
- Tidak ada default session secret, JWT secret, kata sandi administrator, kredensial Google, atau kredensial basis data.
- Nilai secret direpresi dari error startup dan respons health.
- Token daftar/relay Google Form menerima tepat satu sumber inline atau berbasis file
  per token. Path berbasis file produksi adalah nilai kanonik
  `/run/secrets/<file-name>`, direktori host di-mount read-only,
  dan nilai host yang ter-resolve harus cocok dengan secret GitHub dan Script Property
  Apps Script tanpa dicetak.

## 7. Health, readiness, dan monitoring

| Sinyal | Perilaku yang diharapkan |
|---|---|
| Liveness | Proses/event loop responsif; tanpa mutasi dependensi |
| Readiness | MongoDB terjangkau, konfigurasi wajib tervalidasi, runtime tidak dalam state migrasi yang tidak aman |
| Health reverse proxy | Pemeriksaan TLS, frontend statis, dan route API tetap tersedia |
| Log | JSON terstruktur dengan request/job ID; tanpa secret/token mentah/PII yang tidak perlu |
| Metrics | Rate/error/latensi permintaan, health basis data, hasil impor, hasil sinkronisasi upstream, penggunaan disk/volume |
| Alert | Kegagalan rilis, 5xx berulang, anomali autentikasi, impor gagal, kegagalan backup, tekanan disk, health MongoDB |

Platform monitoring dan retensinya adalah keputusan operasional dan tidak dinyatakan lengkap oleh dokumen ini.

## 8. Backup dan restore

```mermaid
flowchart LR
    Mongo[("mongo_data")] --> Snapshot["Backup MongoDB terenkripsi"]
    Snapshot --> Storage[("Target backup yang disetujui")]
    Storage --> Restore["Rehearsal restore terisolasi"]
    Restore --> Verify["Pemeriksaan integritas jumlah/kunci/data"]
    Verify --> Release["Bukti restore mengotorisasi rilis"]

    Uploads[("uploads_data")] --> ImageSnapshot["Snapshot volume gambar terenkripsi yang disetujui"]
    ImageSnapshot --> ImageStorage[("Target backup image off-host")]
    ImageStorage --> ImageRestore["Rehearsal restore volume gambar terisolasi"]
    ImageRestore --> ImageVerify["Rekonsiliasi jumlah berkas/byte"]
    ImageVerify --> ImageRelease["Bukti rilis image terpisah"]
```

- Backup berjalan sesuai jadwal yang disetujui dan sebelum migrasi.
- Penyimpanan backup terpisah dari host produksi dan terkontrol aksesnya.
- Sebuah backup tidak diterima sebagai valid sampai restore terisolasi berhasil dan pemeriksaan rekonsiliasi lolos.
- Cakupan backup MongoDB hanya mencakup koleksi kanonik. Berkas gambar yang diunggah adalah cakupan backup terpisah.
- `scripts/backup-mongodb.sh` hanya mencakup koleksi MongoDB. Skrip itu **tidak**
  mem-backup volume `uploads_data` yang berisi byte avatar, foto trafo,
  dan foto tamu. Rilis produksi tetap diblokir sampai backup volume unggah yang disetujui,
  rehearsal restore terisolasi, salinan off-host, dan keputusan retensi
  berkas hidup/backup mencakup volume tersebut.
- Staging impor dan sesi sementara tidak diasumsikan memerlukan backup jangka panjang.
- Retensi backup dan objective pemulihan tetap UD-04; keputusan privasi/retensi
  volume unggahan adalah blocker rilis tambahan.

## 9. Desain rollback

```mermaid
stateDiagram-v2
    [*] --> Candidate
    Candidate --> Deploying: "Image/konfigurasi disetujui"
    Deploying --> Migrating: "Health lolos"
    Migrating --> Verifying: "Migrasi selesai"
    Verifying --> Live: "Rekonsiliasi dan smoke lolos"
    Live --> RolledBack: "Pemicu rollback"
    Verifying --> RolledBack: "Kegagalan pasca-migrasi"
    Deploying --> RolledBack: "Kegagalan health"
    RolledBack --> PreviousImages: "Image immutable sebelumnya dipulihkan"
    RolledBack --> PreviousData: "Snapshot pra-rilis dipulihkan saat diperlukan"
    PreviousImages --> Recovered: "Health dan smoke read-only lolos"
    PreviousData --> Recovered
    Recovered --> [*]
```

### 9.1 Aturan rollback

1. Jaga digest image frontend/backend sebelumnya dan konfigurasi tetap tersedia selama jendela rollback.
2. Jika aplikasi lama tidak kompatibel dengan skema/data baru, pulihkan snapshot basis data pra-rilis yang terverifikasi.
3. Pulihkan byte gambar privat hanya melalui prosedur break-glass `uploads_data` yang disetujui terpisah saat volume gambar itu sendiri rusak atau tidak konsisten; rollback image aplikasi tidak pernah menimpa volume tersebut.
4. Jangan gunakan down-migrasi destruktif kecuali diimplementasi, di-test, dan disetujui secara terpisah.
5. Rilis forward yang terkoreksi dapat diterima jika lebih aman daripada memulihkan data dan skema tetap kompatibel ke belakang.
6. Setelah rollback, verifikasi jumlah/kunci basis data, login, health API, perilaku dashboard read-only, dan state job impor sebelum traffic normal dilanjutkan.
7. Rollback tidak pernah memodifikasi `.temp/sigap/`.

## 10. Checklist rilis wajib

### 10.1 Sebelum deployment

- [ ] Input UD-03/UD-04/UD-06 yang wajib untuk rilis telah disetujui.
- [ ] Tahap lint, pemeriksaan tipe, unit, integration, kontrak, build, dan scan CI lolos.
- [ ] Image frontend/backend di-pin oleh digest dan memiliki SBOM/provenance.
- [ ] MongoDB tidak terjangkau secara publik.
- [ ] Secret produksi diinjeksikan dan divalidasi tanpa fallback.
- [ ] Dry-run migrasi cocok dengan jumlah/diff yang ditinjau.
- [ ] Backup MongoDB dan rehearsal restore terisolasi berhasil.
- [ ] Saat image produksi diaktifkan, snapshot `uploads_data` terpisah, rehearsal restore volume gambar terisolasi, salinan off-host terenkripsi, dan keputusan retensi berkas hidup/backup yang disetujui telah ada.
- [ ] Artefak rilis sebelumnya dan prosedur rollback tersedia.

### 10.2 Setelah deployment

- [ ] Pemeriksaan liveness/readiness dan dependensi lolos.
- [ ] Rekonsiliasi jumlah dan kunci bisnis lolos.
- [ ] Smoke check login, logout, baca dashboard, baca trafo, baca pelanggan, dan preview impor lolos.
- [ ] Monitoring tidak menunjukkan tren error/latensi/sumber daya yang tak terduga.
- [ ] Catatan rilis berisi digest, hasil migrasi, ID backup, pemeriksaan, pemberi persetujuan, dan setiap pengecualian.

## 11. Keterbatasan saat ini dan klaim yang secara eksplisit tidak dibuat

- Build image kontainer yang berhasil belum ditunjukkan dalam baseline Phase 0 karena daemon Docker lokal tidak tersedia.
- Tidak ada konfigurasi Docker/Compose repository atau workflow CI yang ada dalam baseline Phase 0; dokumen ini tidak mengklaim sebaliknya.
- Domain produksi, DNS, VPS, firewall, TLS, topologi MongoDB, target backup/restore MongoDB, dan rencana backup/restore/retensi volume unggah privat yang terpisah belum terselesaikan.
- Pipeline, deployment, atau rehearsal rollback yang hijau diperlukan sebelum gate yang bersangkutan dapat lolos.