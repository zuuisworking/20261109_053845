# ADR-0004: Peta Leaflet dan OpenStreetMap dengan GeoJSON Kanonik

> Terjemahan bahasa Indonesia dari [ADR-0004: Leaflet and OpenStreetMap Map with Canonical GeoJSON](../../decisions/ADR-0004-leaflet-openstreetmap-migration.md).

## Status

Diterima — diimplementasikan di repository dan direkonsiliasi pada 27 November 2026. Bukti tile/performance operasional tetap menjadi perhatian rilis.

## Tanggal

Awalnya 2026-11-26; rekonsiliasi implementasi 2026-11-27.

## Konteks

Aplikasi statis asli menggunakan iframe Google My Maps, yang tidak dapat mencerminkan edit trafo kanonik atau analisis pengukuran. Frontend statis juga berisi implementasi Leaflet yang memberikan baseline interaksi.

Sumber koordinat yang disediakan menggunakan representasi yang berbeda:

- CSV trafo kanonik menggunakan WKT `POINT (longitude latitude)`;
- HTML statis menggunakan representasi koordinat lintang-first;
- GeoJSON dan index `2dsphere` MongoDB memerlukan `[longitude, latitude]`.

Envelope koordinat kanonik yang diaudit adalah bujur `98.631590–98.731016` dan lintang `3.639622–3.735425`.

## Keputusan

1. Gunakan komponen Leaflet dengan tile OpenStreetMap.
2. Ambil data peta backend dari `GET /api/v1/transformers/map-points` dan konsumsi ringkasan GeoJSON setara dari dashboard.
3. Simpan dan keluarkan koordinat sebagai `[longitude, latitude]`. Adapter CSV kanonik tidak boleh membaliknya; hanya adapter khusus HTML yang mengonversi representasi lintang-first HTML.
4. Validasi bujur/lintang sebagai nilai finite dalam rentang global validnya dan laporkan nilai di luar envelope kanonik yang diaudit untuk ditinjau. Jangan clamp atau diam-diam menukarnya.
5. Render marker hanya untuk trafo dengan lokasi valid. Koordinat yang hilang/tidak valid tidak menghasilkan marker; sistem tidak geocode alamat atau mengarang posisi.
6. Simpan koordinat sumber mentah di `rawCoordinates` untuk audit.
7. Tampilkan nama trafo, feeder, kapasitas, dan status analisis yang tersedia di popup dan sediakan aksi detail. Kolom yang hilang tetap null alih-alih menerima data default.
8. Tampilkan atribusi OpenStreetMap.
9. Gunakan koleksi trafo backend yang sama untuk view peta dan tabel.
10. Ukur perilaku peta dengan populasi target 1,238 trafo kanonik. Clustering marker atau pemfilteran viewport boleh mengoptimalkan rendering, tetapi catatan tidak boleh diam-diam dihilangkan dari jumlah atau ekspor.

```mermaid
flowchart LR
    A["CSV trafo kanonik\nbujur-first"] --> B["Parser WKT strict"]
    B --> C["GeoJSON Point\n[longitude latitude]"]
    C --> D["MongoDB 2dsphere"]
    D --> E["FeatureCollection backend"]
    E --> F["Marker Leaflet"]
```

## Konsekuensi

### Positif

- Marker peta mengikuti perubahan database kanonik alih-alih peta eksternal yang dipelihara manual.
- Urutan GeoJSON konsisten di seluruh penyimpanan, API, dan rendering.
- Koordinat tidak valid/hilang terlihat sebagai masalah kualitas data alih-alih lokasi palsu.
- Peta nanti dapat menggunakan layanan tile internal/kustom yang disetujui tanpa mengubah data trafo.

### Negatif dan operasional

- Ketersediaan dan kebijakan penggunaan tile OpenStreetMap adalah dependensi operasional.
- Klien menangani kegagalan tile/jaringan tanpa menampilkan marker karangan.
- Populasi target 1,238 titik memerlukan performance rendering terukur dan mungkin clustering.
- Konversi koordinat HTML historis tetap menjadi perhatian migrasi yang dapat diaudit.

## Alternatif yang dipertimbangkan dan ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Mempertahankan iframe Google My Maps sebagai kanonik | Tidak dapat bereaksi terhadap perubahan trafo/pengukuran kanonik. |
| Menggunakan tile/API berbayar Google Maps | Menambah requirement kredensial/biaya/ketersediaan tanpa kebutuhan saat ini. |
| Menyimpan lintang terlebih dahulu untuk konsistensi dengan HTML | Melanggar urutan GeoJSON/MongoDB dan kebenaran CSV kanonik. |
| Geocode alamat yang hilang | Menambah sumber eksternal dan dapat mengarang posisi. |
| Clamp koordinat di luar rentang | Menyembunyikan error sumber dan merusak nilai sumber. |
| Menghasilkan catatan khusus peta terpisah | Menciptakan otoritas trafo kedua. |

## Dokumen terkait

- [Skema yang diimplementasikan](../database/schema.md#6-transformers)
- [Kontrak API](../api/overview.md#7-trafo-dan-gis)
- [Arsitektur frontend](../architecture/frontend.md#9-perilaku-leaflet-dan-geojson)
- [ADR-0003](ADR-0003-mongodb-data-modeling.md)