# Runbook cadangan dan pemulihan — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Backup and restore runbook — SIGAP ULP Labuhan](../../operations/backup-restore.md).

Runbook ini menjelaskan perilaku cadangan dan pemulihan yang
diimplementasikan oleh `scripts/backup-mongodb.sh` dan `scripts/restore-mongodb.sh`, dan ia
mencantumkan kewajiban-kewajiban eksternal yang secara eksplisit **tidak**
dipenuhi oleh script-script tersebut.

## 1. Cadangan

### 1.1 Apa yang dijamin oleh script

| Properti | Implementasi |
|---|---|
| Identitas terbatas | Dump berjalan sebagai `MONGO_BACKUP_USERNAME`, user cadangan yang terbatas pada database. User root bootstrap dan password root bootstrap ditolak. |
| Satu cadangan pada satu waktu | Lock portabel berbasis `mkdir` (`.backup.lock` di direktori output) mencegah eksekusi bersamaan. |
| Nama archive unik | Nama archive membawa timestamp UTC **dan** token per-eksekusi (process id ditambah sufiks acak), sehingga dua cadangan yang mulai pada detik yang sama tidak dapat menghasilkan nama file yang sama. Lock menyerialisasi eksekusi; ia tidak membuat nama mereka unik. |
| Tanpa overwrite | Jika file dengan nama archive yang dihasilkan sudah ada, eksekusi gagal alih-alih mengganti archive, checksum, atau manifest yang sudah ada. |
| File sementara unik | Dump ditulis ke file `.partial` dari `mktemp`; nama final dipublikasikan dengan rename atomik hanya setelah validasi. |
| Validasi gzip | `gzip --test` harus berhasil sebelum archive dipublikasikan. |
| Penolakan archive kosong | Dump yang kosong menggagalkan eksekusi. |
| Checksum | Sidecar `<archive>.sha256` gaya `SHA256SUMS` dengan digest SHA-256. |
| Sensus koleksi | Manifest mencatat jumlah dokumen setiap koleksi yang **benar-benar ada di archive**. Query jumlah dan dump digerakkan oleh array `EXCLUDED_COLLECTIONS` yang sama, sehingga koleksi yang dikecualikan dilewati oleh keduanya. |
| Manifest | `<archive>.manifest.json` mencatat id cadangan, timestamp, database, nama archive, checksum, flag validasi gzip, jumlah koleksi, dan koleksi yang dikecualikan. |
| Atomicity kegagalan | Eksekusi yang gagal menghapus archive parsial; ia tidak pernah meninggalkan file yang terlihat seperti cadangan lengkap. |
| Permission file | `umask 077`; archive, checksum, dan manifest di-`chmod 600`. |

### 1.2 Koleksi yang dikecualikan

Dump mengecualikan koleksi-koleksi operasional, karena semuanya adalah state
session dan import-job yang sifatnya sementara:

```
sessions
import_jobs
import_job_records
import_job_issues
import_job_sources
```

Manifest mencantumkannya secara eksplisit agar rekonsiliasi pemulihan tidak
bingung karena ketiadaannya.

**Query jumlah menggunakan daftar ini secara persis.** Array
`EXCLUDED_COLLECTIONS` di `scripts/backup-mongodb.sh` adalah satu-satunya
sumber kebenaran:

- argumen `--excludeCollection` dari `mongodump` dihasilkan dari sana,
- ekspresi sensus `mongosh` melewati nama yang sama melalui
  `EXCLUDED_COLLECTIONS_JSON`,
- representasi dry-run mencetak perintah dump yang dihasilkan dan perintah
  jumlah yang dihasilkan, sehingga keduanya dapat dibandingkan sebelum
  eksekusi nyata.

Jika query jumlah seharusnya menghitung koleksi yang dikecualikan sementara
dump mengecualikannya, manifest akan mendeskripsikan koleksi yang tidak ada
di archive, dan rekonsiliasi pemulihan akan gagal karena alasan yang salah.

### 1.3 Cara penggunaan

```bash
# Dry run: shows the archive path, the dump command, and the excluded
# collections without touching the database.
MONGO_DATABASE=sigap_ulp_labuhan \
MONGO_BACKUP_USERNAME=sigap_backup \
MONGO_BACKUP_PASSWORD="$MONGO_BACKUP_PASSWORD" \
MONGO_ROOT_USERNAME=sigap_root \
MONGO_ROOT_PASSWORD="$MONGO_ROOT_PASSWORD" \
  scripts/backup-mongodb.sh --dry-run

# Real backup.
MONGO_DATABASE=sigap_ulp_labuhan \
MONGO_BACKUP_USERNAME=sigap_backup \
MONGO_BACKUP_PASSWORD="$MONGO_BACKUP_PASSWORD" \
MONGO_ROOT_USERNAME=sigap_root \
MONGO_ROOT_PASSWORD="$MONGO_ROOT_PASSWORD" \
  scripts/backup-mongodb.sh --output-dir /var/backups/sigap
```

Script harus dijalankan di host deployment, tempat proyek Compose
tersedia, karena ia menggunakan `docker compose exec mongo`.

### 1.4 Output

```
/var/backups/sigap/
├── mongodb-sigap_ulp_labuhan-20261127T040000Z.archive.gz
├── mongodb-sigap_ulp_labuhan-20261127T040000Z.archive.gz.sha256
└── mongodb-sigap_ulp_labuhan-20261127T040000Z.archive.gz.manifest.json
```

### 1.5 Jadwal dan retensi

Jadwal dan masa retensi adalah **keputusan operator** dan
tidak dikonfigurasi oleh repositori ini. Susunan yang tipikal adalah
logical dump harian dengan retensi lokal 14 hari dan retensi off-host 90
hari, tetapi kebijakan sebenarnya harus disepakati dan ditegakkan di luar
repositori — misalnya dengan entri `cron` atau systemd timer di host.

### 1.6 Byte image yang diunggah berada di luar cadangan MongoDB ini

`scripts/backup-mongodb.sh` hanya mencadangkan koleksi MongoDB. Ia tidak
mencakup volume produksi `uploads_data`, yang berisi byte avatar,
byte foto trafo, dan byte foto tamu. Oleh karena itu manifest MongoDB
hanya membuktikan cakupan database; ia tidak boleh pernah disajikan sebagai
bukti bahwa image privat dapat dipulihkan.

Volume unggahan sensitif secara privasi dan menjadi blocker rilis produksi
hingga pemilik operations/data-governance menyetujui dan menetapkan semua
berikut:

1. snapshot upload-volume yang konsisten yang mencakup jendela rilis yang
   sama dengan cadangan MongoDB;
2. rehearsal pemulihan terisolasi yang memverifikasi jumlah file dan
   byte yang dipulihkan tanpa membocorkan nama image di log;
3. salinan snapshot tersebut yang terenkripsi, access-controlled, dan
   off-host; dan
4. masa retensi eksplisit untuk file terunggah yang live maupun salinan
   cadangannya, termasuk tanggung jawab penghapusan/audit.

Repositori ini sengaja tidak menyimpulkan masa retensi legal atau menghapus
foto tamu, trafo, atau avatar yang live. Selama empat kewajiban di atas
belum dibuktikan, rilis yang mengaktifkan penyimpanan image produksi tetap
**NO-GO**, bahkan ketika rehearsal cadangan dan pemulihan MongoDB lolos.

## 2. Pemulihan

### 2.1 Target default adalah terisolasi

Script pemulihan secara default menggunakan `MONGO_RESTORE_DATABASE`
(`sigap_ulp_labuhan_restore` secara default), tidak pernah ke database
produksi.

```mermaid
flowchart TD
    Archive["Archive cadangan + .sha256 + .manifest.json"] --> Meta{"Metadata integritas ada?"}
    Meta -->|"tidak"| Refuse1["Tolak"]
    Meta -->|"ya"| Hash{"Checksum cocok?"}
    Hash -->|"tidak"| Refuse2["Tolak"]
    Hash -->|"ya"| Gzip{"Stream gzip valid?"}
    Gzip -->|"tidak"| Refuse3["Tolak"]
    Gzip -->|"ya"| Db{"Database manifest == database sumber?"}
    Db -->|"tidak"| Refuse4["Tolak"]
    Db -->|"ya"| Target{"Target diizinkan?"}
    Target -->|"di luar set yang disetujui"| Refuse5["Tolak"]
    Target -->|"produksi"| BreakGlass{"--allow-production-restore<br/>DAN ALLOW_PRODUCTION_RESTORE=true<br/>DAN konfirmasi yang diketik?"}
    BreakGlass -->|"tidak"| Refuse6["Tolak"]
    BreakGlass -->|"ya"| Restore["Pulihkan"]
    Target -->|"terisolasi"| Restore
    Restore --> Counts{"Jumlah setiap koleksi cocok<br/>dengan manifest DAN tidak ada<br/>koleksi ekstra?"}
    Counts -->|"tidak"| Cleanup["Hapus pemulihan terisolasi yang gagal<br/>dan fail closed"]
    Counts -->|"ya"| Done["Pemulihan selesai"]
```

### 2.2 Guard secara rinci

| Guard | Perilaku |
|---|---|
| Metadata integritas tidak ada | Pemulihan ditolak ketika `<archive>.sha256` atau `<archive>.manifest.json` tidak ada. |
| Checksum tidak cocok | Ditolak. |
| Stream gzip tidak valid | Ditolak. |
| Database manifest tidak cocok | Ditolak — manifest harus mendeskripsikan database sumber yang dikonfigurasi. |
| Hash manifest tidak cocok | Ditolak. |
| Database pemulihan sama dengan database sumber | Ditolak — `MONGO_RESTORE_DATABASE` harus berbeda dari `MONGO_DATABASE`. |
| Target di luar set yang disetujui | Ditolak — target yang disetujui adalah database pemulihan terisolasi dan, dengan flag break-glass, database produksi. |
| Rehearsal terhadap database produksi | Ditolak, bahkan ketika flag break-glass ada. |
| Pemulihan produksi tanpa flag break-glass | Ditolak. |
| Pemulihan produksi dengan flag-nya | Membutuhkan konfirmasi yang diketik `RESTORE-PRODUCTION` di stdin. |
| Pemulihan terisolasi dengan `--drop` | Membutuhkan konfirmasi yang diketik `RESTORE`. |
| Rekonsiliasi jumlah tidak cocok | Pemulihan ditolak dan target terisolasi di-drop. |
| **Koleksi ekstra di target** | Ditolak. Pemulihan yang tidak me-drop target tidak boleh meninggalkan koleksi basi: setiap koleksi yang ada di database yang dipulihkan harus juga tercatat dalam manifest cadangan. Koleksi yang tidak tercatat dalam manifest dilaporkan sebagai `exists in the restored database but is not recorded in the backup manifest` dan pemulihan fail closed. |
| Koleksi tidak ada di target | Ditolak — koleksi yang tercatat dalam manifest harus ada di database yang dipulihkan. |
| Jumlah tidak cocok | Ditolak — jumlah dokumen harus sama dengan jumlah yang tercatat dalam manifest. |

### 2.3 Rehearsal pemulihan terisolasi

Mode rehearsal adalah cara rutin untuk membuktikan bahwa sebuah cadangan
dapat dipulihkan:

```bash
MONGO_DATABASE=sigap_ulp_labuhan \
MONGO_RESTORE_DATABASE=sigap_ulp_labuhan_restore \
MONGO_RESTORE_USERNAME=sigap_restore \
MONGO_RESTORE_PASSWORD="$MONGO_RESTORE_PASSWORD" \
  scripts/restore-mongodb.sh \
    /var/backups/sigap/mongodb-sigap_ulp_labuhan-<timestamp>.archive.gz \
    --rehearsal
```

`--rehearsal` menyiratkan `--drop`, memaksa target untuk kosong, memulihkan
ke database pemulihan terisolasi, merekonsiliasi jumlah koleksi, lalu
**menghapus database rehearsal** ketika rekonsiliasi berhasil. Gunakan
`--keep-rehearsal` untuk menyimpan database yang dipulihkan agar dapat
diperiksa; script kemudian mencetak peringatan bahwa database harus dihapus
secara manual.

Rehearsal dapat direncanakan tanpa menyentuh database:

```bash
... scripts/restore-mongodb.sh <archive> --rehearsal --dry-run
```

Dry run mencetak target, database sumber, database
autentikasi, flag drop, dan jumlah koleksi yang diharapkan.

### 2.4 Pemulihan produksi adalah operasi break-glass

Pemulihan produksi **tidak pernah** menjadi default dan tidak boleh pernah
dilakukan tanpa catatan insiden. Ia membutuhkan semua berikut:

1. flag `--allow-production-restore`;
2. environment variable `ALLOW_PRODUCTION_RESTORE=true`;
3. konfirmasi yang diketik `RESTORE-PRODUCTION`;
4. archive cadangan terverifikasi dengan checksum dan manifest yang cocok;
5. catatan insiden yang disetujui yang menyebut operator, alasan, dan
   cadangan yang sedang dipulihkan.

```bash
ALLOW_PRODUCTION_RESTORE=true \
MONGO_DATABASE=sigap_ulp_labuhan \
MONGO_RESTORE_USERNAME=sigap_restore \
MONGO_RESTORE_PASSWORD="$MONGO_RESTORE_PASSWORD" \
  scripts/restore-mongodb.sh <archive> \
    --target sigap_ulp_labuhan --drop --allow-production-restore
```

Script meminta konfirmasi secara interaktif. Ia harus dijalankan dari
terminal interaktif; panggilan non-interaktif ditolak pada
langkah konfirmasi.

**Jika pemulihan produksi gagal, database produksi mungkin sudah
dimodifikasi.** Rutinitas pembersihan tidak me-drop database produksi, tetapi
pemulihan `--drop` menghapus atau mengganti koleksi yang sudah ada sebelum ia
menulis archive, sehingga kegagalan dapat meninggalkan database produksi
dalam status pemulihan sebagian. Script menyatakan itu secara eksplisit:

> Pemulihan produksi gagal. Rutinitas pembersihan tidak menghapus database
> produksi, tetapi database produksi mungkin sudah dimodifikasi: pemulihan
> --drop menghapus atau mengganti koleksi yang sudah ada sebelum ia menulis
> archive, sehingga kegagalan dapat meninggalkan database produksi dalam
> status pemulihan sebagian. Perlakukan database produksi sebagai sudah
> dimodifikasi dan ikuti runbook break-glass.

Hanya pemulihan **terisolasi** yang dibersihkan secara otomatis, dengan
menghapus database pemulihan terisolasi.

### 2.5 Rehearsal smoke identitas lokal (27 November 2026)

Proyek Compose sekali pakai (`sigap-validation`) memvalidasi batas-batas
role MongoDB setelah script inisialisasi custom-role dikoreksi:

1. identitas aplikasi menyisipkan dokumen smoke;
2. identitas cadangan terbatas menghasilkan archive gzip untuk koleksi itu;
3. identitas pemulihan terbatas memulihkan archive dengan `--drop` ke
   database `sigap_validation_restore` yang terpisah dan merekonsiliasi
   nilai dokumen;
4. percobaan tulis oleh identitas cadangan ditolak; dan
5. percobaan tulis oleh identitas pemulihan terhadap database aplikasi
   ditolak.

Ini adalah bukti lokal bahwa hak akses cadangan/pemulihan yang terbatas pada
database dapat digunakan dan fail closed sebagaimana dimaksud. Ini bukan
cadangan produksi, bukti durability off-host, rehearsal terjadwal, atau
persetujuan atas target pemulihan produksi.

## 3. Kewajiban eksternal yang TIDAK diimplementasikan

Semua ini dinyatakan di header kedua script dan sengaja tidak
diimplementasikan, karena semuanya membutuhkan infrastruktur dan kebijakan
yang tidak dimiliki repositori ini:

| Kewajiban | Status |
|---|---|
| Enkripsi at-rest untuk archive dan volume cadangan | **Belum diimplementasikan.** Archive hanya dilindungi oleh permission filesystem (`umask 077`, `chmod 600`). |
| Transport terenkripsi ke target cadangan | **Belum diimplementasikan.** Tidak ada salinan yang dilakukan oleh script. |
| Target cadangan off-host yang access-controlled | **Belum diimplementasikan.** Script hanya menulis ke direktori lokal. |
| Menandatangani archive dan manifest dengan kunci organisasional | **Belum diimplementasikan.** Hanya checksum SHA-256 yang dihasilkan; checksum mendeteksi korupsi, ia tidak membuktikan keaslian. |
| Bukti konsistensi point-in-time antara snapshot volume MongoDB dan logical dump | **Belum diimplementasikan.** Logical dump bukan snapshot point-in-time. |
| Penegakan jadwal dan retensi otomatis | **Belum diimplementasikan.** |
| Rehearsal pemulihan otomatis terjadwal | **Belum diimplementasikan.** |
| Cadangan dan pemulihan upload-volume (`uploads_data`) | **Tidak diimplementasikan oleh script MongoDB.** Snapshot terpisah yang disetujui, rehearsal terisolasi, salinan off-host, dan keputusan retensi live-file/cadangan diperlukan sebelum rilis image tamu/trafo/avatar produksi apa pun. |

Selama semua ini belum diatur, sebuah cadangan hanya ada di host produksi dan
hanya dilindungi oleh permission filesystem. Kehilangan host menghancurkan
setiap cadangan.

**State saat ini (direkonsiliasi 2026-12-16):** tidak ada target cadangan
off-host terenkripsi, tidak ada jadwal, tidak ada rehearsal pemulihan
otomatis/terjadwal, dan tidak ada rencana cadangan/pemulihan/retensi
`uploads_data` yang disetujui. Rehearsal smoke identitas sekali pakai lolos
secara lokal, tetapi script tetap hanya berjalan ketika operator
memanggilnya dan mereka hanya selalu menulis ke direktori output
lokal. Verifikasi kontrol remote dicatat di
[Checklist persiapan operator](operator-setup-checklist.md#0-state-terverifikasi-dari-repository-remote).


## 4. Dokumen terkait

- `deploy/mongo/README.md` — identitas MongoDB, role terbatas,
  fakta bahwa init script tidak berjalan ulang pada volume yang sudah ada,
  dan prosedur pencabutan root.
- [Runbook rollback](rollback-runbook.md) — me-rollback image
  aplikasi, dan kapan pemulihan database adalah respons yang benar.
- [Checklist persiapan operator](operator-setup-checklist.md) — kewajiban
  cadangan eksternal yang harus diatur oleh operator.