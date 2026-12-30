# Realita deployment — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Deployment reality — SIGAP ULP Labuhan](../../operations/deployment-reality.md).

Dokumen ini menjelaskan topologi dan endpoint yang benar-benar diimplementasikan
oleh repositori ini. Ia adalah referensi untuk gate rilis; ketika ia
berbeda dari desain target, desain target itu tidak diklaim ada.

## 1. Jalur permintaan

```mermaid
flowchart LR
    Browser["Browser"] -->|"HTTPS 443"| Caddy["kontainer caddy\nTLS termination, ACME"]
    Caddy -->|"HTTP 8080\nsemua path"| Nginx["kontainer frontend\nnginx-unprivileged:8080"]
    Nginx -->|"/healthz"| NginxSelf["jawaban lokal nginx"]
    Nginx -->|"/api/* -> backend:5000"| Backend["kontainer backend\nNode.js 22"]
    Backend -->|"protokol MongoDB\nhanya jaringan internal"| Mongo[("kontainer mongo\ntanpa port published")]
```

Fakta yang mengikuti dari file-file di repositori ini:

| Fakta | Sumber |
|---|---|
| Caddy melakukan TLS termination dan meneruskan setiap path ke kontainer frontend | `deploy/Caddyfile` |
| Kontainer frontend menyajikan aset statis dan mem-proxy `/api/` ke `backend:5000` | `frontend/nginx.conf` |
| Prefiks API publik adalah `/api/v1`; klien browser menggunakan prefiks relatif `/api/v1` | `backend/src/app.js`, `frontend/src/services/api.ts` |
| MongoDB tidak memiliki port yang dipublikasikan dan hanya dapat dijangkau di jaringan internal `data` | `deploy/docker-compose.prod.yml` |
| Hanya Caddy yang mempublikasikan port (80 dan 443) | `deploy/docker-compose.prod.yml` |

### 1.1 Inventaris endpoint

| Endpoint | Diimplementasikan oleh | Tujuan | Digunakan oleh |
|---|---|---|---|
| `GET /healthz` | Nginx frontend | Liveness lapisan statis; menjawab `ok` tanpa menyentuh API | Active health check Caddy, health check kontainer, smoke check statis |
| `GET /api/health` | Express backend | Liveness backend; tidak memeriksa MongoDB | diagnostik operator |
| `GET /api/ready` | Express backend | Readiness backend; mengembalikan `503` selama MongoDB belum terhubung | health check kontainer backend, **deployment smoke check** |
| `GET /api/v1/*` | Express backend | Kontrak REST yang terdokumentasi | klien browser |

**Deployment smoke check harus menggunakan `/api/ready`, bukan `/healthz`
saja.** `/healthz` hanya membuktikan bahwa kontainer Nginx menjawab; ia tidak
membuktikan bahwa proses backend berjalan atau bahwa MongoDB dapat
dijangkau. Workflow deployment karenanya memeriksa keduanya, dan memperlakukan
`/api/ready` sebagai sinyal rilis.

Kontainer Caddy memiliki health check sendiri terhadap listener loopback-only
(`http://127.0.0.1:8081/healthz`) yang tidak pernah mem-proxy traffic
aplikasi.

## 2. Urutan start kontainer

```mermaid
flowchart TD
    Mongo["mongo\nhealthcheck: ping identitas app"] -->|service_healthy| Backend["backend\nhealthcheck: /api/ready"]
    Backend -->|service_healthy| Frontend["frontend\nhealthcheck: /healthz"]
    Frontend -->|service_healthy| Caddy["caddy\nhealthcheck: loopback /healthz"]
```

Semua kondisi `depends_on` di `deploy/docker-compose.prod.yml` menggunakan
`service_healthy`. Kontainer Caddy menunggu frontend yang healthy, dan
frontend menunggu backend yang healthy.

## 3. Image dan konfigurasi

| Item | Cara di-pin |
|---|---|
| Image backend | `ghcr.io/<owner>/<repository>/backend@sha256:<64 hex>` |
| Image frontend | `ghcr.io/<owner>/<repository>/frontend@sha256:<64 hex>` |
| Image MongoDB | `docker.io/library/mongo@sha256:<64 hex>` |
| Image Caddy | `docker.io/library/caddy@sha256:<64 hex>` |
| Base image backend | `node:22.13.0-bookworm-slim@sha256:<64 hex>` di `backend/Dockerfile` |
| Base image frontend | `node:22.13.0-alpine@sha256:<64 hex>` dan `nginxinc/nginx-unprivileged:1.27-alpine@sha256:<64 hex>` di `frontend/Dockerfile` |

File compose menolak untuk start ketika sebuah image variable hilang, dan
validator rilis menolak untuk melanjutkan ketika sebuah referensi bukan
digest persis di repository yang diharapkan. Tag mutable seperti `:latest`
ditolak.

## 4. Yang tidak dicakup di sini

- Skema database, kontrak API, dan dokumen requirement bukan artefak
  deployment; semuanya dijelaskan di `docs/api`, `docs/database`, dan
  `docs/requirements`.
- `.temp/sigap/` tidak pernah di-mount, disalin, atau dimodifikasi oleh
  artefak deployment mana pun di repositori ini.
- Environment GitHub remote, rulesets, branch protection, dan firewall host
  adalah eksternal; lihat [Checklist persiapan operator](operator-setup-checklist.md).