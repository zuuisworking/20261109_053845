# SIGAP ULP Labuhan

SIGAP ULP Labuhan is a web application for transformer asset management, Leaflet/OpenStreetMap visualization, electrical load analysis, customer master data, guest records, controlled imports/exports, and backend-only Google guest synchronization.

> **Release status: NO-GO.** The repository implementation and evidence do not constitute production approval. Production-target migration rehearsal/approval and the seven unresolved HTML-name aliases remain mandatory blockers. The canonical Apps Script source, separate list/relay token contract, narrow Google redirect policy, and private guest-photo relay design are implemented in the repository, but the currently published Apps Script version is still older and unauthenticated. Operator approval, Script Property provisioning, publishing a protected deployment, and proving the real Google account's private Drive/photo path remain open. Production topology/configuration, MongoDB backup/restore rehearsal, a separate approved `uploads_data` image-volume backup/restore/retention plan, and production image scan/publication/deployment gates also remain open.

## Architecture

```mermaid
flowchart LR
    Browser["React + TypeScript SPA"] -->|"HTTPS /api/v1\nsession + CSRF"| API["Node.js + Express API"]
    API -->|"Mongoose"| Mongo[("MongoDB")]
    Browser -->|"Map tiles"| OSM["OpenStreetMap"]
    API -->|"Server-only bounded HTTPS fetch"| GAS["Google Apps Script"]
    GAS -->|"Designed private-folder copy"| Drive[("Google Drive folder")]
    API -->|"Token-protected photo relay"| GAS
    API -->|"Avatar, transformer, and guest photos"| Storage[("Persistent upload volume")]
    API -->|"GridFS staged source/diff"| Stage[("import_staging")]
```

- **Frontend:** React 19, Vite 8, TypeScript 7, Tailwind CSS 4, Leaflet/OpenStreetMap
- **Backend:** Node.js `>=22.13.0`, CommonJS, Express 5, Mongoose 9, AJV
- **Database:** MongoDB with server-side opaque sessions, GeoJSON transformer locations, unique canonical keys, and TTL import/session records
- **Deployment:** Docker Compose topology with persistent MongoDB/upload volumes and an Nginx-served frontend

The Google endpoint, MongoDB URI, raw session token, and server secrets are not exposed to the browser.

## Source-of-truth rules

The supplied `.temp/sigap/` directory is protected, read-only ground truth:

- The transformer CSV is canonical for **1,238 transformer masters**.
- The customer CSV is canonical for **68,742 customers** and is CP1252-compatible; the XLSX is an equivalent row-for-row cross-check.
- The static HTML is the UI reference and contains **53 transformer names with 106 period objects**.
- **46 names reconcile to 92 eligible period records.** The other **7 names produce 14 unresolved period records** and require an explicit operator alias; they are never guessed.
- Missing values and measurement dates remain null; migrations never fabricate them.

See the [Phase 0 audit](docs/audit/phase-0-audit.md) for the historical baseline, the [implemented schema](docs/database/schema.md) for the canonical data contract, and the [migration guide](docs/database/migration.md) for reconciliation and rollback rules.

## Canonical API and identity rules

- Success bodies use `{data: ...}`; lists use top-level `meta`; transformer/anomaly lists also use top-level `counts`; errors use `{error: {code, message, details?}}`.
- Every response includes `X-Request-ID`.
- Sessions use an opaque 32-byte token stored as an HMAC-SHA-256 hash keyed by `SESSION_SECRET`; unsafe methods also require an independent session-bound CSRF token and an allowed `Origin`.
- Transformer display names are trim + Unicode NFC; `nameKey` is NFC + trim + lowercase and uniquely indexed.
- Transformer identity migration uses `npm run migrate:transformer-name-keys` (dry-run by default; `--apply` and `--report` supported).
- Startup fails closed with `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED` for missing/mismatched keys and `TRANSFORMER_IDENTITY_DUPLICATE_KEYS` for duplicate canonical keys.

The exact endpoint contract is in [docs/api/overview.md](docs/api/overview.md).

## Operator-facing features

- **Separate pages:** `Data Pelanggan` owns customer CRUD, search, pagination,
  import, and export. `Daftar Tamu` is read-only and receives its data from the
  Google Form through the manual backend synchronization.
- **Customer categories:** `Data Pelanggan` has `Semua / Prabayar / Pascabayar`
  tabs (teal/indigo badges). Each customer carries a `jenis` category derived
  from the tariff (a `T` suffix means token/Prabayar) or set explicitly, and the
  pascabayar population is imported from `.temp/sigap/DATA PASKABAYAR.xlsx`.
- **Customer address cleanup:** customer import, operator writes, canonical
  migration, and the explicit address migration remove the complete trailing
  `RT/RW` block and the trailing house-number marker without modifying the
  protected source CSV/XLSX. The `feeder` column is hidden from the table (it
  remains in the database, API, and export).
- **Guest officer:** `Daftar Tamu` reads, searches, and exports `Nama Petugas`
  from the Google Form question titled `Nama Petugas`; legacy rows remain valid
  and display `-` when the name is absent.
- **Transformer coordinates:** the trafo table and detail modal show coordinates
  as `longitude, latitude` (not WKT `POINT (...)`) and each point links to Google
  Maps.
- **Responsive layout:** every page uses the same main-content padding
  (`p-4` on mobile, `sm:p-6` and wider).
- **Transformer photo:** one optional photo per transformer, uploaded,
  replaced, and deleted through `POST|GET|DELETE /api/v1/transformers/:id/image`.
- **Guest photos:** the optional `Foto Dokumentasi` Google Form upload accepts
  **multiple files**, so one response can carry several photos. The repository
  Apps Script source copies every file into a Drive folder without requesting
  public sharing, the backend pulls each through a token-protected relay and
  stores a local copy, and only an authenticated `admin`/`superadmin` can read
  a photo through `GET /api/v1/guests/:id/image/:index`. The `Daftar Tamu` table
  shows a thumbnail (with a count badge) and a gallery preview with
  prev/next navigation. Image bytes are never embedded in MongoDB and the API
  returns no public Drive link. The actual target-account sharing state remains
  unverified until operator inspection.

## Google Form integration

The canonical Apps Script source, the Form question titles, the Script
Properties, the deployment steps, and the smoke-test commands are documented in
[`integrations/google-apps-script/README.md`](integrations/google-apps-script/README.md).

- Only the stable `https://script.google.com/macros/s/<deployment-id>/exec`
  URL is configurable. The ephemeral `script.googleusercontent.com/macros/echo`
  redirect URL is never stored.
- Redirects are limited to two and are accepted only for the approved Apps
  Script `exec` path or the official `https://script.googleusercontent.com/macros/echo`
  shape with a non-empty `user_content_key` parameter.
- The list branch returns a top-level JSON array and requires the independent
  `GOOGLE_FORM_LIST_TOKEN` secret; the photo branch requires the separate
  `GOOGLE_FORM_IMAGE_RELAY_TOKEN` secret.
- Synchronization stays manual. Phone normalization to E.164 and scheduling
  remain separate phases; production secret provisioning, rotation, and
  deployment approval remain operator-owned release gates.

## Local prerequisites

- Node.js `22.13.0` or a compatible newer supported runtime
- npm 10+
- A MongoDB instance compatible with the repository's Mongoose version (the production support matrix remains a release decision)
- Optional Python 3 with Pillow only when regenerating image assets

```bash
npm ci
npm --prefix frontend ci
cp .env.example .env
```

Replace every placeholder secret in `.env`. Never commit `.env` or supplied source data.

## Commands

```bash
npm run dev                       # API and frontend development servers
npm run build                     # Production frontend build
npm run typecheck                 # Frontend TypeScript check
npm test                          # Backend unit/integration/script suites
npm --prefix frontend test        # Frontend unit/component suite
npm run lint                      # Backend/test/script ESLint
npm run lint:contracts            # API route/client inventory gate
npm run lint:security             # Security exception registry gate
npm run lint:licenses             # Installed dependency license gate
npm run verify:ground-truth       # Protected source inventory/hash gate
npm run test:e2e                  # Playwright end-to-end suite
npm run test:visual               # Playwright visual suite
```

Migration commands default to dry run and require explicit `--apply` for database writes:

```bash
npm run migrate:trafo
npm run migrate:customers
npm run migrate:customer-addresses
npm run migrate:customer-categories
npm run migrate:guest-images
npm run migrate:measurements
npm run migrate:all
npm run migrate:transformer-name-keys
```

`migrate:customer-addresses` normalizes stored customer addresses (trailing `RT/RW`
block and house-number marker). `migrate:customer-categories` imports the
pascabayar population from `.temp/sigap/DATA PASKABAYAR.xlsx` and backfills the
`jenis` (Prabayar/Pascabayar) category used by the Data Pelanggan tabs.

Initial administrator provisioning is CLI-only and requires explicit `INITIAL_ADMIN_ID` and `INITIAL_ADMIN_PASSWORD`; there is no usable default password.

## Containers

```bash
cp .env.example .env
# Set strong unique secrets, MONGO_ROOT_PASSWORD, and COMPOSE_MONGODB_URI
# with URL-encoded credentials before starting Compose.
docker compose up --build -d
docker compose ps
```

The intended Compose topology exposes the web application on `http://localhost:8080` and keeps MongoDB/API on the internal network. Persistent named volumes retain database data and private avatar, transformer-photo, and guest-photo files.

The disposable local Compose image build and runtime health check passed at the historical 27 November 2026 checkpoint. MongoDB, backend, and frontend containers all reported healthy; frontend `/healthz` returned `200 ok`, and backend `/api/ready` returned `200` with `status: "ok"` and `database: "connected"`. Trivy (pinned `0.58.1` digest) reported 0 HIGH and 0 CRITICAL findings for the filesystem and for both application images rebuilt at that checkpoint. This is local historical repository evidence only, not evidence for the current expansion tree, production image publication, deployment, or an external operation.

## Historical 27 November 2026 evidence

- Aggregate root suite: **272/272 passed across 31 files** in the final stable sequential rerun (54 unit, 119 integration, 99 script tests).
- The isolated release-control script suite passed **99/99**; the earlier supplied checkpoint recorded 54/54.
- Frontend: **39/39 passed**; typecheck and production build passed.
- API contract: **37 documented / 37 implemented**; security/license/action-pin/ground-truth gates passed.
- Playwright E2E/visual: **4/4 passed** on desktop/mobile Chromium using isolated MongoMemoryServer database `sigap_ulp_labuhan_e2e`.
- Docker: the disposable backend/frontend **image build and Compose runtime health passed** at that checkpoint; all three containers reported healthy and the frontend/backend health endpoints returned `200`.
- Container/dependency scans: Trivy filesystem and both application images reported **0 HIGH / 0 CRITICAL**; Gitleaks reported no leaks in the commit history or the working tree.
- Workflow and script checks: actionlint, `bash -n` over all shell scripts, the action-pin gate, the Mermaid parse of all 68 diagram blocks, and the Markdown link/fence check passed.
- Aggregate migration dry run: 70,033 source records read, 0 invalid, 69,980 planned transformer/customer upserts, 106 period objects, 92 eligible/14 unresolved, 0 CSV/XLSX mismatches, 0 writes.
- Root ESLint: **passed** on the then-final tree. See the [testing strategy](docs/testing/strategy.md) for the exact evidence boundary and the newer 16 December expansion record.

## Documentation

- [Documentation index](docs/README.md)
- [Requirements](docs/requirements/overview.md)
- [Implemented architecture](docs/architecture/overview.md)
- [API contract](docs/api/overview.md)
- [Implemented database schema](docs/database/schema.md)
- [Migration strategy](docs/database/migration.md)
- [Testing strategy](docs/testing/strategy.md)
- [Architecture decisions](docs/decisions/README.md)
