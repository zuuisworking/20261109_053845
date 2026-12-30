# Ikhtisar Persyaratan — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Requirements Overview — SIGAP ULP Labuhan](../../requirements/overview.md).

Sistem Informasi Geografis & Analisis Pembebanan Trafo (SIGAP) ULP Labuhan adalah aplikasi web untuk operasi distribusi PLN: manajemen aset trafo, analisis beban listrik, visualisasi GIS, data induk pelanggan, catatan tamu, impor/ekspor terkontrol, dan sinkronisasi tamu Google secara backend-only.

## 1. Masalah bisnis

1. **Keandalan distribusi:** Trafo dengan pembebanan lebih (overload) di atas 80% atau ketidakseimbangan arus fasa di atas 10% memerlukan perhatian operator karena pembebanan abnormal yang berkelanjutan dapat menaikkan suhu, menurunkan mutu isolasi, dan menyebabkan trip atau pemadaman.
2. **Data statis yang terputus:** Aplikasi HTML monolitik awal menggunakan data simulasi sisi klien dan peta statis serta tidak dapat melayani 1,238 data induk trafo dan 68,742 pelanggan dengan aman.
3. **Data lapangan yang terfragmentasi:** Data induk trafo, pengukuran WBP/LWBP, catatan tamu DIL, dan buku tamu resmi membutuhkan satu backend kanonik dengan provenance yang eksplisit.
4. **Kepercayaan produksi:** Pencabutan sesi, penegakan CSRF/origin, diff impor yang lengkap, ekspor yang terbatas (bounded), dan integrasi eksternal fail-closed diperlukan sebelum penggunaan produksi.

## 2. Pengguna dan tanggung jawab

```mermaid
flowchart TD
    Staff["Staff Teknik dan Operasi"] -->|"Input pengukuran; tinjau anomali"| SPA["SIGAP React SPA"]
    Admin["Administrator / Superadmin"] -->|"Kelola akun, impor, ekspor, sinkron tamu"| SPA
    Manager["Manajer ULP"] -->|"Pantau dashboard dan sebaran GIS"| SPA
    SPA -->|"REST /api/v1 dengan session dan CSRF"| API["Backend Express"]
    API -->|"Mongoose"| Mongo[("MongoDB canonical")]
    Visitor["Pengunjung"] -->|"Isi form resmi"| GAS["Google Apps Script"]
    GAS -->|"Server-only bounded fetch"| API
```

Peran ditegakkan oleh backend. SPA bukan batas keamanan, dan browser tidak pernah menerima endpoint Google, URI MongoDB, raw session token, maupun secret server.

## 3. Otoritas sumber

| Sumber | Makna kanonik |
|---|---|
| CSV Trafo | 1,238 catatan induk trafo kanonik |
| CSV Pelanggan | 68,742 catatan pelanggan kanonik; kompatibel CP1252 |
| XLSX Pelanggan | Representasi ekuivalen dari populasi pelanggan yang sama; cross-check baris per baris |
| HTML statis | Referensi UI plus 53 nama trafo yang berisi 106 objek periode |
| API runtime | Status kanonik setelah migrasi/impor/tulisan operator yang disetujui |

Sumber pengukuran HTML merekonsiliasi 46 nama, menghasilkan 92 catatan periode yang eligible. Tujuh nama tetap unresolved, menghasilkan 14 catatan periode unresolved, sampai alias operator eksplisit disetujui.

## 4. Kumpulan kontrak

- [Persyaratan fungsional](functional-requirements.md)
- [Persyaratan non-fungsional](non-functional-requirements.md)
- [Kamus data kanonik](data-dictionary.md)
- [Kontrak REST API](../api/overview.md)
- [Skema database yang diimplementasikan](../database/schema.md)
- [Strategi migrasi](../database/migration.md)
- [Strategi pengujian](../testing/strategy.md)

## 5. Batas rilis saat ini

Repository ini mengimplementasikan kontrak aplikasi dan memiliki bukti test/gate tingkat repository. Status rilis tetap **NO-GO** sampai migrasi yang menargetkan produksi di-rehearse dan disetujui, tujuh nama unresolved diselesaikan atau dieksplisitkan di luar cakupan, kontrak Google Apps Script yang sebenarnya disetujui, dan gate deployment/backup/security ditutup.