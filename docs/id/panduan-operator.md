# Panduan Operator — SIGAP ULP Labuhan

**Sistem Informasi Gardu & Analisis Pembebanan Trafo**
PT PLN (Persero) ULP Labuhan

Panduan praktis ini menjelaskan cara menggunakan seluruh fitur aplikasi SIGAP
untuk petugas/operator. Ditulis berdasarkan kondisi aplikasi terbaru.

---

## Daftar isi

1. [Pendahuluan](#1-pendahuluan)
2. [Masuk ke Sistem (Login)](#2-masuk-ke-sistem-login)
3. [Tampilan Umum Aplikasi](#3-tampilan-umum-aplikasi)
4. [Dashboard SIGAP](#4-dashboard-sigap)
5. [Manajemen Trafo](#5-manajemen-trafo)
6. [Data Pelanggan](#6-data-pelanggan)
7. [Daftar Tamu](#7-daftar-tamu)
8. [Ekspor Data (Unduh File)](#8-ekspor-data-unduh-file)
9. [Impor Data](#9-impor-data)
10. [Pengaturan Akun](#10-pengaturan-akun)
11. [Peran: Admin vs Superadmin](#11-peran-admin-vs-superadmin)
12. [Penanganan Masalah](#12-penanganan-masalah)
13. [Glosarium Istilah](#13-glosarium-istilah)

---

## 1. Pendahuluan

### 1.1 Apa itu SIGAP?

SIGAP adalah aplikasi berbasis web untuk **memetakan gardu trafo**,
**menganalisis pembebanan** (trafo pincang/asimetris dan overload), serta
**mengelola data pelanggan dan buku tamu** ULP Labuhan. Aplikasi menampilkan
peta geografis interaktif dan angka ringkasan operasional.

### 1.2 Halaman utama

Aplikasi memiliki **empat halaman** utama yang diakses lewat menu samping
(sidebar):

| Menu | Ikon | Fungsi |
|---|---|---|
| **Dashboard SIGAP** | 📊 | Ringkasan operasional: jumlah trafo, trafo bermasalah, peta sebaran, dan tautan ke data pelanggan/tamu |
| **Manajemen Trafo** | ⚡ | Kelola data trafo: lihat, tambah, ubah, hapus, foto, ukur beban, ekspor/impor |
| **Data Pelanggan** | 👥 | Kelola data pelanggan prabayar/pascabayar: tambah, ubah, hapus, ekspor/impor |
| **Daftar Tamu** | 📋 | Buku tamu dinas dari Google Form: sinkronisasi, lihat foto, ekspor (hanya baca) |

### 1.3 Kebutuhan

- **Peramban (browser):** Chrome, Edge, atau Firefox versi terbaru di komputer.
- **Koneksi internet:** untuk peta (OpenStreetMap), sinkronisasi Google Form,
  dan tautan Google Maps.
- **Akun:** ID Admin dan Kata Sandi yang diberikan administrator sistem.

---

## 2. Masuk ke Sistem (Login)

1. Buka alamat web aplikasi SIGAP. Akan tampil **halaman login**.
2. Masukkan **ID Admin** dan **Kata Sandi**.
3. Klik **Masuk ke Sistem**.
4. Jika berhasil, Anda diarahkan ke **Dashboard SIGAP**.

> **Gagal masuk?** Pastikan ID Admin dan Kata Sandi benar (tidak ada spasi
> tambahan). Jika lupa kata sandi, hubungi administrator sistem (superadmin)
> untuk mengatur ulang kata sandi, atau lihat [Pengaturan Akun](#10-pengaturan-akun) jika Anda
> masih bisa masuk.

---

## 3. Tampilan Umum Aplikasi

Setelah masuk, layar terdiri dari:

- **Sidebar (kiri):** menu navigasi antar empat halaman. Klik ikon
  **☰** di kiri atas untuk **menyembunyikan/menampilkan** sidebar agar area
  kerja lebih luas.
- **Header (atas):** menampilkan **judul halaman** aktif, tombol sidebar, dan
  **menu profil** (avatar/nama Anda di kanan atas).
- **Area kerja (tengah):** isi halaman yang sedang dibuka.

### Menu profil (kanan atas)

Klik avatar/nama Anda untuk membuka menu:

| Menu | Fungsi |
|---|---|
| **Ubah Profil** | Mengubah data profil (nama tampilan, foto avatar) |
| **Ganti Username** | Mengubah nama pengguna |
| **Ganti Sandi** | Mengubah kata sandi (setelah berhasil, diminta masuk kembali) |
| **Tambah Admin** | Mendaftarkan admin baru — **hanya muncul untuk superadmin** |
| **Keluar** | Keluar dari sesi (logout) |

---

## 4. Dashboard SIGAP

Dashboard memberikan **ringkasan operasional** trafo, pelanggan, dan tamu.

### 4.1 Pemilih periode (WBP / LWBP)

Di kanan atas terdapat tombol **WBP** dan **LWBP**. Ini adalah **dua periode
pengukuran** yang tersedia. Angka analisis dan status peta mengikuti periode
yang dipilih. Klik salah satu untuk beralih.

### 4.2 Kartu ringkasan

Terdapat enam kartu yang dapat **diklik** untuk menuju halaman terkait:

| Kartu | Arti | Klik menuju |
|---|---|---|
| **Total Gardu Trafo** | Jumlah trafo terdata di ULP Labuhan | Manajemen Trafo (Semua) |
| **Trafo Pincang / Asimetris** | Trafo dengan ketidakseimbangan arus Incoming **> 10%** | Manajemen Trafo (Pincang) |
| **Trafo Overload / Beban Lebih** | Trafo dengan pembebanan **> 80%** kapasitas | Manajemen Trafo (Overload) |
| **Tidak Dapat Dinilai** | Trafo yang datanya belum lengkap untuk dinilai | Manajemen Trafo |
| **Total Pelanggan** | Jumlah pelanggan terdaftar | Data Pelanggan |
| **Daftar Tamu** | Jumlah tamu dinas tercatat via Google Form | Daftar Tamu |

### 4.3 Peta sebaran trafo (GIS)

Bagian **"Sebaran Trafo & Jaringan GIS"** menampilkan peta interaktif
(OpenStreetMap) dengan **marker** setiap trafo.

- **Warna marker** menandakan status trafo pada periode terpilih — lihat
  **legenda** di bawah peta.
- **Klik marker** untuk membuka detail trafo.
- Tautan **"Buka Google My Maps"** membuka peta sumber di Google My Maps (tab
  baru).

### 4.4 Daftar trafo terkini

Di kanan bawah terdapat dua daftar:

- **Trafo Pincang Terkini** — daftar trafo pincang beserta persentase
  ketidakseimbangan.
- **Trafo Overload Terkini** — daftar trafo overload beserta persentase
  pembebanan.

Klik salah satu baris untuk membuka detail trafo, atau **"Lihat Semua"** untuk
menuju halaman Manajemen Trafo pada filter terkait.

---

## 5. Manajemen Trafo

Halaman untuk mengelola data trafo.

### 5.1 Judul, pencarian, dan tombol aksi

Di bagian atas:

- **Judul** menunjukkan jumlah data, contoh: *Manajemen Titik Trafo & Kapasitas
  ULP Labuhan (1.238 Data)*.
- **Kolom pencarian:** ketik untuk mencari berdasarkan **nama trafo** atau
  **kapasitas**. Hasil tersaring otomatis saat Anda mengetik.
- **Tombol aksi:**
  - **Unduh File** — membuka dialog ekspor (lihat [Ekspor Data](#8-ekspor-data-unduh-file)).
  - **Impor File** — membuka dialog impor data trafo (lihat [Impor Data](#9-impor-data)).
  - **Tambah** — menambah trafo baru.

### 5.2 Tab kategori trafo

Tiga tab dengan jumlah masing-masing:

| Tab | Isi |
|---|---|
| **Semua Data Trafo** | Seluruh trafo |
| **Data Trafo Pincang** | Trafo dengan ketidakseimbangan arus Incoming **> 10%** |
| **Data Trafo Overload** | Trafo dengan pembebanan **> 80%** kapasitas nominal |

### 5.3 Basis periode WBP / LWBP (khusus Pincang & Overload)

Pada tab **Pincang** dan **Overload** terdapat pemilih **"Basis Incoming:
WBP / LWBP"**. Analisis pincang/overload dihitung **murni dari arus Incoming
(R, S, T)** pada periode yang dipilih — arus Jurusan tidak diikutsertakan.
Pilih WBP atau LWBP sesuai periode yang ingin dianalisis.

### 5.4 Kolom tabel

**Tab Semua Data Trafo:**

| Kolom | Isi |
|---|---|
| No | Nomor urut |
| Label / Nama Trafo | Nama trafo + lencana **Ada Foto**/**Belum Ada Foto** + tanggal update |
| Kode Penyulang | Nama feeder/penyulang |
| Kapasitas | Kapasitas trafo |
| **Titik Koordinat (Long, Lat)** | Koordinat dalam format *bujur, lintang*. **Klik** untuk membuka lokasi di **Google Maps** (tab baru) |
| Aksi Teknis (Foto & Beban) | Tombol aksi per baris (lihat 5.6) |

**Tab Pincang / Overload:**

| Kolom | Isi |
|---|---|
| Incoming {WBP/LWBP} (R / S / T / N) | Arus tiap fasa |
| Ketidakseimbangan (Incoming) / % Pembebanan (Incoming) | Lencana status — lihat 5.5 |
| Update Terbaru | Tanggal pembaruan data |
| Aksi | Tombol Beban RST dan Foto |

### 5.5 Membaca lencana status

- **Pincang:**
  - *Pincang Waspada* (kuning) — ketidakseimbangan > 10% s.d. ≤ 20%.
  - *Pincang Kritis* (merah) — ketidakseimbangan > 20%.
- **Overload:**
  - *Overload* (merah muda) — pembebanan > 80% s.d. < 100%.
  - *Overload Kritis* (merah pekat) — pembebanan ≥ 100%.

### 5.6 Aksi per baris trafo

| Tombol | Fungsi |
|---|---|
| **Foto Trafo** | Membuka detail/foto trafo |
| **Beban RST** | Membuka form pengukuran/pembaruan beban arus R-S-T |
| **Edit** | Mengubah data trafo |
| **Hapus** | Menghapus trafo — **hanya untuk superadmin** |

### 5.7 Tambah trafo baru

Klik **Tambah**, isi formulir data trafo (nama, penyulang, kapasitas, koordinat,
foto, dll.), lalu simpan. Jika foto gagal diunggah tetapi data tersimpan, akan
muncul notifikasi *"Trafo Tersimpan, Foto Gagal"* — data tetap masuk, foto dapat
diunggah ulang kemudian melalui Edit.

### 5.8 Pagination (jumlah baris)

Di bawah tabel terdapat informasi *"Menampilkan X - Y dari Z data"* dan pemilih
**Baris: 50 / 100** serta navigasi halaman.

---

## 6. Data Pelanggan

Halaman untuk mengelola data pelanggan.

### 6.1 Judul, pencarian, dan tombol aksi

- **Judul** menunjukkan jumlah data.
- **Kolom pencarian:** cari berdasarkan **ID, nama, atau alamat** pelanggan.
- **Tombol aksi:** **Unduh File**, **Impor File**, **Tambah**.

### 6.2 Tab kategori pelanggan

| Tab | Isi |
|---|---|
| **Semua** | Seluruh pelanggan |
| **Prabayar** | Pelanggan prabayar (token) — biasanya tarif berakhiran **T** |
| **Pascabayar** | Pelanggan pascabayar (reguler) |

Jumlah di tiap tab menunjukkan banyaknya pelanggan pada kategori tersebut.

### 6.3 Kolom tabel

| Kolom | Isi |
|---|---|
| No | Nomor urut |
| ID Pelanggan | ID pelanggan (deret angka) |
| Nama Pemilik | Nama pelanggan |
| **Jenis** | Lencana **Prabayar**/**Pascabayar** |
| **Tarif / Daya** | Kelas tarif dan daya tergabung dalam satu kolom |
| Alamat | Alamat pelanggan (sudah dibersihkan dari blok RT/RW dan penanda nomor rumah menggantung) |
| Aksi | Edit dan Hapus |

> **Catatan:** Kolom *Feeder* tidak ditampilkan pada tabel ini, tetapi data
> tersebut tetap tersimpan dan tetap ikut saat ekspor.

### 6.4 Tambah / ubah pelanggan

- **Tambah:** klik **Tambah**, isi formulir — termasuk dropdown **Jenis
  Pelanggan** (Prabayar/Pascabayar) — lalu simpan.
- **Ubah:** klik ikon **Edit** pada baris pelanggan, ubah data, simpan.
- **Hapus:** klik ikon **Hapus**, konfirmasi *"Ya, Hapus"* — **hanya untuk
  superadmin**.

### 6.5 Impor dan ekspor

- **Impor File:** impor data pelanggan dari berkas (lihat [Impor Data](#9-impor-data)).
- **Unduh File:** ekspor data pelanggan (lihat [Ekspor Data](#8-ekspor-data-unduh-file)).

---

## 7. Daftar Tamu

Halaman **buku tamu dinas** yang datanya berasal dari **Google Form**. Halaman
ini bersifat **hanya-baca**: tidak ada tambah, ubah, atau hapus tamu. Tamu
dimasukkan melalui Google Form, lalu **disinkronkan** ke aplikasi.

### 7.1 Judul, pencarian, dan tombol aksi

- **Judul** menunjukkan jumlah tamu.
- **Kolom pencarian:** cari berdasarkan **nama tamu, nama petugas, no HP, atau
  keperluan**.
- **Tombol aksi:**
  - **Unduh File** — ekspor data tamu.
  - **Sinkronkan GForm** — menarik data terbaru dari Google Form (lihat 7.2).

### 7.2 Sinkronisasi Google Form

1. Klik **Sinkronkan GForm**.
2. Tunggu beberapa saat; aplikasi menghubungi Google Apps Script dan menarik
   seluruh respons Form.
3. Setelah selesai, muncul **notifikasi hasil** dan **Ringkasan Sinkronisasi
   Tamu** yang menampilkan:
   - **Data diambil** — jumlah respons yang ditarik.
   - **Tamu baru** — jumlah tamu yang baru masuk.
   - **Duplikat** — jumlah yang dilewati karena sudah ada.
   - Informasi foto (berapa yang tersimpan/gagal).
4. Waktu sinkronisasi terakhir tampil di kotak info hijau.

> **Penting:** Sinkronisasi bersifat **aman terhadap duplikat**. Menyinkronkan
> berulang kali tidak akan membuat tamu yang sama menjadi dobel. Tamu yang sebelumnya
> disinkronkan tanpa foto dapat **menerima fotonya di sinkronisasi berikutnya**
> tanpa membuat data tamu baru.

### 7.3 Kolom tabel

| Kolom | Isi |
|---|---|
| No | Nomor urut |
| Waktu Kunjungan | Waktu kunjungan dari Form |
| Nama Tamu | Nama tamu |
| Nama Petugas | Nama petugas pendamping |
| No. HP | Nomor telepon |
| ID Pelanggan | ID pelanggan (jika diisi) |
| Keperluan/Keluhan | keperluan atau keluhan |
| **Foto Dokumentasi** | Foto lampiran (lihat 7.4) |

### 7.4 Foto dokumentasi

Satu tamu dapat memiliki **beberapa foto**. Pada kolom Foto Dokumentasi:

- **Ada foto:** tampil **thumbnail** dengan **lencana jumlah** (jika lebih dari
  satu foto). **Klik thumbnail** untuk membuka **galeri** — gunakan tombol
  **sebelumnya/berikutnya** untuk melihat foto lain.
- **Belum Ada Foto:** tamu belum melampirkan foto.
- **Gagal Diambil:** foto tamu **gagal diambil** dari Google Form saat
  sinkronisasi. Lihat [Penanganan Masalah](#12-penanganan-masalah) bagian
  *Foto "Gagal Diambil"*.

### 7.5 Detail tamu

Klik baris/nama tamu untuk membuka **detail tamu** lengkap beserta galeri foto.

### 7.6 Ekspor tamu

Klik **Unduh File** untuk mengekspor data tamu (lihat [Ekspor Data](#8-ekspor-data-unduh-file)).
Catatan: ekspor tamu **tidak menyertakan file foto** — hanya data teks.

---

## 8. Ekspor Data (Unduh File)

Digunakan untuk mengunduh data dalam format berkas.

1. Klik **Unduh File** (tersedia di halaman Trafo, Pelanggan, dan Tamu).
2. Pada dialog **Export Data**:
   - **Data yang diekspor:** pilih **Trafo**, **Pelanggan**, atau **Tamu**.
   - **Khusus Trafo:** pilih **Filter trafo** (Semua/Pincang/Overload) dan
     **Periode pengukuran** (WBP/LWBP).
   - **Format file:** pilih **Excel (.xlsx)** atau **CSV (.csv)**.
3. Klik **Export**. Berkas akan terunduh.

> **Batas ekspor:** satu kali ekspor memuat hingga **150.000 baris**. Untuk
> data lebih besar dari itu, ekspor per kategori/filter.

---

## 9. Impor Data

Impor tersedia untuk **data trafo** dan **data pelanggan** (bukan tamu — tamu
hanya masuk melalui Google Form).

1. Klik **Impor File** (di halaman Trafo atau Pelanggan).
2. Pilih **target** (Trafo atau Pelanggan) — pastikan sesuai, agar file
   pelanggan tidak terkirim sebagai data trafo.
3. **Unggah berkas** `.xlsx` atau `.csv`.
4. Jika diperlukan, atur **encoding** (UTF-8 / CP1252 / otomatis), **sheet**
   (untuk Excel), dan **mapping** kolom.
5. Aplikasi menampilkan **pratinjau** per baris dengan status:
   - **Baru** (insert) — baris baru akan ditambahkan.
   - **Update** — baris yang sudah ada akan diperbarui.
   - **Sama** (unchanged) — tidak ada perubahan.
   - **Ditolak** (rejected) — baris tidak valid dan **tidak** akan disimpan.
6. Tinjau pratinjau (bisa dipaginasi), lalu klik **impor/komit** untuk
   menyimpan. Notifikasi menampilkan jumlah baris yang berhasil diimpor.

> **Tips:** periksa jumlah baris **Ditolak** sebelum mengomit. Perbaiki sumber
> data untuk baris yang ditolak, lalu impor ulang.

---

## 10. Pengaturan Akun

Melalui **menu profil** (kanan atas):

- **Ubah Profil:** mengubah nama tampilan dan mengunggah **foto avatar**.
- **Ganti Username:** mengubah nama pengguna.
- **Ganti Sandi:** mengubah kata sandi. Setelah berhasil, Anda **diminta masuk
  kembali** dengan sandi baru.
- **Tambah Admin** *(khusus superadmin)*: mendaftarkan admin baru.
- **Keluar:** mengakhiri sesi.

> **Keamanan:** jangan memberikan ID Admin dan Kata Sandi Anda kepada orang
> lain. Segera ganti sandi bila dicurigai disalahgunakan.

---

## 11. Peran: Admin vs Superadmin

Aplikasi memiliki dua peran:

| Kemampuan | Admin | Superadmin |
|---|:---:|:---:|
| Melihat dashboard, trafo, pelanggan, tamu | ✅ | ✅ |
| Tambah/ubah trafo & pelanggan | ✅ | ✅ |
| Ekspor/impor data | ✅ | ✅ |
| **Hapus** trafo / pelanggan | ➖ | ✅ |
| **Tambah Admin** baru | ➖ | ✅ |

Tombol **Hapus** dan menu **Tambah Admin** hanya muncul bila Anda masuk sebagai
**superadmin**.

---

## 12. Penanganan Masalah

### 12.1 Tidak bisa masuk (login gagal)

- Periksa **ID Admin** dan **Kata Sandi** (perhatikan spasi/kapital).
- Pastikan koneksi internet stabil.
- Bila lupa sandi dan tidak bisa masuk, hubungi **superadmin** untuk mengatur ulang kata sandi.

### 12.2 Data tidak muncul / gagal dimuat

- Muat ulang halaman (F5) atau keluar lalu masuk kembali.
- Periksa koneksi internet.
- Bila tetap gagal, catat pesan error dan laporkan ke administrator sistem.

### 12.3 Foto "Gagal Diambil" pada Daftar Tamu

Lencana **Gagal Diambil** berarti foto tamu **gagal diambil dari Google Form**
saat sinkronisasi (misalnya lampiran tidak dapat dibaca oleh penghubung Google
Form, atau berkas terlalu besar).

Yang dapat dilakukan operator:

1. Klik **Sinkronkan GForm** untuk mencoba ulang pengambilan foto (sinkronisasi
   berikutnya akan mencoba lagi foto yang gagal).
2. Pastikan foto yang dilampirkan melalui Google Form berukuran **wajar**
   (sistem menerima JPEG/PNG/WebP hingga **2 MB** per foto).
3. Data tamu **tetap tersimpan** meski fotonya gagal — hanya fotonya yang belum
   masuk.
4. Bila foto terus gagal, laporkan ke administrator sistem karena hal ini
   terkait konfigurasi side Google Form/Apps Script.

### 12.4 Ekspor gagal atau berkas kosong

- Pastikan jumlah data tidak melebihi **150.000 baris**; gunakan filter/kategori.
- Coba format lain (xlsx ↔ csv).

### 12.5 Impor menampilkan banyak baris "Ditolak"

- Periksa kesesuaian **kolom file** dengan yang diharapkan (mapping).
- Periksa **encoding** (coba CP1252 untuk berkas Excel lama) dan **sheet** yang
  benar.
- Perbaiki baris bermasalah pada sumber data, lalu impor ulang.

---

## 13. Glosarium Istilah

| Istilah | Arti |
|---|---|
| **SIGAP** | Sistem Informasi Gardu & Analisis Pembebanan Trafo |
| **ULP** | Unit Pelaksana Pelayanan (PLN) |
| **Trafo / Gardu Trafo** | Transformator / gardu indistribusi |
| **WBP / LWBP** | Dua **periode pengukuran** yang tersedia untuk analisis arus Incoming. Pilih salah satu sebagai basis analisis |
| **Incoming (R/S/T/N)** | Arus fasa R, S, T dan netral N yang masuk ke trafo |
| **Jurusan** | Arus pada jalur/sambungan lain (tidak dipakai dalam hitung pincang/overload) |
| **Pincang / Asimetris** | Trafo dengan **ketidakseimbangan arus Incoming > 10%** |
| **Overload / Beban Lebih** | Trafo dengan **pembebanan > 80%** kapasitas nominal |
| **Feeder / Penyulang** | Jalur distribusi yang melayani trafo |
| **Kapasitas** | Kapasitas daya trafo |
| **Koordinat (Long, Lat)** | Bujur dan lintang lokasi trafo; klik untuk buka Google Maps |
| **Prabayar** | Pelanggan listrik token (tarif umumnya berakhiran **T**) |
| **Pascabayar** | Pelanggan listrik tagihan bulanan (reguler) |
| **Tarif** | Kelas tarif pelanggan (contoh: R1M, R1MT) |
| **Daya** | Daya listrik tersambung (VA) |
| **ID Pelanggan** | Identitas pelanggan (deret angka) |
| **Sinkronkan GForm** | Menarik data tamu terbaru dari Google Form ke aplikasi |
| **Galeri** | Tampilan untuk melihat foto tamu lebih dari satu |

---

*Dokumen ini bagian dari dokumentasi bahasa Indonesia SIGAP ULP Labuhan. Untuk
dokumentasi teknis (arsitektur, API, basis data) lihat folder `docs/`.*