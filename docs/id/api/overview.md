# Kontrak REST API — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [REST API Contract — SIGAP ULP Labuhan](../../api/overview.md).

**Status kontrak:** Kontrak API yang sudah diimplementasikan, direkonsiliasi dengan route backend dan klien frontend pada 16 Desember 2026. Dokumen ini menggambarkan perilaku repositori; dokumen ini tidak menyatakan persetujuan produksi atau keberhasilan operasi eksternal.
**Catatan terkait:** [implementation plan](../implementation-plan.md), [skema kanonik](../database/schema.md), [audit Phase 0](../audit/phase-0-audit.md), [ADR-0005](../decisions/ADR-0005-secure-cookie-session-auth.md), [ADR-0006](../decisions/ADR-0006-import-preview-and-upsert.md).

## 1. Transport dan versioning

| Propertinya | Kontrak |
|---|---|
| Base path | `/api/v1` |
| Media type permintaan/respons | `application/json; charset=utf-8` secara default; permintaan multipart menggunakan `multipart/form-data`; respons biner dikembalikan oleh endpoint unduhan avatar, foto trafo, foto tamu, dan ekspor |
| Versi API publik | `1`; perubahan yang tidak kompatibel memerlukan base path baru |
| ID sumber daya | String MongoDB ObjectId yang dienkode sebagai 24 karakter heksadesimal huruf kecil |
| Tanggal dan waktu | Timestamp server menggunakan ISO 8601 UTC. Tanggal pengukuran sumber/operator adalah `YYYY-MM-DD`; waktu pengukuran sumber/operator adalah `HH:mm`. Tanggal/waktu sumber yang tidak ada bernilai JSON `null`. |
| Kolom yang nullable | Secara eksplisit `null`; ketiadaan tidak digunakan untuk menyiratkan nilai default |
| Request ID | Setiap respons memiliki `X-Request-ID`. ID masuk yang valid yang cocok dengan `[A-Za-z0-9._:-]{1,128}` digunakan kembali; jika tidak, server menghasilkan UUID. |
| Character set | JSON UTF-8. Impor CSV pelanggan juga mendukung encoding sumber kanonik CP1252. |

Kecuali endpoint menyatakan lain, permintaan menggunakan nama kolom dan nilai enum persis seperti dalam dokumen ini. Kolom permintaan JSON yang tidak dikenal ditolak dengan `422 UNEXPECTED_FIELD` dan bukan diabaikan secara diam-diam.

Endpoint liveness dan readiness operasional berada di luar API bisnis yang berversi. Endpoint tersebut bukan bagian dari kontrak bisnis `/api/v1`.

## 2. Envelope respons

### 2.1 Sukses sumber daya tunggal

```json
{
  "data": {
    "id": "66b000000000000000000001"
  }
}
```

`data` dapat berupa objek, array, primitif, atau `null`. Setiap respons sukses JSON menggunakan HTTP `200` kecuali kontrak ini secara eksplisit menyebut `201`.

### 2.2 Sukses berpaginasi

```json
{
  "data": [],
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 1238,
    "totalPages": 62
  }
}
```

`meta.total` adalah jumlah setelah filter aktif dan sebelum paginasi. `meta.totalPages` adalah `ceil(total / pageSize)` dan bernilai `0` ketika `total` bernilai `0`. Halaman di luar halaman terakhir mengembalikan array `data` kosong dengan metadata yang sama; tidak mengembalikan `404`.

Daftar trafo dan anomali memiliki objek `counts` tambahan di level teratas. Objek itu tidak bersarang di bawah `meta`.

### 2.3 Error

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Permintaan tidak valid.",
    "details": [
      {
        "path": "incoming.r",
        "code": "REQUIRED",
        "message": "incoming.r wajib diisi."
      }
    ]
  }
}
```

`details` dihilangkan untuk error yang tidak memiliki informasi tingkat kolom. Pesan exception internal, stack trace, error basis data, secret, dan body respons upstream tidak dikembalikan.

### 2.4 Pengecualian respons file

Respons ekspor CSV/XLSX yang sukses serta unduhan avatar, foto trafo, dan foto tamu adalah file, bukan envelope JSON. Perilakunya dijelaskan di Bagian 4.5, 7.4, 10.2, dan 15.

## 3. Kode status HTTP

| Status | Arti dalam API ini |
|---:|---|
| `200` | Baca, perbarui, perintah, atau commit impor yang selesai dan sukses |
| `201` | Sumber daya dibuat; pratinjau impor juga membuat `ImportJob` dan mengembalikan `201` |
| `400` | JSON, struktur multipart, identifier, atau sintaks sumber yang rusak sehingga tidak dapat diurai |
| `401` | Session hilang, tidak valid, kedaluwarsa, atau dicabut; kredensial login yang tidak valid menggunakan `INVALID_CREDENTIALS` |
| `403` | Terautentikasi tetapi tidak berwenang, kegagalan CSRF/origin, atau kegagalan kepemilikan job impor |
| `404` | Sumber daya tidak ada atau tidak terlihat oleh pemanggil |
| `405` | Method tidak didukung untuk route tersebut |
| `409` | Konflik business key, atau konflik state/hash/target job impor |
| `410` | Pratinjau/job impor telah kedaluwarsa |
| `413` | Unggahan atau body permintaan melebihi batas yang dikonfigurasi |
| `415` | Media type unggahan atau format ekspor tidak didukung |
| `422` | Permintaan yang terstruktur baik gagal validasi semantik |
| `429` | Rate limit login atau sinkronisasi tamu terlampaui |
| `500` | Kegagalan internal yang tidak terduga; tidak ada detail internal yang dibuka |
| `502` | Layanan Google upstream mengembalikan respons yang tidak valid atau tidak sukses |
| `503` | Dependensi/konfigurasi yang diperlukan tidak tersedia, termasuk integrasi Google yang belum dikonfigurasi |
| `504` | Layanan Google upstream timeout |

Entri Google `502`/`503`/`504` di atas menggambarkan kegagalan branch daftar tamu atau konfigurasi yang diperlukan untuknya. Kegagalan saat me-relay satu foto tamu opsional diisolasi dan biasanya dilaporkan dalam ringkasan sinkronisasi `200` yang sukses melalui `imageFailedCount` atau `imageDeferredCount`, bukan sebagai envelope error HTTP.

## 4. Autentikasi, session, CSRF, dan CORS

### 4.1 Model session

- Login membuat session token opaque acak 256-bit. Token mentah hanya dikirim pada cookie `sigap_session`. MongoDB menyimpan hash HMAC-SHA-256-nya, yang di-key oleh `SESSION_SECRET`; token mentah tidak disimpan.
- Cookie session bersifat `HttpOnly`, `SameSite=Lax`, `Path=/`, dan `Secure` di produksi. Umur absolut default adalah delapan jam (`SESSION_TTL_HOURS`, dibatasi 1–168 jam).
- `sigap_csrf` berisi token acak independen 256-bit yang dibuat per session dengan sumber random yang aman secara kriptografis. Token ini tidak diturunkan dari token session, pengguna, atau secret deployment. MongoDB menyimpan hash SHA-256-nya pada catatan session yang sama.
- Cookie CSRF sengaja dapat dibaca oleh SPA same-origin agar klien dapat menyalinnya ke header permintaan. Cookie ini menggunakan `SameSite=Lax`, `Path=/`, `Secure` di produksi, dan umur session.
- Tidak ada token mentah yang dikembalikan dalam JSON body, log aplikasi, atau pesan error. Login dan `/auth/me` hanya mengembalikan user publik dan masa berlaku session.
- Logout, perubahan kata sandi, dinonaktifkannya akun, atau session yang kedaluwarsa/dicabut membatalkan akses di sisi server dan menghapus cookie auth sesuai keadaan. Kedaluwarsaan dan pencabutan ditegakkan bahkan jika penghapusan cookie belum mencapai browser.
- Respons autentikasi menggunakan `Cache-Control: no-store`. Aplikasi tidak menggunakan JWT stateless sebagai otoritas session-nya.

### 4.2 Persyaratan permintaan unsafe

Permintaan `POST`, `PUT`, `PATCH`, dan `DELETE` selain permintaan login awal mewajibkan semua berikut:

1. Cookie `sigap_session` yang valid.
2. Header `Origin` yang tepat dan diizinkan. `null`, origin yang hilang, dan origin yang tidak terdaftar ditolak.
3. Cookie `sigap_csrf` yang dapat dibaca.
4. `X-CSRF-Token` berisi nilai yang sama dengan cookie CSRF, dibandingkan dalam constant time.
5. Session aktif di sisi server yang `csrfTokenHash`-nya cocok dengan hash SHA-256 dari token tersebut, dibandingkan dalam constant time.

Cookie/header yang hilang, cookie/header yang tidak cocok, token session asing, atau origin yang ditolak gagal secara fail-closed dengan `403` dan `{ "error": { "code": "CSRF_FAILED", "message": "..." } }`. Klien tidak mencoba ulang permintaan unsafe yang ditolak secara otomatis.

Login mewajibkan `Origin` yang diizinkan, tetapi tidak memiliki token CSRF sebelum session. Permintaan tanpa header `Origin` ditolak di produksi; setiap pengecualian pengembangan harus dikonfigurasi secara lokal dan tidak boleh ada di produksi.

### 4.3 CORS

CORS ber-credentials diaktifkan hanya untuk origin frontend eksak yang dikonfigurasi (`CLIENT_URL` ditambah `CLIENT_URLS` opsional). Origin wildcard tidak valid ketika credentials digunakan, dan API tidak mencerminkan origin permintaan apa pun.

### 4.4 Urutan autentikasi

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as React SPA
    participant API as Express API
    participant Auth as Auth service
    participant DB as MongoDB

    Admin->>SPA: Kirim adminId dan password
    SPA->>API: POST /api/v1/auth/login + Origin
    API->>Auth: Validasi user aktif dan hash bcrypt
    Auth->>DB: Baca user
    DB-->>Auth: Catatan user
    Auth->>DB: Insert session yang di-hash HMAC dan token CSRF yang di-hash SHA-256
    Auth-->>API: Session token mentah, token CSRF mentah, masa berlaku
    API-->>SPA: 200 + Set-Cookie sigap_session dan sigap_csrf
    SPA->>SPA: Baca sigap_csrf dari document.cookie per permintaan unsafe
    SPA->>API: PUT /api/v1/customers/:id + cookie session + X-CSRF-Token + Origin
    API->>DB: Muat session dan verifikasi hash/masa berlaku
    DB-->>API: Session aktif
    API->>API: Pemeriksaan CSRF constant-time dan Origin eksak
    API-->>SPA: 200 envelope JSON
    Admin->>SPA: Log out
    SPA->>API: POST /api/v1/auth/logout + cookie session + X-CSRF-Token + Origin
    API->>DB: Cabut session
    API-->>SPA: 200 + hapus cookie session dan CSRF
```

### 4.5 Endpoint autentikasi dan profil

| Method | Path | Autentikasi | Permintaan | Sukses |
|---|---|---|---|---|
| `POST` | `/auth/login` | Publik; `Origin` yang diizinkan wajib | JSON `{ "adminId": string, "password": string }` | `200` data user/session dan cookie |
| `GET` | `/auth/me` | Session | Tidak ada | `200` user/session saat ini dan masa berlakunya |
| `POST` | `/auth/logout` | Session + CSRF + Origin | Body kosong | `200` `{ "revoked": true }` dan penghapusan cookie |
| `POST` | `/auth/register-admin` | Session + CSRF + Origin; hanya `superadmin` | Kolom admin JSON di bawah | `201` user yang dibuat tanpa password/hash |
| `PUT` | `/auth/profile` | Session + CSRF + Origin | JSON berisi `fullName` dan/atau `email` | `200` user yang diperbarui |
| `PUT` | `/auth/profile/username` | Session + CSRF + Origin | JSON `{ "username": string }` | `200` user yang diperbarui |
| `PUT` | `/auth/profile/password` | Session + CSRF + Origin | JSON `{ "currentPassword": string, "newPassword": string }` | `200` `{ "passwordChanged": true, "reauthenticationRequired": true }`; session dicabut dan cookie dihapus |
| `POST` | `/auth/profile/avatar` | Session + CSRF + Origin | Kolom multipart `avatar`; JPEG, PNG, atau WebP; maksimum 2 MiB | `200` user yang diperbarui dan URL avatar |
| `GET` | `/auth/avatar/:userId` | Session; avatar sendiri atau `superadmin` | Tidak ada | `200` byte gambar |

`PUT /auth/profile` tidak menerima `avatar`. Unggahan avatar memiliki endpoint multipart sendiri dan memvalidasi MIME type yang dideklarasikan maupun signature file. Kegagalan tulis ke volume unggahan lokal mengembalikan `500 IMAGE_STORAGE_ERROR`, menghapus file target yang parsial secara best-effort, dan tidak membuka path filesystem atau error sistem operasi apa pun.

Data respons login dan `/auth/me`:

```json
{
  "user": {
    "id": "66b000000000000000000001",
    "adminId": "admin001",
    "username": "operator",
    "fullName": null,
    "email": null,
    "avatar": "",
    "role": "admin"
  },
  "session": {
    "expiresAt": "2026-11-27T12:00:00.000Z"
  }
}
```

Timestamp tersebut hanya mengilustrasikan format; itu bukan waktu session yang dikonfigurasi atau dinyatakan. Respons tidak berisi token session atau CSRF.

Body pembuatan admin:

```json
{
  "adminId": "admin002",
  "username": "operator2",
  "password": "operator-supplied-secret",
  "fullName": null,
  "email": null,
  "role": "admin"
}
```

Administrator pertama disediakan melalui perintah bootstrap sisi server yang terkontrol dengan input eksplisit. Tidak ada endpoint atau default bawaan yang menyediakan password yang dapat digunakan.

## 5. Paginasi, pemfilteran, dan pengurutan

### 5.1 Paginasi

Endpoint daftar menggunakan parameter berikut:

| Parameter query | Tipe | Default | Aturan |
|---|---|---:|---|
| `page` | integer | `1` | Minimum `1` |
| `pageSize` | integer | `20` | Minimum `1`, maksimum `100` |
| `limit` | integer | `20` | Alias kompatibilitas untuk `pageSize` pada endpoint daftar yang didukung |
| `q` | string | tidak ada | Ditrim, maksimum 100 karakter; pencocokan spesifik endpoint didokumentasikan di bawah |

Nilai paginasi yang tidak valid mengembalikan `422 VALIDATION_ERROR`. Paginasi dan pemfilteran terjadi di MongoDB; API tidak memuat seluruh populasi ke memori aplikasi.

Endpoint daftar yang diimplementasikan **tidak** menerima parameter `sort`. Urutan tetapnya didokumentasikan bersama setiap endpoint. Tidak ada kode error `INVALID_SORT_FIELD`.

## 6. Dashboard

### 6.1 `GET /dashboard`

**Query:** `period=wbp|lwbp`; default `wbp`.

**Respons `200`:**

```json
{
  "data": {
    "period": "wbp",
    "summary": {
      "transformerTotal": 1238,
      "unbalancedTotal": 0,
      "overloadedTotal": 0,
      "analyzableTotal": 0,
      "notAnalyzableTotal": 1238,
      "customerTotal": 68742,
      "guestTotal": 0
    },
    "anomalies": {
      "unbalanced": [],
      "overloaded": []
    },
    "mapPoints": [],
    "mapFeatureCollection": {
      "type": "FeatureCollection",
      "features": []
    },
    "transformerTotal": 1238,
    "customerTotal": 68742,
    "guestTotal": 0,
    "transformers": {
      "total": 1238,
      "periods": {
        "wbp": {
          "unbalance": 0,
          "overload": 0,
          "analyzable": 0,
          "notAnalyzable": 1238
        },
        "lwbp": {
          "unbalance": 0,
          "overload": 0,
          "analyzable": 0,
          "notAnalyzable": 1238
        }
      }
    },
    "customers": {
      "total": 68742
    },
    "guests": {
      "total": 0
    },
    "pincangList": [],
    "overloadList": []
  }
}
```

Nilai numeriknya adalah contoh, bukan pernyataan tentang status basis data saat ini. `period` yang dipilih menggerakkan `summary`, daftar anomali, dan status peta. `transformers.periods` berisi ringkasan WBP dan LWBP.

- `unbalancedTotal` menghitung trafo yang dapat dianalisis dengan unbalance tepat di atas 10%.
- `overloadedTotal` menghitung trafo yang dapat dianalisis dengan loading tepat di atas 80%.
- `notAnalyzableTotal` menghitung catatan yang tidak memiliki kelayakan valid untuk periode yang dipilih.
- Array anomali berisi paling banyak lima objek ringkasan trafo. Daftar lengkap yang terfilter tersedia dari endpoint trafo.

## 7. Trafo dan GIS

### 7.1 Representasi trafo

Serialisasi trafo memiliki bentuk dasar berikut:

```json
{
  "id": "66b000000000000000000010",
  "hasImage": false,
  "imageUrl": null,
  "name": "ML.391",
  "feeder": null,
  "capacity": "100 kVA",
  "capacityKva": 100,
  "brand": null,
  "grounding": null,
  "location": {
    "type": "Point",
    "coordinates": [98.7, 3.7]
  },
  "rawCoordinates": "POINT (98.7 3.7)",
  "source": "operator",
  "sourceFile": null,
  "sourceRow": null,
  "sourceMetadata": null,
  "createdAt": "2026-11-27T12:00:00.000Z",
  "updatedAt": "2026-11-27T12:00:00.000Z"
}
```

`location.coordinates` adalah `[longitude, latitude]`. `nameKey` adalah kunci penyimpanan/upsert dan tidak dibuka dalam respons API trafo. `hasImage` melaporkan apakah satu foto opsional tersimpan; `imageUrl` adalah URL relatif yang dilindungi session dari foto tersebut atau `null`. Path filesystem dan metadata unggahan tidak pernah dibuka.

Objek pengukuran embedded kanonik adalah:

```json
{
  "id": "66b000000000000000000020",
  "transformerId": "66b000000000000000000010",
  "period": "wbp",
  "voltage": { "r": 220, "s": 220, "t": 220 },
  "incoming": { "r": 100, "s": 102, "t": 98, "n": 4 },
  "branches": [],
  "measurementDate": null,
  "measurementTime": null,
  "source": "manual",
  "sourceRecordKey": null,
  "createdAt": "2026-11-27T12:00:00.000Z",
  "updatedAt": "2026-11-27T12:00:00.000Z"
}
```

Objek ini tidak berisi `_id` MongoDB; identifier publiknya adalah string `id`.

### 7.2 Aturan analisis

Untuk periode yang dipilih, analisis hanya dapat diterapkan jika R/S/T incoming hadir, berhingga, nonnegatif, berada dalam batas arus operasional, memiliki rata-rata positif, dan `capacityKva` positif serta berada dalam batas kapasitas operasional.

```text
averageCurrent = (incoming.r + incoming.s + incoming.t) / 3
unbalancePercent = max(|r - averageCurrent|, |s - averageCurrent|, |t - averageCurrent|) / averageCurrent * 100
nominalCurrent = capacityKva * 1000 / (sqrt(3) * 400)
loadingPercent = averageCurrent / nominalCurrent * 100
```

- Jika arus rata-rata nol atau tidak tersedia, unbalance adalah `null`, bukan `0` yang dikarang.
- Jika kapasitas numerik tidak tersedia, non-positif, atau di atas 1.000.000 kVA, arus nominal dan loading adalah `null`.
- Arus incoming dan branch dibatasi 100.000 A; tegangan dibatasi 500 V. Hasil turunan yang tak berhingga gagal secara fail-closed menjadi `not_applicable` dengan metrik analisis yang nullable dan `isPincang: false` / `isOverload: false`; data legacy ekstrem tidak pernah dilaporkan sebagai `normal`.
- Pincang secara ketat `>10%`; overload secara ketat `>80%`.
- `analysis.status` operasional adalah salah satu dari `normal`, `warning`, `critical`, `overload`, atau `not_applicable`.
- Status rekomendasi adalah `critical` pada unbalance di atas 15% atau ketika arus netral di atas 40 A, `warning` pada unbalance di atas 10%, dan `normal` selain itu. Overload memiliki prioritas.
- Status unbalance visual adalah `warning` di atas 10%, `critical` di atas 20%, dan `normal` selain itu.
- Status peta/visual/rekomendasi yang tidak tersedia adalah `unknown`. Status ini tidak direpresentasikan sebagai `not_applicable` dalam properti GeoJSON.
- Semua ambang batas menggunakan perbandingan `>` ketat.

### 7.3 Endpoint trafo

| Method | Path | Permintaan | Sukses |
|---|---|---|---|
| `GET` | `/transformers` | Paginasi ditambah `q`, `feeder`, `category=all|unbalanced|overloaded`, `period` opsional | `200` daftar trafo dengan `data`, `meta`, dan `counts` |
| `GET` | `/transformers/map-points` | `period` opsional; tanpa paginasi | `200` GeoJSON `FeatureCollection` di bawah `data` |
| `GET` | `/transformers/anomalies` | Paginasi ditambah `category=unbalanced|overloaded`, `period`, `q`, dan `feeder` yang wajib | `200` daftar anomali dengan `data`, `meta`, dan `counts` |
| `GET` | `/transformers/:id` | Tidak ada | `200` detail trafo |
| `POST` | `/transformers` | Body tulis trafo di bawah | `201` trafo yang dibuat |
| `PUT` | `/transformers/:id` | Body tulis trafo lengkap | `200` trafo yang diperbarui |
| `DELETE` | `/transformers/:id` | Tidak ada; hanya `superadmin` | `200` `{ "id": "...", "deleted": true }`; pengukuran ikut dihapus bersama trafo |
| `GET` | `/transformers/:id/image` | Tidak ada; session terautentikasi apa pun | `200` byte gambar (`image/jpeg`, `image/png`, atau `image/webp`) |
| `POST` | `/transformers/:id/image` | `multipart/form-data` dengan satu bagian `image`; `admin` atau `superadmin` | `200` trafo yang diperbarui |
| `DELETE` | `/transformers/:id/image` | Tidak ada; `admin` atau `superadmin` | `200` `{ "id": "...", "deleted": true }` |

`q` mencocokkan nama trafo, feeder, atau kapasitas menggunakan query sisi server yang terbatas dan terescape. Urutan default tetap adalah `nameKey` menaik, lalu `_id` menaik. Urutan unbalanced adalah unbalance menurun; urutan overloaded adalah loading menurun.

Objek `counts` daftar adalah:

```json
{
  "total": 1238,
  "analyzable": 0,
  "notAnalyzable": 1238,
  "pincang": 0,
  "overload": 0
}
```

`counts.total` adalah jumlah setelah filter `q`/`feeder` tetapi sebelum filter kategori. `meta.total` adalah total terfilter yang digunakan untuk paginasi. `analyzable + notAnalyzable` sama dengan `counts.total` untuk periode yang dipilih.

Item daftar menampilkan pengukuran kanonik periode yang dipilih sebagai `measurement` dan menyertakan `analysis`, `updatedAtDate`, dan `updatedTimeStr`. Respons detail menyertakan `measurements.wbp`, `measurements.lwbp`, `beban`, dan `analysis.wbp`/`analysis.lwbp`.

Body tulis trafo:

```json
{
  "name": "ML.391",
  "feeder": null,
  "capacity": "100 kVA",
  "capacityKva": 100,
  "brand": null,
  "grounding": null,
  "location": {
    "type": "Point",
    "coordinates": [98.7, 3.7]
  },
  "rawCoordinates": "POINT (98.7 3.7)"
}
```

Aturan:

- `name` wajib, ditrim, dinormalisasi Unicode NFC, paling banyak 200 karakter, dan unik melalui `nameKey` Unicode full case-folded/NFC.
- `feeder`, `capacity`, `capacityKva`, `brand`, `grounding`, `location`, dan `rawCoordinates` opsional dan nullable.
- `capacityKva` adalah satu nilai numerik kVA positif, paling banyak 1.000.000 kVA, dan tidak pernah diberi default. Label kapasitas gabungan/ambigu tetap berada di `capacity` dengan `capacityKva: null` dan memerlukan peninjauan operator. Jika kedua bentuk disediakan, keduanya harus sama.
- `location.type` harus `Point`; koordinat harus berisi tepat dua bilangan berhingga dalam urutan bujur/lintang.
- `rawCoordinates` dapat disediakan sendiri dan diurai menjadi `location`. Jika disediakan bersama lokasi, nilainya harus menguraik ke koordinat yang sama.
- `POST` membuat provenance `source: "operator"`. `PUT` adalah penggantian penuh untuk kolom yang dapat ditulis: `feeder`, `capacity`, `capacityKva`, `brand`, `grounding`, `location`, dan `rawCoordinates` yang dilewati akan dikosongkan. `PUT` mempertahankan kolom provenance yang sudah ada.

Respons `GET /transformers/map-points`:

```json
{
  "data": {
    "type": "FeatureCollection",
    "features": [
      {
        "type": "Feature",
        "geometry": {
          "type": "Point",
          "coordinates": [98.7, 3.7]
        },
        "properties": {
          "id": "66b000000000000000000010",
          "name": "ML.391",
          "feeder": null,
          "capacity": "100 kVA",
          "capacityKva": 100,
          "brand": null,
          "grounding": null,
          "visualStatus": "unknown",
          "recommendationStatus": "unknown",
          "overloaded": null
        }
      }
    ]
  }
}
```

Hanya trafo dengan lokasi valid yang muncul dalam `features`.

### 7.4 Foto trafo

Sebuah trafo dapat memiliki paling banyak satu foto opsional. Foto dikelola melalui endpoint image khusus, tidak pernah melalui body tulis trafo JSON.

- `POST /transformers/:id/image` menerima `multipart/form-data` dengan tepat satu bagian `image`. Endpoint ini membuat foto ketika trafo belum memiliki foto dan mengganti foto yang tersimpan ketika trafo sudah memilikinya. Suksesnya adalah `200` dengan representasi trafo yang diperbarui (`hasImage: true`, `imageUrl` terisi).
- `GET /transformers/:id/image` mengembalikan byte yang tersimpan. Endpoint ini memerlukan session terautentikasi dan merespons dengan `Cache-Control: private, no-store`. Trafo tanpa foto mengembalikan `404 RESOURCE_NOT_FOUND`.
- `DELETE /transformers/:id/image` menghapus metadata dan file yang tersimpan. Suksesnya adalah `200` dengan `{ "id": "...", "deleted": true }`.
- Unggahan dan penghapusan memerlukan `admin` atau `superadmin`; pengambilan hanya memerlukan session valid sehingga foto tidak pernah menjadi aset publik.

Aturan validasi dan penyimpanan:

- Format yang diterima adalah JPEG, PNG, dan WebP. MIME type multipart yang dideklarasikan harus cocok dengan signature file yang terdeteksi; ketidakcocokan menghasilkan `415 UNSUPPORTED_MEDIA_TYPE`.
- Ukuran maksimum adalah 5 MiB (`5242880` byte). File yang lebih besar menghasilkan `413 PAYLOAD_TOO_LARGE`; bagian `image` yang kosong atau tidak ada menghasilkan `400 MALFORMED_MULTIPART`.
- File ditulis ke volume unggahan persisten di bawah `storage/uploads/transformers` dengan nama file acak yang dihasilkan server. Nama file asli hanyalah metadata yang disanitasi. Byte gambar tidak pernah di-embed ke MongoDB.
- Pada penggantian, file baru disimpan dan metadata di-commit terlebih dahulu; file sebelumnya hanya dihapus setelah tulis tersebut berhasil. Menghapus trafo juga menghapus file fotonya.
- Kegagalan tulis filesystem lokal mengembalikan `500 IMAGE_STORAGE_ERROR`, menghapus file target yang parsial secara best-effort, dan tidak membuka path filesystem atau error sistem operasi ke klien. Error asli dipertahankan sebagai metadata penyebab non-klien untuk diagnostik sisi server.
- `PUT /transformers/:id` hanya merupakan penggantian penuh untuk kolom bisnis yang dapat ditulis. Endpoint ini tidak pernah menghapus atau mengganti foto.

## 8. Pengukuran

### 8.1 `GET /measurements/:transformerId`

Mengembalikan dokumen WBP dan LWBP saat ini untuk trafo tersebut.

```json
{
  "data": {
    "transformerId": "66b000000000000000000010",
    "wbp": {
      "id": "66b000000000000000000020",
      "transformerId": "66b000000000000000000010",
      "period": "wbp",
      "voltage": { "r": null, "s": null, "t": null },
      "incoming": { "r": null, "s": null, "t": null, "n": null },
      "branches": [],
      "measurementDate": null,
      "measurementTime": null,
      "source": null,
      "sourceRecordKey": null,
      "createdAt": null,
      "updatedAt": null
    },
    "lwbp": null
  }
}
```

Periode yang tidak ada bernilai `null`.

### 8.2 `PUT /measurements/:transformerId`

Mengganti dokumen pengukuran saat ini untuk trafo dan periode dalam body permintaan.

```json
{
  "period": "wbp",
  "voltage": {
    "r": 220,
    "s": 220,
    "t": 220
  },
  "incoming": {
    "r": 100,
    "s": 102,
    "t": 98,
    "n": 4
  },
  "branches": [
    {
      "name": "Jurusan A",
      "r": null,
      "s": null,
      "t": null,
      "n": null,
      "fuse": null,
      "note": null
    }
  ],
  "measurementDate": null,
  "measurementTime": null
}
```

Aturan:

- `period` wajib dan harus `wbp` atau `lwbp`.
- Untuk tulis API manual, `voltage.r/s/t` dan `incoming.r/s/t/n` wajib berupa bilangan berhingga nonnegatif. Tegangan dibatasi 500 V dan arus dibatasi 100.000 A. Jalur migrasi boleh mempertahankan kolom sumber yang null.
- `branches` default berupa array kosong; konten branch tidak pernah dikarang.
- `measurementDate` dan `measurementTime` opsional. Kekosongan menyimpan `null`; server tidak pernah memasok nilai apa pun.
- Kunci unik `(transformerId, period)` menjamin satu dokumen pengukuran saat ini per trafo dan periode.
- Suksesnya adalah `200` dengan pengukuran yang menggantikan. Data periode yang sudah ada tidak digabungkan secara diam-diam.
- Tulis tersebut menetapkan `source: "manual"` dan mengosongkan `sourceRecordKey`.

`POST /measurements/:transformerId` bukan endpoint API. Endpoint ini sengaja mengembalikan `405 METHOD_NOT_ALLOWED` dengan `Allow: GET, PUT`.

## 9. Pelanggan

### 9.1 Representasi pelanggan

```json
{
  "id": "66b000000000000000000030",
  "customerId": "000000000001",
  "name": "Customer name",
  "tariff": null,
  "power": "1.300",
  "powerVa": 1300,
  "address": null,
  "feeder": null,
  "status": null,
  "source": "operator",
  "sourceFile": null,
  "sourceRow": null,
  "sourceMetadata": null,
  "createdAt": "2026-11-27T12:00:00.000Z",
  "updatedAt": "2026-11-27T12:00:00.000Z"
}
```

`power` adalah teks mentah kanonik. `powerVa` adalah integer nonnegatif turunannya. Kolom sumber yang nullable tetap `null`.

### 9.2 Endpoint pelanggan

| Method | Path | Permintaan | Sukses |
|---|---|---|---|
| `GET` | `/customers` | Paginasi, `q` opsional, dan `jenis` opsional | `200` daftar pelanggan berpaginasi dengan `counts` |
| `GET` | `/customers/:id` | Tidak ada | `200` detail pelanggan |
| `POST` | `/customers` | Body tulis pelanggan | `201` pelanggan yang dibuat |
| `PUT` | `/customers/:id` | Body tulis pelanggan lengkap | `200` pelanggan yang diperbarui |
| `DELETE` | `/customers/:id` | Tidak ada; hanya `superadmin` | `200` `{ "id": "...", "deleted": true }` |

`q` mencocokkan prefiks ID pelanggan yang beranchor atau nama/alamat pelanggan menggunakan query sisi server yang terbatas. Urutan tetap adalah `customerId` menaik, lalu `_id` menaik. Nama pelanggan tidak unik.

`jenis` memfilter daftar ke kategori layanan: `prabayar` atau `pascabayar` (tidak peka huruf besar/kecil; `semua`/`all`/dilewati berarti tanpa filter). Respons juga membawa `counts` level atas `{ total, prabayar, pascabayar }` yang dihitung atas pencarian `q` yang sama (sebelum filter `jenis`), digunakan oleh tab kategori.

Body tulis pelanggan:

```json
{
  "customerId": "000000000001",
  "name": "Customer name",
  "tariff": null,
  "jenis": null,
  "power": "1.300",
  "powerVa": 1300,
  "address": null,
  "feeder": null
}
```

Aturan:

- `customerId` wajib dan harus berisi tepat 12 digit ASCII; disimpan dan dikembalikan sebagai string.
- `name` wajib, tidak kosong setelah ditrim, dan paling banyak 300 karakter.
- `tariff`, `power` mentah, dan `address` opsional dan nullable, dengan panjang maksimum masing-masing 100, 100, dan 1.000 karakter; tidak ada default tarif yang diterapkan. `powerVa` adalah integer aman nonnegatif.
- `jenis` opsional dan nullable, dibatasi ke `Prabayar` atau `Pascabayar`. Ketika dilewati atau `null`, server menurunkannya dari `tariff` (tarif yang berakhiran `T` adalah `Prabayar`, selain itu `Pascabayar`). Nilai eksplisit menang.
- `feeder` opsional dan nullable, ditrim, dan paling banyak 200 karakter. Ini adalah referensi feeder/penyulang sisi pelanggan yang opsional; tidak digunakan untuk analisis kelistrikan dan tidak lagi ditampilkan sebagai kolom di tabel Data Pelanggan (tetap ada di API dan ekspor).
- Sediakan `power`, `powerVa`, atau keduanya. Jika hanya `power` yang disediakan, server menurunkan `powerVa` menggunakan aturan ribuan Indonesia yang eksplisit. Jika hanya `powerVa` yang disediakan, server menggunakan teks integer kanoniknya untuk `power`. Jika keduanya disediakan dan tidak sama, kembalikan `422 POWER_VALUE_MISMATCH`.
- Nilai daya yang rusak atau ambigu mengembalikan `422 INVALID_POWER_VALUE`; nilainya tidak diganti dengan nol.
- `PUT` adalah penggantian penuh untuk kolom opsional yang dapat ditulis. `tariff`, `power`/`powerVa`, `address`, dan `feeder` yang dilewati akan dikosongkan. Provenance yang sudah ada dipertahankan.
- Alamat pelanggan ditrim dan blok `RT/RW` di akhirnya serta penanda nomor rumah di akhirnya (`NO` + angka) dihapus saat pembuatan, pembaruan, impor, dan migrasi kanonik. Nomor jalan/blok yang tidak diperkenalkan oleh `NO` dipertahankan. CSV/XLSX sumber yang dilindungi tetap tidak berubah; catatan yang sudah ada dibersihkan melalui perintah dry-run/apply eksplisit `migrate:customer-addresses`.

Impor pelanggan menerima kolom `feeder` opsional melalui alias header `penyulang`, `feeder`, `feeder_name`, `kode_penyulang`, dan `id_penyulang`. Ketika file yang diunggah berisi kolom tersebut, nilainya ikut dalam perbandingan pratinjau dan ditulis saat commit. Ketika kolomnya tidak ada, pelanggan yang sudah ada mempertahankan nilai feeder yang tersimpan.

## 10. Tamu dan sinkronisasi Google

### 10.1 Representasi tamu

```json
{
  "id": "66b000000000000000000040",
  "guestName": "Guest name",
  "officerName": "Officer name",
  "phone": "08123456789",
  "customerId": null,
  "purpose": "Visit purpose",
  "timestamp": null,
  "timestampRaw": "value supplied by source",
  "source": "google_form",
  "syncedAt": "2026-11-27T12:00:00.000Z",
  "syncFingerprint": "hexadecimal-sha-256",
  "sourceRecordId": null,
  "hasImage": false,
  "imageCount": 0,
  "images": [],
  "imageStatus": "none",
  "createdAt": "2026-11-27T12:00:00.000Z",
  "updatedAt": "2026-11-27T12:00:00.000Z"
}
```

`timestamp` adalah tanggal kunjungan sumber yang terurai atau `null`; nilainya tidak pernah diganti oleh `syncedAt`. `timestampRaw` mempertahankan teks sumber ketika ada. `sourceRecordId` mempertahankan identifier upstream yang stabil ketika disediakan.

`imageStatus` adalah `none`, `available`, atau `failed` (agregat di seluruh semua foto). `hasImage` melaporkan apakah ada foto tersimpan, `imageCount` adalah jumlah foto tersimpan, dan `images` mencantumkan masing-masing sebagai `{ url, name, mimeType, size }` dengan `url` berupa URL per-index yang relatif dan dilindungi session (`/guests/:id/image/:index`). ID file Drive upstream, token relay, path filesystem, dan detail error upstream tidak pernah dibuka dalam respons API.

### 10.2 Endpoint tamu

| Method | Path | Permintaan | Sukses |
|---|---|---|---|
| `GET` | `/guests` | Paginasi ditambah `q` opsional | `200` daftar tamu berpaginasi |
| `POST` | `/guests/sync` | Objek JSON kosong | `200` ringkasan sinkronisasi |
| `GET` | `/guests/:id/image/:index` | Tidak ada; `admin` atau `superadmin` | `200` byte gambar (`image/jpeg`, `image/png`, atau `image/webp`) |

Ketiga endpoint memerlukan `admin` atau `superadmin`. `q` mencocokkan nama tamu, nama petugas, telepon, maksud, atau ID pelanggan yang tepat. Urutan tetap adalah `timestamp` menurun, lalu `_id` menurun.

Seorang tamu dapat membawa lebih dari satu foto dokumentasi. `GET /guests/:id/image/:index` menyajikan salinan lokal pada `:index` berbasis nol di dalam array `images` tamu yang tersimpan (daftar tamu menampilkan `url` setiap foto). Endpoint ini merespons dengan `Cache-Control: private, no-store`; tamu tanpa foto tersimpan, atau index di luar jangkauan, mengembalikan `404 RESOURCE_NOT_FOUND`. Tidak ada tautan Google Drive atau identifier file yang dikembalikan.

Respons sinkronisasi:

```json
{
  "data": {
    "totalFetched": 0,
    "fetchedCount": 0,
    "insertedCount": 0,
    "duplicateCount": 0,
    "duplicateSkipped": 0,
    "duplicatesInFile": 0,
    "existingDuplicateCount": 0,
    "invalidCount": 0,
    "rejectedCount": 0,
    "invalidRows": [],
    "invalidRowsTruncated": false,
    "imageFetchedCount": 0,
    "imageStoredCount": 0,
    "imageFailedCount": 0,
    "imageSkippedCount": 0,
    "imageDeferredCount": 0,
    "lastSyncTime": "2026-11-27T12:00:00.000Z"
  }
}
```

Nilai nol dan timestamp tersebut hanya mengilustrasikan bentuk respons. `lastSyncTime` mencatat kapan upaya sinkronisasi selesai; itu bukan tanggal kunjungan sumber.

Perilaku sinkronisasi:

1. Browser meminta backend untuk melakukan sinkronisasi; browser tidak pernah menerima URL Apps Script atau kredensialnya. Frontend hanya mengirim `{}`.
2. Backend memanggil URL Apps Script khusus server yang dikonfigurasi dengan kredensial query `GOOGLE_FORM_LIST_TOKEN`, timeout terbatas, batas ukuran respons, dan allowlist redirect/host. Token tidak pernah dikembalikan ke browser.
3. Setiap catatan sumber yang valid menerima fingerprint SHA-256 berversi yang diturunkan dari kolom timestamp kanonik, nama tamu, dan telepon.
4. Catatan baru yang valid di-insert; fingerprint yang sudah ada dilewati sebagai duplikat, sementara nama petugas upstream yang tidak kosong dapat memperbarui kunjungan yang sudah ada tersebut tanpa mengubah fingerprint-nya. Catatan yang tidak valid ditolak dan dihitung.
5. Backend tidak meng-insert tamu fallback statis apa pun.
6. Konfigurasi URL yang hilang mengembalikan `503 DEPENDENCY_UNAVAILABLE`; token daftar yang hilang mengembalikan `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` sebelum permintaan upstream apa pun. Penolakan token upstream mengembalikan `502 UPSTREAM_AUTH_FAILED`, error konfigurasi autentikasi upstream mengembalikan `503 UPSTREAM_AUTH_NOT_CONFIGURED`, payload upstream yang tidak valid mengembalikan `502 UPSTREAM_INVALID_RESPONSE`, dan timeout mengembalikan `504 UPSTREAM_TIMEOUT`.
7. Endpoint ini memiliki batas maksimum request-rate khusus (`429 RATE_LIMITED`) yang cakupan pengguna terautentikasi dan alamat klien tepercaya. Budget default adalah 10 permintaan per 60 detik per bucket dan dapat dikonfigurasi dengan `GUEST_SYNC_RATE_LIMIT_MAX` dan `GUEST_SYNC_RATE_LIMIT_WINDOW_MS`. Setiap upaya terautentikasi dihitung, termasuk upaya yang sukses, dan permintaan yang ditolak tidak pernah mencapai integrasi upstream.
8. Permintaan konkuren digabungkan menjadi satu pengambilan upstream dan upsert basis data yang aktif. Pemanggil pertama dan setiap pemanggil yang menunggu menerima ringkasan `200` yang sama, sehingga lonjakan permintaan tidak dapat menggandakan lalu lintas upstream atau writes duplikat. Koordinasi bersifat lokal-proses; deployment multi-instance memerlukan lock bersama untuk memperluasnya lintas instance.
9. Sinkronisasi yang gagal melepaskan operasi yang aktif; permintaan berikutnya memulai upaya segar dan bukan memutar ulang kegagalan yang di-cache. Kegagalan operasi MongoDB mengembalikan `503 DEPENDENCY_UNAVAILABLE` dan bukan ringkasan sukses palsu.
10. Setiap foto upstream opsional (seorang tamu dapat membawa beberapa) diambil melalui branch relay yang dilindungi token terpisah, divalidasi MIME/signature/ukurannya, dan disimpan sebagai salinan lokal di bawah `storage/uploads/guests`. Foto tidak pernah mengubah `syncFingerprint`, sehingga tamu yang sudah ada menerima foto-fotonya pada sinkronisasi berikutnya tanpa membuat dokumen duplikat, dan foto yang sudah tersimpan (dicocokkan berdasarkan ID file upstream-nya) dilewati dan bukan diambil ulang.
11. `imageFetchedCount` menghitung upaya relay, `imageStoredCount` menghitung foto yang ditulis ke volume persisten, `imageFailedCount` menghitung foto yang tidak dapat disimpan, `imageSkippedCount` menghitung foto yang sudah tersimpan sehingga tidak diambil ulang, dan `imageDeferredCount` menghitung foto yang ditunda karena budget gambar 50-upaya atau 30-detik telah habis.
12. Pengambilan foto yang gagal tidak pernah menghapus catatan tamu. Tamu tetap disimpan dengan `imageStatus: "failed"`, kegagalan dihitung dalam ringkasan, dan sinkronisasi berikutnya mencoba ulang pengunduhannya. Ketika salinan yang tersimpan sebelumnya ada, salinan itu dipertahankan sampai salinan baru berhasil disimpan. Setiap timeout relay dibatasi oleh sisa budget gambar 30 detik, sehingga satu permintaan tidak dapat melampaui jendela keseluruhan itu sebesar timeout per permintaan penuh.

### 10.3 Relay foto tamu

Apps Script upstream mengekspos dua branch pada URL deployment stabil yang sama:

- branch default mengembalikan array JSON level atas dari catatan tamu, termasuk `imageStatus` opsional dan array `images` (satu entri `{ fileId }` per foto yang diunggah), dan memerlukan secret `GOOGLE_FORM_LIST_TOKEN`. Branch daftar mengekstrak ID file tersebut dari jawaban Form tanpa pekerjaan Drive, sehingga volume foto tidak memperlambat permintaan daftar;
- branch `action=image` mengembalikan satu foto ter-enkode base64 untuk `fileId` tertentu dan memerlukan secret independen `GOOGLE_FORM_IMAGE_RELAY_TOKEN`. Backend memanggilnya sekali per foto, sehingga tamu dengan beberapa foto di-relay dan disimpan foto demi foto di bawah budget upaya/waktu bersama. Relay membaca unggahan Form asli secara in-place; tidak ada salinan yang dibuat di Drive.

Token daftar hanya dibaca oleh backend dari `GOOGLE_FORM_LIST_TOKEN` atau `GOOGLE_FORM_LIST_TOKEN_FILE` dan harus cocok dengan Script Property Apps Script yang sesuai. Tepat satu sumber inline/file yang boleh dikonfigurasi. Token harus berisi minimal 32 karakter, startup produksi mewajibkannya, dan harus berbeda dari token relay. Token upstream yang ditolak menghasilkan `502 UPSTREAM_AUTH_FAILED`; script upstream yang autentikasi daftar guest-nya tidak dikonfigurasi menghasilkan `503 UPSTREAM_AUTH_NOT_CONFIGURED`.

Token relay hanya dibaca oleh backend dari `GOOGLE_FORM_IMAGE_RELAY_TOKEN` atau `GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE` dan harus cocok dengan Script Property Apps Script yang sesuai. Tepat satu sumber inline/file yang boleh dikonfigurasi. Ketika dikonfigurasi, token harus berisi minimal 32 karakter dan berbeda dari token daftar; token ini kondisional dan boleh tetap tidak ada ketika relay foto tidak diaktifkan. Ketika token tidak dikonfigurasi, foto tamu tidak dapat diambil: catatan tamu tetap disinkronkan dan ringkasan melaporkan `imageFailedCount`; baris tamu internal mencatat `imageErrorCode: "IMAGE_RELAY_NOT_CONFIGURED"`, tetapi kode internal dan ID file upstream itu tidak dibuka oleh API. Tidak ada token yang dikembalikan oleh API, ditulis ke log, atau dikirim ke browser.

## 11. Impor

### 11.1 Pratinjau: `POST /imports/preview`

**Content type:** `multipart/form-data`.

| Bagian | Tipe | Wajib | Aturan |
|---|---|---|---|
| `file` | file | Ya | Maksimum 25 MiB; CSV atau XLSX; konten dan ekstensi harus sama |
| `kind` | string | Ya | `transformer` atau `customer` |
| `format` | string | Ya | `csv` atau `xlsx` dan harus cocok dengan `file` |
| `encoding` | string | Hanya CSV | `utf-8-sig`, `cp1252`, atau `auto` deterministik; defaultnya adalah `utf-8-sig` untuk CSV trafo dan `cp1252` untuk CSV pelanggan |
| `sheet` | string | Hanya XLSX | Nama worksheet; hanya wajib ketika workbook berisi lebih dari satu worksheet data kandidat |
| `mapping` | String JSON | Tidak | Pemetaan kolom sumber-ke-kanonik yang eksplisit; tidak ada nilai kolom implisit |

Delimiter kanonik v1 adalah titik koma (`;`). Delimiter yang berbeda mengembalikan `422 UNSUPPORTED_DELIMITER` dan bukan ditebak. Parser pratinjau membaca dan membandingkan setiap baris sumber, dengan maksimum 100.000 baris data.

Sukses `201`:

```json
{
  "data": {
    "importJobId": "6d21f936-b8c6-4d16-b8dc-cf6412c4217f",
    "previewToken": "opaque-token-returned-to-the-client",
    "kind": "customer",
    "format": "csv",
    "sourceEncoding": "cp1252",
    "sourceWorksheetName": null,
    "sourceFilename": "customers.csv",
    "sourceSha256": "hexadecimal-sha-256",
    "expiresAt": "2026-11-28T12:00:00.000Z",
    "summary": {
      "totalRows": 68742,
      "validRows": 68742,
      "insertCount": 68742,
      "updateCount": 0,
      "unchangedCount": 0,
      "rejectedCount": 0
    },
    "issueCount": 0,
    "issues": [],
    "issuesTruncated": false
  }
}
```

Jumlah dan timestamp tersebut adalah contoh, bukan pernyataan tentang kondisi saat ini. `totalRows` harus sama dengan `validRows + rejectedCount`, dan `validRows` harus sama dengan `insertCount + updateCount + unchangedCount`.

- `previewToken` mentah dikembalikan sekali dan hanya hash SHA-256-nya yang disimpan.
- Sumber yang telah ditinjau dan laporan diff disimpan di bucket MongoDB GridFS `import_staging` dan direferensikan oleh `ImportJob` yang dipersistenkan.
- Job dan pratinjau kedaluwarsa setelah 24 jam.
- 100 issue pertama dikembalikan inline. Issue lengkap tersedia melalui endpoint issues yang berpaginasi.
- Nilai sumber yang tidak ada tetap null. Jika kolom sumber opsional dilewati, nilai kanonik yang sudah ada dipertahankan; jika kolomnya ada tetapi selnya kosong, nilai yang diimpor secara eksplisit null.
- Setiap baris yang disiapkan diperiksa terhadap batasan kolom kanonik yang sama seperti tulis trafo/pelanggan langsung. Pelanggaran dicatat sebagai issue penolakan per baris dan baris itu tidak pernah di-commit.
- Impor runtime hanya memvalidasi file yang diunggah. Impor tidak membandingkannya dengan populasi sumber kanonik yang dilindungi.

### 11.2 Commit: `POST /imports/commit`

**Content type:** `application/json`.

```json
{
  "importJobId": "6d21f936-b8c6-4d16-b8dc-cf6412c4217f",
  "previewToken": "token-returned-by-preview"
}
```

Server memverifikasi hash token, pemilik terautentikasi, state job, kedaluwarsaan, hash sumber yang distage, dan ringkasan pratinjau yang disetujui. Server kemudian melakukan upsert hanya untuk baris `insert` dan `update` yang valid. Baris yang tidak berubah diperiksa ulang terhadap target yang sudah usang dan dilewati tanpa write. Baris yang ditolak tidak ditulis. Operasi ini tidak pernah menghapus catatan.

Job yang meng-commit menggunakan lease 15 menit yang dapat diperbarui dan ukuran batch basis data 1.000. Setelah lease kedaluwarsa, coba ulang melanjutkan secara idempoten tanpa menduplikasi baris yang sudah diterapkan oleh job yang sama. Target yang berubah setelah pratinjau mengembalikan `409 IMPORT_TARGET_CONFLICT` dan memerlukan pratinjau baru.

Sukses `200`:

```json
{
  "data": {
    "importJobId": "6d21f936-b8c6-4d16-b8dc-cf6412c4217f",
    "status": "committed",
    "committedAt": "2026-11-27T12:00:00.000Z",
    "result": {
      "insertedCount": 0,
      "updatedCount": 0,
      "unchangedCount": 0,
      "rejectedCount": 0,
      "failedCount": 0
    }
  }
}
```

Nilai nol dan timestamp tersebut hanya mengilustrasikan bentuknya. Mengulang commit yang sukses dengan job/token yang sama mengembalikan hasil yang tersimpan dan tidak menerapkan baris dua kali.

Catatan trafo/pelanggan yang ter-commit menerima provenance `source: "operator_import"`, `sourceFile`, `sourceRow`, dan `sourceMetadata.importJobId`.

### 11.3 Endpoint job impor dan issue

| Method | Path | Permintaan | Sukses |
|---|---|---|---|
| `GET` | `/imports/:importJobId` | Tidak ada; pemilik atau `superadmin` | `200` metadata dan status job |
| `GET` | `/imports/:importJobId/rows` | Paginasi | `200` baris yang telah ditinjau dan issue baris secara berpaginasi |
| `GET` | `/imports/:importJobId/issues` | Paginasi dan `code` opsional | `200` issue secara berpaginasi |

Status job impor adalah salah satu dari `previewed`, `committing`, `committed`, `failed`, atau `expired`. Commit tetap terikat pada pemilik asli bahkan ketika `superadmin` membaca job tersebut.

Data issue:

```json
{
  "rowNumber": 12,
  "field": "power",
  "code": "INVALID_POWER_VALUE",
  "message": "Nilai daya harus berupa bilangan VA bulat yang tidak ambigu.",
  "rawValue": "source text",
  "action": "reject"
}
```

`rowNumber` berbasis satu dan menggunakan lokasi catatan fisik dari file sumber. Kontrak melaporkan lokasi sumber tanpa mengubahnya secara diam-diam.

## 12. Registry alias trafo

Alias adalah pemetaan yang disetujui operator untuk nama sumber yang tidak cocok dengan trafo kanonik.

| Method | Path | Permintaan | Sukses |
|---|---|---|---|
| `GET` | `/transformer-aliases` | Paginasi ditambah `q` opsional | `200` daftar alias berpaginasi |
| `POST` | `/transformer-aliases` | JSON `{ "aliasName": string, "transformerId": ObjectId, "reason": string, "sourceVersion"?: string }`; hanya `superadmin` | `201` alias yang dibuat |
| `DELETE` | `/transformer-aliases/:id` | Tidak ada; hanya `superadmin` | `200` `{ "id": "...", "deleted": true }` |

Sistem tidak menghasilkan pemetaan ini. Catatan alias menyimpan `aliasName`, `aliasKey`, `transformerId`, `reason`, `approvedBy`, `approvedAt`, `source`, dan `sourceVersion`. Nama HTML unresolved saat ini tercantum dalam [implementation plan](../implementation-plan.md#45-aturan-pengukuran-dan-alias).

Tulis alias divalidasi secara ketat: hanya `aliasName` (maksimum 200 karakter), `transformerId`, `reason` (maksimum 1.000 karakter), dan `sourceVersion` opsional (maksimum 100 karakter) yang diterima; kolom yang tidak dikenal ditolak dengan envelope `422` kanonik (`UNEXPECTED_FIELD`), dan tipe yang salah ditolak dengan `422` (`VALIDATION_ERROR`). `aliasKey` dimiliki server dan selalu diturunkan dari `aliasName` melalui jalur Unicode full case-folding yang sama. Pencatatan daftar alias menggunakan paginasi terbatas kanonik (`page` dari 1, `pageSize` dari 1 sampai 100) dan batas pencarian 100 karakter kanonik; nilai paginasi atau pencarian yang rusak ditolak dengan `422` dan bukan di-clamp.

## 13. Aturan validasi per sumber daya

| Sumber daya | Wajib | Nullable | Aturan tambahan |
|---|---|---|---|
| Login | `adminId`, `password` | Tidak ada | String tidak kosong dan terbatas; dibatasi rate limit |
| Profil | Setidaknya salah satu dari `fullName`, `email` | Nilai profil boleh null | Kolom tidak dikenal ditolak; sintaks email divalidasi ketika non-null |
| Trafo | `name` | Semua kolom sumber kanonik lainnya | Kunci nama unik; GeoJSON valid; `capacityKva` positif ketika disediakan; pembaruan penggantian penuh |
| Pengukuran | `period`, nilai tegangan dan incoming manual | Nilai tanggal/waktu dan branch | Nilai berhingga nonnegatif; enum periode; trafo/periode unik; tulis penggantian penuh |
| Pelanggan | `customerId`, `name` | `tariff`, `power`, `powerVa`, `address`, `feeder` | ID pelanggan 12 digit; kesepakatan nilai daya; tanpa default tarif/daya; pembaruan penggantian penuh |
| Sinkronisasi tamu | Nama tamu, telepon, dan maksud dari upstream | Nama petugas, ID pelanggan, dan tanggal sumber boleh null | Validasi upstream ketat; tanpa penyisipan placeholder |
| Unggahan gambar | Satu bagian multipart `image` | Tidak ada | Hanya JPEG/PNG/WebP; MIME yang dideklarasikan harus cocok dengan magic bytes; trafo 5 MiB, tamu 5 MiB |
| Impor | `file`, `kind`, `format` | `encoding`, `sheet`, `mapping` | Pemeriksaan ukuran/konten/tipe; validasi baris lengkap; hash sumber |
| Alias | `aliasName`, `transformerId`, `reason` | Tidak ada | Kunci alias unik; trafo target harus ada |

Tidak ada jalur validasi yang boleh memaksakan nilai yang hilang menjadi nol, string kosong, tanggal hari ini, tarif default, kapasitas default, atau catatan eksternal fallback.

## 14. Kode error

| HTTP | Kode | Arti |
|---:|---|---|
| `400` | `MALFORMED_JSON` | JSON body tidak dapat diurai |
| `400` | `MALFORMED_MULTIPART` | Bagian multipart yang wajib hilang atau tidak valid secara struktur |
| `400` | `INVALID_IDENTIFIER` | Identifier MongoDB rusak |
| `400` | `DATABASE_VALIDATION_ERROR` | Validasi Mongoose menolak nilai yang dipersistenkan |
| `400` | `SOURCE_PARSE_ERROR` | Sumber CSV/XLSX tidak dapat diurai sebagai format yang dideklarasikan |
| `401` | `UNAUTHENTICATED` | Session hilang, tidak valid, kedaluwarsa, atau dicabut |
| `401` | `INVALID_CREDENTIALS` | Login gagal; user yang tidak dikenal dan password yang salah tidak dapat dibedakan |
| `403` | `FORBIDDEN` | Pemanggil terautentikasi tidak memiliki izin |
| `403` | `CSRF_FAILED` | Pengikatan cookie/header/session CSRF atau validasi `Origin` gagal |
| `403` | `IMPORT_JOB_OWNER_MISMATCH` | Pemanggil bukan pemilik job impor |
| `404` | `RESOURCE_NOT_FOUND` | Sumber daya tidak ada |
| `404` | `IMPORT_PREVIEW_NOT_FOUND` | Job impor atau token pratinjau tidak ada |
| `405` | `METHOD_NOT_ALLOWED` | Method route tidak didukung |
| `409` | `DUPLICATE_RESOURCE` | Business key sudah ada |
| `409` | `IMPORT_JOB_STATE_CONFLICT` | Job tidak dalam state yang dapat di-commit atau sedang di-lease oleh commit lain |
| `409` | `IMPORT_HASH_MISMATCH` | Hash sumber yang telah ditinjau tidak lagi cocok dengan sumber yang distage |
| `409` | `IMPORT_TARGET_CONFLICT` | Sebuah target berubah atau dibuat setelah pratinjau; diperlukan pratinjau baru |
| `409` | `IMPORT_SOURCE_NOT_FOUND` | Sumber staged yang telah ditinjau tidak tersedia |
| `410` | `IMPORT_PREVIEW_EXPIRED` | Job/pratinjau impor kedaluwarsa |
| `413` | `PAYLOAD_TOO_LARGE` | Permintaan, unggahan, sel, atau arsip melebihi batas |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | Media type file, ekstensi, atau format ekspor tidak didukung |
| `422` | `VALIDATION_ERROR` | Satu atau lebih kolom permintaan atau populasi ekspor gagal validasi |
| `422` | `EXPORT_TOO_LARGE` | File ekspor yang dihasilkan melebihi batas maksimum byte keluaran yang dikonfigurasi |
| `422` | `UNEXPECTED_FIELD` | Permintaan berisi kolom yang tidak didefinisikan oleh endpoint |
| `422` | `INVALID_POWER_VALUE` | Teks/angka daya ambigu atau rusak |
| `422` | `POWER_VALUE_MISMATCH` | Daya mentah dan nilai VA numerik tidak sama |
| `422` | `INVALID_CAPACITY` | Label kapasitas tidak dapat direpresentasikan oleh satu nilai numerik kVA |
| `422` | `CAPACITY_VALUE_MISMATCH` | `capacity` dan `capacityKva` tidak sama |
| `422` | `INVALID_LOCATION` | Lokasi GeoJSON tidak valid |
| `422` | `LOCATION_VALUE_MISMATCH` | `rawCoordinates` dan `location` tidak sama |
| `422` | `UNSUPPORTED_DELIMITER` | Delimiter impor bukan delimiter titik koma kanonik |
| `429` | `RATE_LIMITED` | Rate permintaan login atau sinkronisasi tamu melebihi batas yang dikonfigurasi, atau terlalu banyak ekspor berjalan bersamaan |
| `500` | `INTERNAL_ERROR` | Kegagalan server yang tidak terduga |
| `500` | `IMPORT_COMMIT_INTERRUPTED` | Terjadi kegagalan commit sesaat; baris yang sudah diterapkan aman dan job/token yang sama dapat dicoba ulang |
| `502` | `UPSTREAM_INVALID_RESPONSE` | Branch daftar tamu Google mengembalikan respons yang tidak valid atau tidak sukses |
| `502` | `UPSTREAM_AUTH_FAILED` | Google Apps Script menolak token daftar tamu yang dikonfigurasi |
| `503` | `DEPENDENCY_UNAVAILABLE` | Dependensi runtime atau konfigurasi integrasi yang diperlukan tidak ada |
| `503` | `GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` | Token daftar tamu tidak dikonfigurasi di server; tidak ada permintaan upstream yang dilakukan |
| `503` | `UPSTREAM_AUTH_NOT_CONFIGURED` | Google Apps Script melaporkan bahwa autentikasi daftar tamunya tidak dikonfigurasi |
| `504` | `UPSTREAM_TIMEOUT` | Branch daftar tamu Google tidak merespons sebelum tenggat waktu |
| `500` | `IMAGE_STORAGE_ERROR` | Unggahan avatar langsung atau foto trafo tidak dapat menulis gambar ke volume unggahan persisten |

Dalam sinkronisasi tamu, `IMAGE_STORAGE_ERROR` hanyalah diagnostik baris tamu internal. Sinkronisasi yang melingkupinya biasanya mengembalikan HTTP `200` dan menaikkan `imageFailedCount`; nilainya tidak pernah dikembalikan sebagai envelope error HTTP.

### 14.1 Nilai `imageErrorCode` internal tamu

Nilai-nilai berikut disimpan secara internal di `guest_visits.imageErrorCode`. Nilai-nilai ini **bukan** kode error envelope API HTTP dan tidak pernah dikembalikan oleh daftar tamu, ringkasan sinkronisasi, maupun endpoint gambar. Kegagalan relay per gambar diisolasi dari sinkronisasi daftar tamu: sinkronisasi yang melingkupinya biasanya mengembalikan HTTP `200` dengan ringkasan sukses, `imageFailedCount` untuk gambar yang gagal, atau `imageDeferredCount` untuk gambar yang ditunda oleh budget agregat.

Pemetaan stable Apps Script relay-error adalah:

| `error` respons relay | `imageErrorCode` internal |
|---|---|
| `UNAUTHORIZED` | `IMAGE_RELAY_UNAUTHORIZED` |
| `INVALID_FILE_ID` | `INVALID_IMAGE_REFERENCE` |
| `FILE_NOT_FOUND` | `IMAGE_FILE_NOT_FOUND` |
| `UNSUPPORTED_IMAGE_TYPE` | `IMAGE_RELAY_INVALID_IMAGE` |
| `IMAGE_SIZE_INVALID` | `IMAGE_RELAY_INVALID_IMAGE` |
| `IMAGE_UNAVAILABLE` | `IMAGE_RELAY_ERROR` |
| `IMAGE_RELAY_NOT_CONFIGURED` | `IMAGE_RELAY_NOT_CONFIGURED` |
| Error relay terstruktur apa pun lainnya | `IMAGE_RELAY_ERROR` |

Kondisi gambar yang diamati backend menggunakan namespace internal yang sama:

| Kondisi internal | `imageErrorCode` internal | Efek ringkasan |
|---|---|---|
| Token relay backend hilang | `IMAGE_RELAY_NOT_CONFIGURED` | `imageFailedCount` |
| Identifier file Drive upstream tidak valid | `INVALID_IMAGE_REFERENCE` | `imageFailedCount` |
| Payload relay rusak, terlalu besar, tidak didukung, atau signature-nya tidak cocok | `INVALID_IMAGE_RESPONSE` | `imageFailedCount` |
| Relay tidak terjangkau atau tidak sukses lainnya | `IMAGE_RELAY_ERROR` | `imageFailedCount` |
| Tulis ke volume unggahan lokal gagal | `IMAGE_STORAGE_ERROR` | `imageFailedCount` |
| Timeout per gambar sebelum jendela gambar agregat habis | `IMAGE_RELAY_TIMEOUT` | `imageFailedCount` |
| Budget gambar agregat 50-upaya atau 30-detik habis | `IMAGE_SYNC_DEFERRED` | `imageDeferredCount` |

Nilai internal tersebut hanyalah state diagnostik. Itu bukan envelope error API, dan membukanya ke browser dilarang.

## 15. Ekspor

### 15.1 Kontrak ekspor bersama

| Method | Path | Query | Sukses |
|---|---|---|---|
| `GET` | `/exports/transformers` | `format`, `view`, `period` | Respons file |
| `GET` | `/exports/customers` | `format` | Respons file |
| `GET` | `/exports/guests` | `format` | Respons file |

Semua endpoint ekspor memerlukan `admin` atau `superadmin`.

- `format` adalah `csv` atau `xlsx`; defaultnya `csv`.
- Respons CSV menggunakan `Content-Type: text/csv; charset=utf-8`, dimulai dengan BOM UTF-8, menggunakan delimiter titik koma, dan menggunakan quoting yang kompatibel dengan RFC 4180.
- Respons XLSX menggunakan `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
- `Content-Disposition` menggunakan nama file yang dihasilkan dengan timestamp.
- Populasi maksimum adalah 100.000 baris. Melewatinya gagal dengan `422 VALIDATION_ERROR`; tidak ada file parsial yang dikembalikan.
- Ukuran file yang dihasilkan dibatasi 64 MiB (`67108864` byte, `EXPORT_MAX_BYTES`). Batas jumlah baris saja tidak membatasi byte yang dihasilkan, sehingga batas byte ditegakkan saat file ditulis; melewatinya gagal dengan `422 EXPORT_TOO_LARGE` dan tidak ada file parsial yang dikembalikan.
- Paling banyak `EXPORT_MAX_CONCURRENT` ekspor (default 2) dapat dihasilkan pada saat yang sama. Permintaan di atas batas itu gagal cepat dengan `429 RATE_LIMITED`; permintaan tidak di-antrekan.
- Ekspor dihasilkan ke file sementara yang terbatas dan di-stream ke klien, sehingga payload lengkap tidak pernah di-buffer di memori dan body CSV tidak pernah disalin ke buffer penuh kedua. File sementara dihapus saat transfer berakhir.
- Kegagalan yang terdeteksi setelah header respons dikirim membatalkan transfer; klien tidak pernah menerima file terpotong sebagai ekspor yang sukses.
- Ekspor tidak dipotong secara diam-diam. Populasi kanonik 68.742 pelanggan berada di bawah maksimum dan diekspor secara penuh.
- Sel teks yang dapat diinterpretasikan sebagai formula spreadsheet dinetralkan sesuai kebijakan ekspor. ID bisnis kanonik dan nilai numerik tidak diganti dengan nilai karangan.
- Header ekspor dan log audit tidak menyertakan token session, token CSRF, atau secret yang tidak disamarkan.

### 15.2 Ekspor trafo

`view` menerima `all`/`semua`, `unbalanced`/`pincang`, dan `overloaded`/`overload`; `period` menerima `wbp` dan `lwbp`. Filter menggunakan aturan perhitungan yang sama dengan API trafo.

### 15.3 Ekspor pelanggan

Ekspor pelanggan menyertakan `customerId`, `name`, `tariff`, `power` mentah, `powerVa` integer, `address`, `feeder`, `status`, dan `jenis`. Batas maksimum baris bersama adalah 150.000 (dinaikkan dari 100.000 agar pas untuk populasi prabayar + pascabayar penuh); melewatinya mengembalikan `422` tanpa file parsial.

### 15.4 Ekspor tamu

Ekspor tamu menyertakan nama tamu, nama petugas, telepon, ID pelanggan, maksud, timestamp sumber ketika ada, timestamp sumber mentah, sumber, dan waktu sinkronisasi. Tanggal sumber yang tidak ada tidak diganti dengan waktu sinkronisasi.

## 16. Urutan impor

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as React SPA
    participant API as Import API
    participant Parser as Parser/validator
    participant Job as Repository ImportJob
    participant Stage as Staging GridFS
    participant DB as Koleksi MongoDB kanonik

    Admin->>SPA: Pilih file trafo/pelanggan
    SPA->>API: POST /api/v1/imports/preview dengan file dan opsi sumber
    API->>Parser: Decode, urai, validasi, bandingkan setiap baris
    Parser->>DB: Baca kandidat business key
    DB-->>Parser: Catatan kanonik saat ini
    Parser->>Stage: Simpan sumber dan artefak diff
    Parser->>Job: Persistenkan ringkasan, issue, hash sumber, kedaluwarsaan
    Job-->>API: ID ImportJob dan token pratinjau yang di-hash
    API-->>SPA: 201 ringkasan pratinjau, issue, token sekali pakai
    Admin->>SPA: Tinjau baris insert/update/unchanged/rejected
    SPA->>API: POST /api/v1/imports/commit dengan ID job dan token
    API->>Job: Verifikasi pemilik, token, kedaluwarsaan, status, hash sumber
    Job-->>API: Job yang dapat di-commit
    API->>Parser: Periksa ulang sumber staged dan diff yang disetujui
    API->>DB: Upsert idempoten terbatas dalam batch 1.000
    DB-->>API: Jumlah insert/update/skip
    API->>Job: Persistenkan hasil yang ter-commit
    API-->>SPA: 200 ringkasan commit
```

## 17. Kompatibilitas dan kontrol perubahan

1. Kolom respons opsional yang bersifat aditif tidak memerlukan perubahan versi path; klien harus mengabaikan kolom respons yang tidak dikenal.
2. Menghapus/mengganti nama kolom, mengubah arti enum, mengubah kode status untuk kondisi yang sudah ada, atau mengubah semantik paginasi memerlukan versi API `v2` atau jendela migrasi yang disetujui.
3. Skema kanonik dan kontrak ini berubah dalam review yang sama setiap kali representasi tersimpan atau aturan validasi berubah.
4. Kontrak test mencakup envelope sukses, paginasi, detail validasi, dan perilaku error yang terdokumentasi.