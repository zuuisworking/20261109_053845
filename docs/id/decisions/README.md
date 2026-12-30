# Catatan Keputusan Arsitektur (ADR) — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Architecture Decision Records (ADR) — SIGAP ULP Labuhan](../../decisions/README.md).

Catatan-catatan ini menjelaskan arsitektur normatif yang diimplementasikan di repository. **Diterima (Accepted)** berarti keputusan diimplementasikan sebagai kontrak repository; ini **tidak** berarti migrasi produksi, sinkronisasi eksternal, deployment, atau persetujuan rilis telah berhasil.

Catatan-catatan ini direkonsiliasi terhadap kode backend, frontend, skema, migrasi, dan uji saat ini melalui ekspansi 16 Desember 2026. Baseline historis pra-implementasi tetap ada di [audit Phase 0](../audit/phase-0-audit.md).

| ID ADR | Keputusan | Status | Tanggal asli | Direkonsiliasi |
|---|---|---|---|---|
| [ADR-0001](ADR-0001-react-vite-frontend.md) | Frontend React, Vite, TypeScript, dan Tailwind CSS | Diterima / diimplementasikan | 2026-11-26 | 2026-11-27 |
| [ADR-0002](ADR-0002-modular-backend-express-mongoose.md) | Backend Express/Mongoose modular dengan CommonJS | Diterima / diimplementasikan | 2026-11-26 | 2026-11-27 |
| [ADR-0003](ADR-0003-mongodb-data-modeling.md) | Otoritas data, kanonikasi, dan pemodelan MongoDB | Diterima / diimplementasikan | 2026-11-26 | 2026-11-27 |
| [ADR-0004](ADR-0004-leaflet-openstreetmap-migration.md) | Leaflet/OpenStreetMap dengan GeoJSON kanonik | Diterima / diimplementasikan | 2026-11-26 | 2026-11-27 |
| [ADR-0005](ADR-0005-secure-cookie-session-auth.md) | Session opaque yang dapat dicabut dan CSRF terikat session | Diterima / diimplementasikan | 2026-11-26 | 2026-11-27 |
| [ADR-0006](ADR-0006-import-preview-and-upsert.md) | Preview impor persisten dan upsert tervalidasi | Diterima / diimplementasikan | 2026-11-26 | 2026-11-27 |
| [ADR-0007](ADR-0007-google-form-sync-integration.md) | Sinkronisasi tamu Google server-only dengan idempotensi fingerprint | Diterima / diimplementasikan; kontrak eksternal terbuka | 2026-11-26 | 2026-12-16 |
| [ADR-0008](ADR-0008-docker-compose-vps-deployment.md) | Deployment VPS Docker-host terkontainerisasi | Diterima / artefak diimplementasikan; bukti runtime terbuka | 2026-11-26 | 2026-12-16 |

## Siklus hidup keputusan

| Status | Arti |
|---|---|
| Diajukan (Proposed) | Keputusan masih didiskusikan dan belum memiliki gate yang diimplementasikan |
| Diterima (Accepted) | Keputusan diimplementasikan sebagai kontrak repository; rilis produksi masih bisa terblokir |
| Digantikan (Superseded) | Keputusan digantikan oleh ADR lain yang dicatat dalam keputusan yang menggantikan |
| Ditolak (Rejected) | Alternatif tidak dipilih; alasannya dicatat dalam ADR terkait |

Perubahan keputusan yang material memerlukan ADR baru atau status `Superseded` eksplisit, bukan perubahan prose yang tidak terdokumentasi.