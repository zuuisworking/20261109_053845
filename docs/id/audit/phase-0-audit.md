# Laporan Audit Phase 0 — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Phase 0 Audit Report — SIGAP ULP Labuhan](../../audit/phase-0-audit.md).

**Tanggal audit:** 26 November 2026  
**Repositori:** `20261109_053845`  
**Commit baseline:** `870dd8ed7eec79075ae2b617ee6fa7e2cdbca2ef`  
**Status audit:** **LULUS DENGAN PENGECUALIAN EKSPLISIT**

**Catatan rekonsiliasi (27 November 2026):** Dokumen ini tetap merupakan audit historis pra-implementasi. Temuan-temuannya menggambarkan baseline pada commit `870dd8e`; working tree saat ini kemudian telah mengimplementasikan banyak koreksi yang diperlukan. Di mana audit ini menggunakan "measurement snapshot" sebagai singkatan, model sumber yang tepat adalah **53 nama trafo HTML berisi 106 objek periode**. Rekonsiliasi menghasilkan **46 nama / 92 catatan periode memenuhi syarat** dan **7 nama / 14 catatan periode unresolved**. Daemon Docker tidak tersedia pada baseline audit; build image lokal disposable dan health check runtime Compose berikutnya lolos setelah jalur inisialisasinya dikoreksi. Lihat [skema yang diimplementasikan](../database/schema.md), [panduan migrasi](../database/migration.md), dan [strategi pengujian](../testing/strategy.md) untuk perilaku saat ini.

## 1. Tujuan dan batas audit

Phase 0 menetapkan baseline implementasi sebelum kode produksi diubah. Audit ini menginventarisasi file yang disediakan, memverifikasi profil data, mencatat perilaku aplikasi statis, mengidentifikasi state implementasi saat ini, dan menyelesaikan konflik sumber kebenaran menggunakan urutan prioritas berikut:

1. File yang disediakan di `.temp/sigap/`
2. Perilaku dan terminologi HTML statis yang disediakan
3. Implementasi repositori yang sudah ada
4. Interpretasi terdokumentasi saja di mana sumber-sumber sebelumnya tidak mendefinisikan sebuah nilai

Audit ini bersifat read-only terhadap `.temp/sigap/`. Tidak ada file sumber di direktori itu yang dimodifikasi, dipindahkan, diganti nama, atau dihapus. Backup pra-audit dibuat di luar repositori pada direktori sementara yang disetujui.

## 2. Baseline repositori

| Item | State terverifikasi |
|---|---|
| Branch | `main` |
| Commit | `870dd8ed7eec79075ae2b617ee6fa7e2cdbca2ef` |
| State remote | `main` tersinkronisasi dengan `origin` pada awal audit |
| Working tree yang sudah ada | Dirty: 5 file ter-track yang dimodifikasi ditambah `backend/`, `frontend/src/`, dan `docs/` yang untracked |
| Perubahan repositori yang dibuat audit | Hanya dokumentasi Phase 0; data yang disediakan dan implementasi yang sudah ada tidak di-reset atau dibuang |
| Aturan rilis | Tidak ada commit atau push ke `main` tanpa persetujuan eksplisit pengguna |

Working tree yang dirty diperlakukan sebagai potensi milik pengguna. Pekerjaan implementasi harus menggunakan edit yang tertarget dan mempertahankan perubahan yang tidak terkait.

## 3. Inventaris file yang disediakan dan provenance

Direktori `.temp/sigap/` berisi tepat enam file dan tidak ada subdirektori.

| File | Peran | SHA-256 |
|---|---|---|
| `Manajemen Trafo (SupaBase).csv` | Master trafo kanonik | `17E46E48BC04AFC3F1825EADF5FE6240FEF2C9480087ABCC5EA9A169276125CC` |
| `Data Pelanggan (SupaBase).csv` | Ekspor pelanggan kanonik, kompatibel CP1252 | `AB2D7D3D69983AA61B9A218F1610DD1B65DCDC161C491CC0A3D8F9F504D88BD4` |
| `Data Pelanggan.xlsx` | Workbook pelanggan ekuivalen dengan nilai daya numerik | `F94F7E4FB8EF95B581BC5A782343D71ACA134FF17D68E5EF7A2B0259DA071E11` |
| `SIGAP ULP LABUHAN.html` | Referensi UI, terminologi, workflow, dan objek periode pengukuran statis | `F56FE763252AE594B089E31E8EBEE1CDD87004B1902385AE312D20C65B8880AB` |
| `Logo_PLN.png` | Logo korporat | `67AC91E8C8AB60E2337B3BAE43E5A9CDE83826E9103DB401F1556277681F700D` |
| `Tema_Utama.jfif` | Background login | `ACEE23AE3810132D5EFB4F43FD624E813D7DF4605410FB6F2819B7F0DDD4D7C1` |

### 3.1 Lineage data

```mermaid
flowchart LR
    A["CSV trafo\n1.238 master kanonik"] --> D["Impor kanonik tervalidasi"]
    B["CSV pelanggan\n68.742 pelanggan kanonik"] --> E["Parser yang memahami CP1252, RFC 4180"]
    C["XLSX pelanggan\n68.742 catatan ekuivalen"] --> F["Validasi lintas-sumber"]
    E --> F
    F --> D
    G["HTML statis\n53 nama trafo / 106 objek periode"] --> H["Rekonsiliasi nama dan periode eksplisit"]
    H --> D
    D --> I["MongoDB"]
    I --> J["REST API"]
    J --> K["Klien React / Leaflet"]
```

## 4. Profil data kanonik

### 4.1 Master trafo

| Propertinya | Hasil terverifikasi |
|---|---|
| Encoding / delimiter | UTF-8 dengan BOM; titik koma; CRLF |
| Header | `nama_trafo;penyulang;kapasitas;titik_koordinat` |
| Baris data | 1.238, semuanya tepat dengan empat kolom |
| Keunikan nama | 1.238 nilai unik yang tepat dan case-folded |
| Feeder | 46 nilai tidak kosong; 14 nilai kosong |
| Kapasitas | 676 nilai kosong; 10 bentuk tekstual tidak kosong, termasuk satu catatan `500/300/865 kVA` |
| Koordinat | 1.238 nilai `POINT (longitude latitude)` yang valid dan berbeda |
| Batas koordinat | Bujur `98.631590–98.731016`; lintang `3.639622–3.735425` |

CSV adalah sumber otoritatif untuk nama, feeder, kapasitas, dan koordinat trafo. Nilai feeder/kapasitas yang hilang tetap hilang; importer tidak boleh mengarang nilai.

### 4.2 Master pelanggan

| Propertinya | Hasil terverifikasi |
|---|---|
| Encoding / delimiter | Kompatibel CP1252, bukan UTF-8 valid; titik koma; CRLF |
| Header | `id_pelanggan;nama;tarif;daya;alamat` |
| Baris data | 68.742, semuanya tepat dengan lima kolom yang terurai |
| ID pelanggan | Tepat 12 digit ASCII; semuanya unik; disimpan sebagai string |
| Nama | 45.194 nilai berbeda; nama bukan kunci unik |
| Tarif | 11 kode |
| Alamat | 54.842 nilai berbeda; 43 alamat yang dikutip berisi titik koma internal |
| Daya | 15 nilai VA berbeda; 23.554 nilai menggunakan notasi ribuan Indonesia seperti `1.300` |
| Ekuivalensi XLSX | ID, urutan, nama, alamat, dan tarif yang sama; `DAYA` numerik sama setelah menormalkan notasi ribuan |

CSV dan XLSX adalah representasi alternatif dari satu populasi, bukan populasi pelanggan yang terpisah. CSV adalah jalur impor kanonik; XLSX memasok cross-check. Daya pelanggan harus mempertahankan teks sumber asli dan nilai VA integer yang terskala dengan benar.

### 4.3 Dataset HTML statis

| Dataset | Catatan aktual | Interpretasi |
|---|---:|---|
| `trafoData` | 53 | Kumpulan nama trafo yang lebih lama/berbeda, meskipun terdapat komentar menyesatkan “DATA FULL 1,238 TRAFO” |
| `pelangganData` | 2 | Hanya contoh UI; bukan data master pelanggan |
| `tamuData` | 1 | Referensi skema/contoh tamu |
| `bebanDatabase` | 53 nama / 106 objek periode | Satu objek periode WBP dan satu LWBP kelistrikan per nama trafo |

Semua nilai `updatedAt` dan `updatedTime` pengukuran adalah `null`; tanggal tidak boleh dikarang.

### 4.4 Rekonsiliasi trafo

- 46 nama trafo muncul di CSV kanonik maupun sumber HTML; masing-masing menyumbang objek periode WBP dan LWBP.
- 7 nama HTML-saja muncul: `ML Pancing 1 6`, `ML Pancing V 1`, `ML Pancing V 2`, `ML Pancing V 3`, `ML Pancing V 4`, `ML.592`, dan `PDAM TIRTANADI`.
- Untuk semua 46 nama bersama, koordinat HTML sama dengan koordinat CSV setelah membalik representasi lintang-pertama HTML ke urutan WKT bujur-pertama.
- 29 dari 46 catatan bersama memiliki nilai kapasitas yang berbeda. CSV kanonik menang.
- `ML.691` memiliki feeder `PY.2` di HTML dan feeder kosong di CSV. Nilai kosong kanonik menang.

### 4.5 Rekonsiliasi pengukuran

HTML memasok satu objek periode WBP dan satu LWBP untuk masing-masing dari 53 nama trafo-nya: total 106 objek periode. Model basis data kanonik hanya menyimpan dokumen periode saat ini per trafo dan periode, sesuai dengan perilaku statis.

46 nama yang direkonsiliasi menghasilkan 92 catatan periode memenuhi syarat. Ketujuh nama trafo HTML-saja tidak memiliki alias eksplisit ke trafo kanonik sehingga menghasilkan 14 catatan periode unresolved. Migrasi melaporkan catatan-catatan itu tetapi tidak melampirkan, mengarang, atau membuang mereka secara diam-diam. Pemetaan alias eksplisit yang disediakan operator diperlukan sebelum mereka dapat diimpor.

## 5. Inventaris fitur dan workflow statis

Perilaku berikut dipertahankan kecuali cacat keamanan atau integritas data memerlukan perubahan eksplisit dan terdokumentasi.

| Area | Perilaku yang dipertahankan |
|---|---|
| Identitas | Logo PLN, Plus Jakarta Sans, palet biru/biru-tua/kuning/merah, sidebar dan header responsif |
| Autentikasi | Login ID Admin dan password, UI registrasi, kontrol profil/password, notasi Indonesia |
| Dashboard | Jumlah trafo, jumlah unbalance, jumlah overload, jumlah pelanggan/tamu, peta Leaflet, navigasi kondisional |
| Trafo | Tabel, pencarian/filter, tampilan all/unbalanced/overload, basis WBP/LWBP, detail, tambah/ubah, modal entri beban |
| Pelanggan | Tab pelanggan dan tamu, pencarian, tabel, detail/tambah/ubah, tampilan status, titik masuk impor/ekspor |
| Analisis kelistrikan | Arus rata-rata per fasa, persentase unbalance, arus nominal dari kVA trafo, persentase loading, rekomendasi |
| Impor | Alur CSV/XLSX trafo dan pelanggan, pratinjau, validasi, dan upsert terkontrol |
| Ekspor | Ekspor CSV trafo dan pelanggan dengan BOM UTF-8 dan quoting yang aman untuk spreadsheet |
| Sinkronisasi tamu | Ingesti Google Apps Script ke dalam buku tamu |

### 5.1 Paritas perhitungan

Aplikasi statis dengan sengaja menggunakan dua aturan yang terkait:

- **Label unbalance visual:** critical di atas 20%; warning di atas 10%.
- **Tingkat keparahan rekomendasi:** critical pada unbalance di atas 15% atau arus netral di atas 40 A; warning pada unbalance di atas 10%.
- **Overload:** loading di atas 80% memiliki prioritas.

Implementasi dan test harus mempertahankan ambang batas ini dan bukan meringkasnya menjadi satu aturan.

## 6. Penilaian implementasi saat ini

Implementasi yang sudah ada menyediakan batas modul dan aset visual yang berguna, tetapi belum siap produksi.

### 6.1 Temuan kritis dan tinggi

| Keparahan | Temuan | Koreksi yang diperlukan |
|---|---|---|
| Kritis | `NormalizePreservedData.py` mengurai daya Indonesia berperek titik sebagai float, membagi 23.554 nilai dengan 1.000 | Urai ID dan daya sebagai string; terapkan aturan ribuan yang eksplisit dan sadar-lokale; pertahankan nilai mentah dan numerik |
| Kritis | Frontend tidak dapat build di bawah toolchain TypeScript 7 yang terpasang, dan aplikasi tidak reproducible dari branch yang tersinkronisasi karena sebagian besar implementasi untracked dan `backend/src/database` tidak sengaja di-ignore | Gunakan konfigurasi yang kompatibel dengan TypeScript 7, jangkarkan aturan ignore runtime-data ke root repositori, dan sertakan aplikasi lengkap serta lockfile dalam set rilis yang ditinjau |
| Kritis | Secret fallback JWT/session/cookie yang dapat diprediksi dan password default admin yang di-seed | Hapus fallback secret di produksi; wajibkan input penyediaan sekali pakai yang eksplisit; jangan pernah menyertakan password default yang dapat digunakan |
| Tinggi | `migrateCustomers.js` membaca CP1252 sebagai UTF-8 dan memecah baris fisik alih-alih mengurai CSV | Gunakan `csv-parse`, fallback encoding eksplisit, dan semantik quoting RFC 4180 |
| Tinggi | Konten popup Leaflet di-interpolasi dengan `innerHTML`, menciptakan sink XSS tersimpan | Bangun konten popup dengan node DOM dan `textContent`; jangan pernah meng-interpolasi nilai basis data sebagai HTML |
| Tinggi | Sinkronisasi tamu menerima URL yang dikendalikan klien dan melakukan fetch keluar yang tidak terbatas, menciptakan risiko SSRF | Gunakan hanya endpoint yang dikonfigurasi server, tegakkan allowlist tujuan eksak, timeout, kebijakan redirect, dan batas ukuran respons |
| Tinggi | Script arsip dapat mengemas `.env`, file basis data lokal, data pelanggan ternormalisasi, dan arsip sebelumnya | Gunakan allowlist sumber eksplisit atau pengecualian yang komprehensif dan jalankan preflight file sensitif |
| Tinggi | Callback CORS menerima setiap origin | Izinkan hanya origin yang dikonfigurasi; tolak origin yang tidak tepercaya |
| Tinggi | Autentikasi adalah cookie JWT stateless dan bukan session sisi server yang dapat dicabut | Simpan identifier session opaque di MongoDB; rotasi dan cabut saat logout/perubahan password |
| Tinggi | Permintaan yang mengubah state tidak memiliki penegakan CSRF/origin | Wajibkan token CSRF yang terikat session dan `Origin` yang tervalidasi untuk method unsafe |
| Tinggi | Sinkronisasi tamu meng-insert catatan fallback statis | Terima dan persistenkan hanya catatan eksternal yang valid; tolak payload yang rusak tanpa meng-insert placeholder |
| Tinggi | Pratinjau impor di-cache di memori dan pencocokan pelanggan hanya memeriksa 500 ID pertama | Persistenkan atau tandatangani state pratinjau berumur pendek; bandingkan setiap baris dan laporkan ketidakcocokan |
| Tinggi | Default impor mengarang nilai tarif/daya | Pertahankan nilai sumber yang hilang dan wajibkan pemetaan eksplisit hanya ketika pengguna menyediakannya |
| Tinggi | Ekspor pelanggan terpotong pada 20.000 baris | Stream populasi lengkap dan tegakkan maksimum aman yang terdokumentasi |
| Sedang | Tujuh nama trafo HTML baseline / 14 objek periode tidak dapat dilampirkan | Laporkan sebagai unresolved dan wajibkan keputusan alias eksplisit |
| Sedang | `geoParser.js` tidak mengurai dengan aman koordinat HTML lintang-pertama dengan koma desimal | Dukung format WKT eksplisit, lintang-pertama HTML, dan koma desimal tanpa ambiguitas |
| Sedang | Konfigurasi TypeScript 7 frontend menggunakan `baseUrl` yang telah dihapus dan opsi path non-relatif | Gunakan konfigurasi yang kompatibel dengan TypeScript 7 dan impor relatif atau resolusi yang didukung |
| Sedang | `xlsx@0.18.5` memiliki advisory keparahan tinggi yang dikenal tanpa perbaikan dari npm | Ganti dengan parser workbook yang dipelihara dan teraudit, atau isolasi alternatif yang lebih aman dan didukung |
| Sedang | CLI Docker ada, tetapi daemon Docker tidak tersedia | Validasi image di CI/ketika daemon tersedia; laporkan keterbatasan lokal secara jujur |
| Sedang | Login statis menerima kredensial tidak kosong apa pun dan mensimulasikan registrasi/perubahan password | Ganti simulasi dengan autentikasi nyata yang dikendalikan backend dan penyediaan admin |

### 6.2 Temuan baseline positif

- Sintaks JavaScript backend valid di seluruh 38 file sumber yang diperiksa.
- Identitas visual frontend dan workflow utama sudah sebagian besar diimplementasikan.
- `frontend/assets/logo_pln.png` identik byte-per-byte dengan logo yang disediakan.
- `frontend/assets/bg_landing_page.png` dengan setia mempertahankan pixel background login yang disediakan.
- Logika migrasi WKT trafo benar memperlakukan koordinat kanonik sebagai bujur-pertama.
- Audit dependensi frontend bersih; temuan tinggi audit root terisolasi ke `xlsx`.
- MongoDB Server 9.0.4 tersedia secara lokal untuk integration test terisolasi.
- CLI Docker dan Docker Compose tersedia; hanya daemon-nya yang tidak aktif.

## 7. Bukti test dan build baseline

| Pemeriksaan | Hasil baseline |
|---|---|
| Sintaks JavaScript backend | Lolos untuk semua file backend yang diperiksa |
| Perintah test root | Gagal: tidak ada file test yang tersedia |
| Type check / build frontend | Gagal: TypeScript 7 menghapus `baseUrl` dan menolak alias path non-relatif yang dikonfigurasi; diagnostik level sumber tetap ada setelah melewati konfigurasi itu |
| Kompatibilitas runtime Node | Kumpulan perintah lengkap memerlukan Node 22.13+ dalam 22.x, Node 24.x, atau Node 26+; proyek tidak menyatakan baseline ini |
| `npm audit` root | Satu kerentanan langsung keparahan tinggi dari `xlsx@0.18.5`; tidak ada perbaikan npm yang tersedia |
| `npm audit` frontend | Bersih |
| Build image Docker | Tidak dapat diverifikasi secara lokal karena daemon Docker tidak aktif |
| Baseline visual statis | Diambil di luar repositori untuk login, dashboard, trafo, pelanggan, dan login mobile |

Ini adalah temuan baseline, bukan hasil penerimaan akhir.

## 8. Lingkungan eksternal dan dependensi yang unresolved

Berikut ini tidak dapat diselesaikan dari repositori yang disediakan dan harus tetap menjadi blocker eksplisit untuk rilis produksi:

- Domain produksi, DNS, akses VPS, firewall, dan konfigurasi TLS
- Kredensial MongoDB produksi, topologi, jadwal backup, dan target restore
- URL Google Apps Script yang nyata, identitas deployment, kontrak payload yang diharapkan, dan strategi autentikasi
- Pemetaan alias eksplisit untuk tujuh nama pengukuran HTML-saja
- Persetujuan operasional untuk retensi data dan penanganan privasi PII pelanggan
- Daemon Docker lokal yang dapat diakses untuk build kontainer lokal

Aplikasi akan mengimplementasikan kontrak nyata dan gagal secara fail-closed ketika dependensi ini tidak ada. Aplikasi tidak akan menyertakan mock produksi atau data placeholder.

## 9. Keputusan gate Phase 0

### Baseline yang diterima

- Populasi trafo kanonik: 1.238 catatan dari CSV trafo yang disediakan.
- Populasi pelanggan kanonik: 68.742 catatan dari CSV pelanggan yang disediakan, divalidasi silang dengan XLSX.
- UI, terminologi, workflow, dan aturan kelistrikan statis: dipertahankan, dengan koreksi eksplisit untuk keamanan dan integritas data.
- Populasi pengukuran: 53 nama trafo HTML berisi 106 objek periode; 46 nama rekonsiliasi menjadi 92 catatan periode memenuhi syarat, sementara 7 nama menyisakan 14 catatan periode unresolved menunggu keputusan alias.
- Koordinat: sumber kanonik menggunakan WKT bujur-pertama; HTML menggunakan lintang-pertama; lintang/bujur yang terurai harus disimpan secara eksplisit dan input mentah dipertahankan untuk audit.

### Gate implementasi yang wajib

Phase 1 dan seterusnya hanya boleh berlanjut dengan invarian ini:

1. Tidak ada modifikasi terhadap `.temp/sigap/`.
2. Tidak ada pengarangan kolom trafo, tanggal pengukuran, alias, tarif, nilai daya, atau data API eksternal yang hilang.
3. Tidak ada catatan fallback produksi, CORS permisif, secret yang dapat digunakan kembali, state klien yang tidak ditandatangani, atau ekspor yang tidak lengkap.
4. Semua migrasi memahami encoding, tervalidasi skema, idempoten, mampu dry-run, dan menghasilkan laporan ketidakcocokan.
5. Semua perubahan yang menghadap pengguna dicakup oleh bukti unit, integration, end-to-end, atau visual otomatis yang sesuai dengan perilakunya.

**Hasil gate:** Phase 0 selesai. Implementasi boleh berlanjut di bawah pengecualian dan invarian yang tercatat di atas.