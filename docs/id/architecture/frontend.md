# Arsitektur Frontend yang Terimplementasi — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Implemented Frontend Architecture — SIGAP ULP Labuhan](../../architecture/frontend.md).

**Status:** Implementasi frontend repository seperti direkonsiliasi pada 16 Desember 2026. Dokumen ini menggambarkan perilaku React/Vite/TypeScript saat ini dan tidak mengklaim rilis produksi yang disetujui maupun kecocokan pixel-identik tanpa syarat terhadap HTML yang disediakan.
**Kontrak:** [Kontrak API](../api/overview.md), [arsitektur sistem](overview.md), [ADR-0001](../decisions/ADR-0001-react-vite-frontend.md).

## 1. Stack dan batas yang terimplementasi

| Item | State terimplementasi |
|---|---|
| Framework | React 19 |
| Build tool | Vite 8 |
| Bahasa | TypeScript 7 dengan pemeriksaan tipe ketat |
| Styling | Tailwind CSS 4 dan aset visual PLN lokal |
| Peta | Leaflet 1.9 dengan tile OpenStreetMap |
| Akses API | Client tertyped terpusat di `frontend/src/services/api.ts` |
| Normalisasi runtime | Normalizer defensif di `frontend/src/services/contracts.ts` |
| Test unit/komponen | Vitest + React Testing Library |
| Verifikasi browser | Test end-to-end dan visual Playwright |
| Persistensi browser | Tidak ada penyimpanan master-data kanonik di `localStorage`/`sessionStorage`; session/CSRF tetap cookies |

Frontend mengonsumsi API sebagai sumber kanonik. Frontend tidak membundel file ground-truth yang dilindungi, data MongoDB, endpoint Google Apps Script, atau session token mentah.

## 2. Arsitektur komponen

```mermaid
flowchart TB
    subgraph Entry["Entri aplikasi"]
        Main["main.tsx"]
        App["App.tsx dan shell terautentikasi"]
        Auth["Context/provider auth"]
        Toast["Provider notifikasi/konfirmasi"]
        Api["API client tertyped"]
    end

    subgraph Layout["Shell terautentikasi"]
        DashboardLayout["Layout dashboard\nsidebar, header, navigasi"]
        Login["Tampilan login"]
        Profile["Modal profil/kata sandi/admin"]
    end

    subgraph Views["Tampilan operasional"]
        OverviewView["Tampilan dashboard\nringkasan periode, anomali, peta"]
        TransformerView["Manajemen trafo\nfilter, tabel, paginasi"]
        CustomerView["Data Pelanggan\nCRUD, pencarian, paginasi, impor/ekspor"]
        GuestView["Daftar Tamu\nsinkronisasi read-only, paginasi server, ekspor"]
        ImportView["Modal preview/commit impor"]
        ExportView["Modal ekspor"]
    end

    subgraph Components["Presentasi yang dapat digunakan ulang"]
        UI["Tombol, input, tabel, kartu"]
        Modal["Dialog dan konfirmasi"]
        Map["Peta GeoJSON Leaflet"]
        Form["Form dan validator tertyped"]
    end

    Main --> App
    App --> Auth
    App --> Toast
    Auth --> Api
    Toast --> Api
    App --> Login
    App --> DashboardLayout
    DashboardLayout --> OverviewView
    DashboardLayout --> TransformerView
    DashboardLayout --> CustomerView
    DashboardLayout --> GuestView
    DashboardLayout --> ImportView
    DashboardLayout --> ExportView
    DashboardLayout --> Profile
    Views --> Components
    CustomerView --> UI
    CustomerView --> Form
    GuestView --> UI
    ImportView --> Form
    TransformerView --> Map
    OverviewView --> Map
```

## 3. Aliran data berbasis API

```mermaid
sequenceDiagram
    autonumber
    actor User as Operator
    participant View as Tampilan fitur
    participant Client as API client tertyped
    participant Normalize as Normalizer kontrak
    participant API as Backend /api/v1

    User->>View: Cari, filter, halaman, atau ubah
    View->>Client: Endpoint tertyped + parameter query
    Client->>API: Fetch dengan credentials dan header yang diperlukan
    API-->>Client: Envelope JSON atau respons berkas
    Client->>Normalize: Sumber/nilai kanonik
    Normalize-->>View: Data tertyped + paginasi/counts
    View-->>User: Render hasil dan metadata paginasi
```

- Komponen tidak membangun URL atau bentuk respons yang tidak terdokumentasi.
- API client memiliki serialisasi URL/query/body, credentials, pelampiran CSRF, parsing respons, normalisasi error, dan unduhan berkas.
- Tampilan fitur memiliki state query dan interaksi.
- Permintaan daftar menggunakan paginasi sisi server. Browser tidak mengambil seluruh 1.238 trafo, populasi 68.742 pelanggan, atau seluruh populasi tamu untuk memfilter secara lokal.
- Input pencarian di-debounce. Permintaan fitur menggunakan `AbortController` dan guard respons aktif sehingga respons yang usang tidak menggantikan tampilan yang lebih baru.

## 4. Alur klien autentikasi dan CSRF

```mermaid
sequenceDiagram
    autonumber
    participant User as Operator
    participant Login as Form login
    participant Client as API client
    participant Auth as Context auth
    participant API as Backend

    User->>Login: Masukkan ID admin dan kata sandi
    Login->>Client: Kirim kredensial
    Client->>API: POST /auth/login dengan kredensial
    API-->>Client: Cookie session/CSRF + data pengguna
    Client-->>Auth: Pengguna ternormalisasi
    Auth-->>User: Shell terautentikasi
    User->>Client: Picu operasi tidak aman
    Client->>Client: Baca cookie sigap_csrf
    Client->>API: Permintaan + cookie session + X-CSRF-Token
    alt Session/CSRF/origin valid
        API-->>Client: Envelope sukses
        Client-->>User: Tampilan diperbarui
    else Autentikasi/CSRF kedaluwarsa atau ditolak
        API-->>Client: Envelope error 401/403
        Client-->>Auth: Event unauthorized atau CSRF
        Auth-->>User: Bersihkan state terproteksi atau minta sign-in
    end
```

Aturan klien:

1. Gunakan `credentials: "include"` untuk permintaan API.
2. Baca cookie `sigap_csrf` same-origin dari `document.cookie` untuk setiap permintaan tidak aman dan salin ke `X-CSRF-Token`. Token tidak pernah dikembalikan oleh API dalam JSON, tidak pernah disimpan di state modul/komponen, dan tidak pernah ditulis ke `localStorage`/`sessionStorage`.
3. Jangan membaca atau mempersist cookie `sigap_session` yang HttpOnly dari JavaScript.
4. Pada `401`, bersihkan state pengguna/sesi dan kembali ke tampilan login; klien tidak mencoba ulang tanpa batas.
5. Pada `403 CSRF_FAILED`, jangan pernah mencoba ulang permintaan ubah-state yang ditolak. Context auth melakukan satu penyegaran `/auth/me` yang aman dan selain itu memerlukan sign-in yang disengaja.
6. Jangan logging cookies, kata sandi, token CSRF, atau PII pelanggan yang tidak disamarkan.

## 5. State dan persistensi browser

| Kelas data | Kebijakan browser |
|---|---|
| Master data trafo/pelanggan/tamu | Ambil dari API; jangan pernah gunakan penyimpanan browser sebagai otoritas |
| Data dashboard/peta | State tampilan di memori; API tetap otoritatif |
| Preview impor | Simpan hanya job ID opaque, token preview sekali pakai, dan ringkasan yang diperlukan untuk peninjauan; job di server yang otoritatif |
| Session/CSRF | Cookies yang dikelola browser sesuai aturan API; session token bersifat HttpOnly |
| Profil pengguna | State terautentikasi di memori, disegarkan dari `/auth/me` |
| Filter/paginasi | State tampilan di memori |

Cache browser dapat mengurangi pembacaan berulang tetapi tidak dapat membuat, mengubah, atau mengganti catatan server kanonik secara diam-diam.

## 6. API client dan kontrak normalisasi

```mermaid
flowchart LR
    A["Permintaan endpoint tertyped"] --> B["Serialisasi URL/query/body"]
    B --> C["Credentials + CSRF"]
    C --> D["Fetch"]
    D --> E{"Status HTTP"}
    E -->|200/201| F["Parse JSON atau blob"]
    F --> G["Field envelope kanonik\ndata, meta, counts"]
    G --> H["Normalizer sumber daya"]
    E -->|4xx/5xx| I["Parse envelope error stabil"]
    I --> J["ApiError\nstatus + code + details"]
```

Kontrak sukses backend adalah `{ "data": ... }`, dengan `meta` top-level untuk daftar dan `counts` top-level untuk daftar trafo/anomali. `ApiEnvelope` internal frontend juga mengekspos field kompatibilitas seperti `success`, `status`, dan `message`; field tersebut diturunkan dari respons HTTP dan payload kanonik alih-alih dituntut dari backend.

Klien harus:

- menggunakan parameter `page` dan `pageSize` yang tepat (default 20, maksimum 100 di batas API);
- membaca total paginasi dari `meta`;
- mempertahankan nilai kanonik yang nullable;
- mempertahankan kode error backend untuk keputusan yang ditampilkan ke pengguna;
- menormalisasi secara defensif respons berbentuk lawas tanpa mengubah kontrak kanonik backend; dan
- mengunduh ekspor sebagai blob/berkas dan menampilkan error server alih-alih menyimpan halaman error sebagai CSV/XLSX.

## 7. Perilaku dashboard dan periode

```mermaid
flowchart TD
    A["Periode dashboard WBP/LWBP"] --> B["GET /dashboard?period=..."]
    B --> C["Ringkasan periode terpilih"]
    B --> D["Ringkasan trafo kedua periode"]
    B --> E["Titik peta GeoJSON"]
    C --> F["Jumlah analyzable / not-analyzable"]
    C --> G["Pratinjau pincang dan overload"]
    E --> H["Peta Leaflet"]
```

- Dashboard mengirim periode `wbp` atau `lwbp` yang dipilih ke API.
- Periode terpilih mengendalikan ringkasan, jumlah/pratinjau anomali, dan status peta.
- `notAnalyzable` adalah jumlah catatan yang tidak memenuhi kelayakan analisis valid untuk periode terpilih.
- `transformers.periods` pada respons mempertahankan ringkasan untuk kedua periode; frontend tidak menggantikan ringkasan periode terpilih dengan fallback WBP.
- Dashboard mengonsumsi GeoJSON `FeatureCollection` backend yang tersemat dalam respons dan hanya menormalisasi titik longitude/latitude yang valid.

## 8. Perilaku trafo dan pengukuran

### 8.1 Daftar trafo dan anomali

```mermaid
flowchart TD
    A["Tampilan trafo"] --> B{"Semua / Pincang / Overload"}
    B -->|Semua| C["GET /transformers\npage, pageSize, q, period"]
    B -->|Pincang| D["GET /transformers/anomalies\ncategory=unbalanced"]
    B -->|Overload| E["GET /transformers/anomalies\ncategory=overloaded"]
    C --> F["items + meta + counts"]
    D --> F
    E --> F
```

- Tampilan “semua” menggunakan endpoint daftar trafo dan `counts` top-level-nya.
- Tampilan anomali menggunakan `/transformers/anomalies`; tidak mengambil seluruh populasi trafo dan memfilternya di browser.
- Frontend mengirim periode terpilih dan term pencarian yang terbatas.
- Counts pada respons membedakan total, analyzable, not-analyzable, pincang, dan overload.

### 8.2 Form

- Pembuatan/pembaruan trafo memerlukan nama yang dimasukkan operator dan mengirim feeder nullable, teks/numerik kapasitas kVA, brand, grounding, lokasi GeoJSON, dan teks koordinat raw secara independen. Dialog mengikuti ground truth yang disediakan dan tidak menampilkan input `brand`/`grounding`; saat mengedit, nilai yang ada dikirim kembali tanpa berubah sehingga `PUT` tidak menghapusnya.
- `PUT` trafo adalah full replacement; form tidak boleh mengandalkan field yang dihilangkan untuk mempertahankan nilai lama.
- Dialog **Beban RST** mengikuti `#modal-beban-trafo` dalam ground truth yang disediakan: kartu perbandingan WBP/LWBP, empat kartu metrik incoming, bar fase dengan rekomendasi otomatis, tabel pengukuran PLN, dan satu form manual inline (periode, tanggal, grounding, arus R/S/T/N, tegangan R/S/T). Pembebanan dan unbalance dihitung ulang dari arus incoming dengan formula PLN yang juga digunakan backend (`nominalA = kVA × 1000 / (√3 × 400)`).
- Tulis pengukuran manual memerlukan nilai tegangan R/S/T dan nilai incoming R/S/T/N yang eksplisit untuk periode terpilih. Branch yang sudah ada ditampilkan read-only dan dikirim kembali tanpa berubah sehingga `PUT` penggantian tidak menjatuhkannya. Periode yang belum diukur dimulai dari default ground truth (0 A, 220 V, tanggal hari ini).
- Tanggal pengukuran adalah `YYYY-MM-DD`, waktu adalah `HH:mm`, dan keduanya tetap kosong/null kecuali diisi. Dialog tidak mengekspos field waktu; ia mengirim ulang waktu yang tersimpan sehingga mengedit arus tidak menghapusnya.
- Grounding diedit di dalam form pengukuran (`Ada`/`Putus`). `PUT` trafo hanya berjalan saat grounding terpilih berbeda dari nilai tersimpan, dan `brand` selalu dikirim tanpa perubahan.
- Tampilan mempertahankan ambang analisis ketat dan perilaku null yang terdokumentasi dalam [kontrak API](../api/overview.md#72-aturan-analisis).

## 9. Perilaku Leaflet dan GeoJSON

```mermaid
flowchart TD
    API["GeoJSON dashboard/peta backend"] --> Validate["Validasi koordinat Point"]
    Validate --> Marker["Render marker dan popup"]
    Marker --> Detail["Buka detail trafo"]
```

- Koordinat backend berurutan GeoJSON `[longitude, latitude]`; klien tidak membaliknya.
- Envelope kanonik yang diaudit adalah longitude `98.631590–98.731016`, latitude `3.639622–3.735425`.
- Hanya feature point valid yang finit yang dirender. Klien tidak geocoding alamat atau mengarang posisi marker.
- Atribusi popup menyertakan `© OpenStreetMap contributors`.
- Kegagalan peta/API tidak mengganti data tabel/daftar kanonik dengan catatan palsu.

## 10. Perilaku pelanggan, tamu, impor, dan ekspor

### 10.1 Halaman pelanggan dan tamu terpisah

Catatan master pelanggan dan kunjungan tamu dari Google Form adalah populasi terpisah. Frontend merendernya pada route/halaman terpisah alih-alih menggabungkannya dalam satu tabel.

| Halaman/aksi | Perilaku terimplementasi |
|---|---|
| **Data Pelanggan** | Mencantumkan populasi pelanggan dengan paginasi sisi server dan pencarian terbatas berdasarkan ID pelanggan, nama, dan alamat. Mengekspos aksi buat, ubah, dan hapus; penghapusan tetap hanya untuk `superadmin`. Halaman ini juga mengekspos kontrol impor dan ekspor pelanggan. |
| **Daftar Tamu** | Merender tabel tamu read-only (No, Waktu Kunjungan, Nama Tamu, Nama Petugas, No. HP, ID Pelanggan, Keperluan/Keluhan, Foto Dokumentasi) dengan pencarian dan paginasi sisi server. Tidak ada aksi buat, ubah, hapus, atau impor tamu. Halaman ini dapat mengekspor dataset tamu karena ekspor tidak mengubah catatan tamu. |
| Sinkronisasi tamu | Operator memulai sinkronisasi backend manual; browser hanya mengirim `{}`. Tidak ada field URL Apps Script, field token, Form URL tersemat, atau akses langsung ke Drive. |
| Preview impor | Mengunggah berkas trafo atau pelanggan, menampilkan jumlah total/valid/insert/update/unchanged/rejected dan issue inline, mempertahankan job/token, dan memerlukan commit eksplisit. |
| Commit impor | Mengikat commit ke job ID dan token preview sekali pakai, menampilkan hasil yang dipersist, dan menyegarkan tampilan yang terdampak. |
| Ekspor | Memilih data trafo, pelanggan, atau tamu ditambah CSV/XLSX dan filter yang berlaku, mengunduh berkas dari server, dan menampilkan error server alih-alih menyimpan respons error sebagai berkas data. |

Dashboard mempertahankan **Total Pelanggan** dan **Daftar Tamu** sebagai jumlah dan target navigasi terpisah. Pencarian pelanggan tidak pernah memfilter tabel tamu, dan sinkronisasi tamu tidak pernah membuat atau mengubah catatan pelanggan.

### 10.2 Avatar profil dan siklus hidup foto trafo

- Modal profil mengunggah satu avatar opsional melalui endpoint multipart khusus. Penggantian yang berhasil memperbarui URL avatar yang dilindungi; browser tidak pernah membaca atau membangun path filesystem.
- Form buat/edit trafo mengirim catatan JSON kanonik terlebih dahulu lalu menggunakan endpoint foto multipart khusus saat foto dipilih. Kegagalan unggah foto setelah penyimpanan catatan yang berhasil dilaporkan sebagai error tanpa membuang trafo yang tersimpan atau salah menampilkan foto sebagai tersimpan.
- Detail trafo mendukung satu foto yang dapat diganti: memilih berkas baru memanggil endpoint unggah/ganti, dan aksi hapus menghapus foto tersimpan hanya setelah konfirmasi eksplisit. Pembaruan trafo JSON tidak membuat maupun menghapus foto.
- Frontend menerapkan limit JPEG/PNG/WebP dan ukuran bersama, melaporkan kegagalan validasi, dan mereset state file sementara saat dialog ditutup atau pilihan berubah.

### 10.3 Kolom `Foto Dokumentasi` tamu

Kolom `Foto Dokumentasi` merender `imageStatus` kanonik dan state salinan tersimpan tanpa mengekspos kode error internal atau referensi Drive:

- `available` dengan salinan tersimpan: tampilkan tombol thumbnail; memilihnya membuka dialog pratinjau privat dan memuat byte dari `GET /api/v1/guests/:id/image`;
- `failed`: tampilkan **Gagal Diambil**, agar operator dapat membedakan percobaan relay/penyimpanan yang gagal dari foto yang tidak ada; dan
- `none`: tampilkan **Belum Ada Foto**.

API tamu hanya mengekspos URL gambar relatif yang dilindungi dan statusnya. File id Drive upstream, token relay, path filesystem, dan `imageErrorCode` internal tetap tidak ada dalam data yang terlihat browser.

### 10.4 Ringkasan sinkronisasi tamu

Setelah sinkronisasi manual, halaman **Daftar Tamu** merender ringkasan backend sebagai panel yang terlihat operator. Panel ini memisahkan hasil catatan (catatan diambil, disisipkan, duplikat, dan ditolak) dari hasil foto (percobaan foto, salinan tersimpan, kegagalan, lewati yang tidak berubah, dan penundaan budget). Jumlah foto yang gagal atau ditunda menyertakan notice coba ulang. Client tertyped hanya menerima field ringkasan yang terdokumentasi, sehingga `imageErrorCode` internal yang tak terduga dibuang dan tidak pernah dirender.

## 11. Baseline visual, aksesibilitas, dan ketahanan

HTML statis yang disediakan tetap menjadi referensi visual/terminologi. Frontend yang terimplementasi mempertahankan:

- Plus Jakarta Sans;
- palet biru/biru tua/teal/kuning/merah PLN;
- sidebar/header responsif dan aset login yang disediakan;
- kartu dashboard, tabel trafo, pelanggan, dan tamu yang terpisah, filter, kontrol WBP/LWBP, modal, dan notifikasi.

Pernyataan penerimaan adalah dipertahankannya state yang didukung dengan bukti visual terdokumentasi, bukan klaim tanpa dukungan bahwa setiap pixel yang dirender identik. UI yang terimplementasi juga menyediakan kartu dashboard yang dapat dioperasikan dengan keyboard, state focus/pressed/disabled yang terlihat, label form yang dapat diakses, penanganan aksesibilitas modal, dan state loading/empty/error yang berbeda.

## 12. Batas verifikasi frontend

Bukti frontend terdiri dari typecheck, build produksi, test Vitest/komponen, test end-to-end/visual Playwright, dan coupling kontrak API dengan backend. Catatan bukti saat ini harus melaporkan jumlah test dan lingkungan yang sebenarnya. Suite frontend lokal yang hijau tidak membuktikan deployment produksi, migrasi data produksi, atau sinkronisasi eksternal Google.