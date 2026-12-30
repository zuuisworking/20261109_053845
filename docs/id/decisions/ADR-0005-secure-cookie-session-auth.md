# ADR-0005: Session Opaque yang Dapat Dicabut dan CSRF Terikat Session

> Terjemahan bahasa Indonesia dari [ADR-0005: Revocable Opaque Sessions and Session-Bound CSRF](../../decisions/ADR-0005-secure-cookie-session-auth.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 27 November 2026. Konfigurasi produksi dan deployment operasional tetap menjadi gate rilis.

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27.

## Konteks

Baseline Phase 0 menggunakan cookie JWT stateless. Token stateless tidak dapat dicabut secara terpusat ketika akun dinonaktifkan atau password berubah. Audit juga menemukan penegakan CSRF/origin yang hilang, CORS credentialed yang permisif, risiko fallback secret yang dapat diprediksi, dan kredensial administrator default yang di-seed.

SIGAP adalah aplikasi browser yang terekspos melalui HTTP(S). Autentikasi karena itu memerlukan cookie yang aman untuk browser, pencabutan sisi server, kontrol origin eksplisit, dan penyediaan administrator terkontrol.

## Keputusan

### 1. Kredensial dan penyediaan administrator

1. Login menggunakan ID dan password administrator.
2. Password hanya disimpan sebagai hash bcrypt dengan work factor 10.
3. Tidak ada alur registrasi publik.
4. Administrator pertama disediakan melalui CLI sisi server terkontrol dengan input eksplisit. Tidak ada username/password/email default atau secret fallback yang dapat digunakan yang disertakan.
5. Pembuatan administrator tambahan memerlukan `superadmin` yang terautentikasi melalui `POST /api/v1/auth/register-admin`.
6. Perubahan password, username, profil, dan avatar adalah endpoint terautentikasi terpisah.

### 2. Session opaque sisi server

```mermaid
sequenceDiagram
    autonumber
    participant Browser as Browser
    participant API as API Auth
    participant DB as MongoDB session/user

    Browser->>API: POST /auth/login dengan adminId/password dan Origin yang diizinkan
    API->>DB: Baca user aktif dan verifikasi hash bcrypt
    DB-->>API: Catatan user
    API->>API: Buat token session opaque acak dan token CSRF
    API->>DB: Insert hash token HMAC, hash CSRF SHA-256, user, kedaluwarsa
    API-->>Browser: Cookie session HttpOnly + cookie CSRF terbaca + envelope user
    Browser->>API: Permintaan dilindungi + cookie session + X-CSRF-Token + Origin
    API->>DB: Cari session berdasarkan hash token HMAC
    DB-->>API: Catatan session
    API->>API: Periksa pencabutan/kedaluwarsa, hash CSRF, Origin tepat
    API-->>Browser: Respons terotorisasi
    Browser->>API: Logout atau ganti password
    API->>DB: Cabut session
```

1. Buat token session opaque acak 32 byte.
2. Kirim token session mentah hanya di cookie `sigap_session`.
3. Hanya simpan hash HMAC-SHA-256-nya, dikunci dengan `SESSION_SECRET`, di `sessions`; jangan pernah menyimpan atau log token mentah.
4. Atribut cookie adalah `HttpOnly`, `SameSite=Lax`, `Path=/`, dan `Secure` di produksi.
5. Gunakan umur absolut default delapan jam, dapat dikonfigur dari 1–168 jam. `lastUsedAt` tidak memperpanjang kedaluwarsa absolut.
6. Server memeriksa kedaluwarsa dan pencabutan pada setiap permintaan dilindungi. Pembersihan TTL MongoDB bersifat asinkron dan bukan pemeriksaan otorisasi.
7. Logout mencabut session saat ini. Perubahan password, dinonaktifkannya akun, dan aksi administratif eksplisit mencabut session yang terdampak dan memerlukan reautentikasi di mana ditentukan.
8. Identifier dan hash session tidak dikembalikan oleh respons API.
9. Model session tidak menyimpan alamat IP mentah, teks user-agent, hash IP, atau hash user-agent.

### 3. CSRF terikat session dan penegakan origin

1. Buat token CSRF acak independen 32 byte untuk setiap session dengan sumber yang aman secara kriptografis. Token ini tidak diturunkan dari token session, user, atau secret deployment.
2. Hanya simpan hash SHA-256-nya di catatan session.
3. Atur token di cookie same-origin `sigap_csrf` yang dapat dibaca SPA untuk mengisi `X-CSRF-Token`. Cookie ini tidak `HttpOnly`, menggunakan `SameSite=Lax`, `Path=/`, `Secure` produksi, dan umur session.
4. Untuk `POST`, `PUT`, `PATCH`, dan `DELETE`, perlukan:
   - cookie session yang valid;
   - `X-CSRF-Token` yang sama dengan cookie CSRF, dibandingkan dalam constant time;
   - catatan session yang hash CSRF-nya cocok; dan
   - nilai `Origin` terkonfigurasi yang tepat.
5. Origin yang hilang, `null`, rusak, dan tidak terdaftar ditolak.
6. `SameSite=Lax` adalah defense in depth, bukan pengganti pemeriksaan CSRF/origin.
7. CORS credentialed hanya mengizinkan origin frontend eksplisit yang terkonfigurasi (`CLIENT_URL` ditambah `CLIENT_URLS` opsional). Refleksi origin sembarang dilarang.
8. Login memerlukan origin yang diizinkan tetapi tidak memiliki token CSRF pra-session.
9. Tidak ada token mentah yang dikembalikan dalam JSON, dan kedua cookie dibersihkan ketika session dicabut atau menjadi tidak valid.

### 4. Error aman, limit, dan konfigurasi

- Login tidak valid mengembalikan `401 INVALID_CREDENTIALS` generik yang sama baik administrator tidak dikenal, tidak aktif, atau password salah.
- Login memiliki rate limit.
- Kredensial password/session/CSRF/Google tidak pernah muncul di log, detail error, atau trace query database.
- Startup produksi gagal secara fail-closed ketika nilai secret/konfigurasi yang diperlukan hilang atau berisi placeholder yang diketahui.
- `SESSION_SECRET` dibaca dari environment atau file secret, bukan fallback yang di-commit.

## Konsekuensi

### Positif

- Logout, perubahan password, dan dinonaktifkannya akun mencabut akses segera di server.
- Session database tidak dapat mengautentikasi token mentah yang tidak disimpan.
- Proteksi CSRF mengikat permintaan browser ke session terautentikasi dan origin deployment yang terkonfigurasi.
- CORS tidak dapat diperluas oleh origin yang disediakan permintaan.
- Audit trail dapat mencatat pembuatan/pencabutan session tanpa mengekspos token mentah.

### Negatif dan operasional

- Autentikasi dan logout bergantung pada ketersediaan MongoDB.
- Pembersihan session memerlukan index TTL dan jalur pencabutan operasional.
- Browser harus melampirkan kredensial, membaca cookie CSRF, dan mengirim header CSRF pada permintaan yang tidak aman.
- Kedaluwarsa absolut delapan jam memerlukan user reautentikasi bahkan jika aktivitas berlanjut.
- Database yang hilang atau session store yang tidak valid membuat akses dilindungi gagal secara fail-closed.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Session JWT stateless | Tidak dapat dicabut secara terpusat tanpa membuat ulang status session sisi server. |
| JWT di `localStorage` | Meningkatkan eksposur token melalui XSS. |
| Cookie bertanda/enkripsi mandiri saja | Isinya tetap dapat di-replay hingga kedaluwarsa; pencabutan tidak segera. |
| Cookie `SameSite` tanpa token CSRF | Tidak mengikat permintaan ke session sisi server. |
| Token CSRF tanpa validasi `Origin` | Membiarkan kesalahan origin deployment tanpa penyelesaian. |
| Merefleksikan setiap origin permintaan dalam CORS credentialed | Mengalahkan batas same-origin browser. |
| Hash token session SHA-256 polos | Secret deployment memberikan batas HMAC berkunci dan menghindari digest tanpa kunci dari bearer token. |
| Menyertakan password administrator default | Menciptakan kredensial yang diketahui dan dapat digunakan. |
| Menyertakan fallback session-secret yang dapat diprediksi | Memungkinkan manipulasi token pada deployment dengan konfigurasi yang hilang. |

## Dokumen terkait

- [Skema yang diimplementasikan](../database/schema.md#5-sessions)
- [Kontrak API](../api/overview.md#4-autentikasi-session-csrf-dan-cors)
- [Arsitektur backend](../architecture/backend.md#5-autentikasi-dan-keamanan-permintaan)
- [Audit Phase 0](../audit/phase-0-audit.md)