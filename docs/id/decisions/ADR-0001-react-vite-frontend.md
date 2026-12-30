# ADR-0001: Frontend React, Vite, TypeScript, dan Tailwind CSS

> Terjemahan bahasa Indonesia dari [ADR-0001: React, Vite, TypeScript, and Tailwind CSS Frontend](../../decisions/ADR-0001-react-vite-frontend.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 27 November 2026. Rilis produksi tetap mengikuti gate dalam [rencana implementasi](../implementation-plan.md).

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27.

## Konteks

`SIGAP ULP LABUHAN.html` yang disediakan adalah aplikasi single-file dengan Tailwind inline, aset CDN, mutasi DOM manual, dan data simulasi sisi klien. Sistem operasional memerlukan aplikasi browser modular yang dapat mengonsumsi API yang diamankan, mempertahankan identitas PLN, dan dapat diuji tanpa menjadikan state browser sebagai otoritas data kedua.

## Keputusan

1. Gunakan React di `frontend/`, dengan repository saat ini dipatok ke React 19.
2. Gunakan Vite 8 untuk pengembangan dan build produksi.
3. Gunakan TypeScript 7 dengan strict type checking dan impor relatif.
4. Konfigurasikan Tailwind CSS 4 secara lokal dengan palet PLN: `plnBlue (#00A2E9)`, `plnDark (#005b82)`, `plnTeal (#00B4CB)`, `plnYellow (#FFF000)`, dan `plnRed (#ED1C24)`.
5. Pertahankan Plus Jakarta Sans dan aset visual PLN yang disediakan.
6. Organisasikan aplikasi berdasarkan tanggung jawab: `components/ui`, `components/tables`, `components/modals`, `components/layout`, `features/`, `context/`, `hooks/`, `services/`, dan `types/`.
7. Gunakan satu API client bertipe dan satu modul normalisasi kontrak. Komponen tidak membangun URL backend atau bentuk respons mentah.
8. Gunakan Leaflet/OpenStreetMap untuk peta trafo kanonik.
9. Simpan master data kanonik di view state yang didukung API alih-alih `localStorage`/`sessionStorage`; session/CSRF tetap cookie yang dikendalikan server.
10. Gunakan Vitest/React Testing Library untuk uji unit/komponen dan Playwright untuk bukti end-to-end/visual.

## Konsekuensi

### Positif

- TypeScript memeriksa batas API/resource sebelum runtime.
- View domain tetap dapat dipisahkan dan diuji.
- Identitas dan alur kerja yang disediakan dapat dikembangkan tanpa mempertahankan jalur data simulasi monolit.
- Output build dapat direproduksi dari manifest/lockfile frontend yang di-check-in.

### Negatif dan operasional

- React 19/Vite 8/TypeScript 7 memerlukan peninjauan dependensi dan konfigurasi yang disengaja.
- Frontend harus mendukung envelope kanonik backend `{data, meta?, counts?}` sekaligus normalisasi defensif untuk payload berbentuk legacy.
- Pelestarian visual hanya diterima melalui bukti screenshot/e2e state yang didukung, bukan klaim identitas pixel tanpa syarat.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Mempertahankan aplikasi HTML single-file | Tidak dapat memberikan batas API/keamanan yang diperlukan atau uji yang dapat dipelihara. |
| Menggunakan framework komponen yang berbeda | Menambah biaya migrasi tanpa kebutuhan yang terbukti. |
| Mengadopsi Next.js/SSR | Menambah kompleksitas server-runtime yang tidak diperlukan untuk aplikasi browser/API saat ini. |
| Mem-persist catatan kanonik di penyimpanan browser | Menciptakan otoritas kedua yang basi/berdivergen dan meningkatkan eksposur PII. |
| Membangun titik peta di klien dari data yang tidak tervalidasi | Berisiko kesalahan urutan koordinat dan posisi peta palsu. |

## Dokumen terkait

- [Arsitektur frontend](../architecture/frontend.md)
- [Kontrak API](../api/overview.md)
- [ADR-0004](ADR-0004-leaflet-openstreetmap-migration.md)