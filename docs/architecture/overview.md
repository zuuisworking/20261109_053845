# Implemented System Architecture — SIGAP ULP Labuhan

**Architecture status:** Repository implementation as reconciled on 16 December 2026, including the separate customer/guest pages and persistent avatar, transformer-photo, and guest-photo storage. It describes the backend, frontend, persistence, and integration boundaries implemented in this working tree. It does not claim production approval, a production migration, a successful deployment, or successful operation of an external service.
**Release status:** **NO-GO** until the transformer identity migration and unresolved aliases are approved, the protected Google Apps Script deployment is production-approved and re-verified (one published deployment and one real synthetic photo smoke test have passed), the separate `uploads_data` backup/restore/retention plan is approved, and the remaining deployment/external gates in the [implementation plan](../implementation-plan.md) are closed.
**Contracts:** [API contract](../api/overview.md), [implemented schema](../database/schema.md), [migration guide](../database/migration.md), [Phase 0 audit](../audit/phase-0-audit.md).

## 1. Architecture truthfulness rule

The Phase 0 audit remains the historical record of the pre-implementation defects. This document describes the resulting repository behavior, not an assumed production state.

| Label | Meaning |
|---|---|
| **Implemented** | Present in the current backend/frontend/schema code and covered by the repository test/gate commands |
| **Verified evidence** | Observed in an isolated test database, dry run, browser run, or static gate in the dated evidence records; the 27 November results remain explicitly historical |
| **External gate** | Requires an environment, approval, credential, alias, or operation that the repository cannot prove by itself |
| **Not claimed** | Production approval, successful external synchronization, production migration, production image publication, or successful production deployment |

## 2. System context and trust boundaries

```mermaid
flowchart TB
    subgraph User["Operator trust zone"]
        Admin["PLN operator / administrator"]
        Browser["Managed browser\nReact SPA"]
    end

    subgraph Edge["Public edge"]
        DNS["DNS and TLS termination"]
        Proxy["Reverse proxy\nRequest limits and security headers"]
    end

    subgraph Private["Application host / private Docker network"]
        API["Node.js / Express REST API\n/api/v1"]
        Static["Static frontend host\nBuilt SPA assets"]
        Mongo[("MongoDB\nCanonical collections and image metadata")]
        Stage[("GridFS import_staging\n24-hour job artifacts")]
        Uploads[("uploads_data\nPrivate avatar/transformer/guest files")]
    end

    subgraph External["External services"]
        OSM["OpenStreetMap tile service"]
        Form["Google Form\nGuest submissions and photo upload"]
        GAS["Google Apps Script web app\nToken-protected list/relay"]
        Drive[("Google Drive uploads\nOriginal guest photos")]
    end

    Admin -->|"HTTPS"| DNS
    DNS --> Proxy
    Proxy --> Static
    Proxy -->|"/api/v1"| API
    API -->|"Mongoose / internal network"| Mongo
    API -->|"Staged import source and diff"| Stage
    API -->|"Validated private image bytes"| Uploads
    Browser -->|"HTTPS tile requests"| OSM
    Form -->|"Guest records and uploaded photo"| GAS
    GAS -->|"Lazy list: file ids only\nRelay: read original bytes"| Drive
    API -->|"Server-only bounded HTTPS list/relay"| GAS
    API -->|"Authenticated private image response"| Browser
```

Trust-boundary rules:

1. The browser is untrusted. It receives no MongoDB credential, session-token hash, CSRF hash, Google endpoint, Google list/relay token, upstream file id, or image filesystem path.
2. The session token is an opaque cookie value. The browser may read only the independent CSRF cookie needed for unsafe requests.
3. The canonical MongoDB collections are the runtime authority for persisted application data and bounded image metadata. Image binaries live only on the persistent upload volume and are served through authenticated endpoints.
4. `.temp/sigap/` is a read-only evidence source outside the runtime data path. Migration tooling reads it; the application and tests never write there.
5. The external Google service is untrusted input. Every record and relayed image is validated before insertion/storage, redirects are narrowly constrained, and no fallback record is synthesized.
6. The repository contains no public guest-photo sharing fallback and never copies guest photos into a Drive folder. The original uploads' Drive sharing state and the protected Apps Script deployment remain operator-owned external gates.
7. The reverse proxy/container topology is designed so MongoDB is not published to the host or public network. A disposable local image build and Compose runtime health check passed at the historical 27 November checkpoint; the 16 December expansion tree was not rerun with Docker or Trivy, and production image publication/deployment evidence remains open.

## 3. Implemented container and module architecture

```mermaid
flowchart LR
    subgraph Presentation["Presentation"]
        SPA["React 19 SPA\nVite 8 + TypeScript 7 + Tailwind CSS 4"]
        Map["Leaflet 1.9 map\nOpenStreetMap tiles"]
    end

    subgraph Application["Node.js / Express 5 application"]
        HTTP["HTTP boundary\nrequest ID, CORS, limits, errors"]
        Auth["Auth/session guard\nopaque session + CSRF + Origin"]
        Domain["Domain modules\nauth, transformers, measurements,\ncustomers, guests, imports, exports"]
        Analysis["Shared electrical calculator\nnull-aware analysis"]
    end

    subgraph Persistence["Persistence"]
        Models["Mongoose models\nstrict schemas and validators"]
        Mongo[("MongoDB\ncanonical collections, indexes, image metadata")]
        Files["GridFS bucket\nimport_staging"]
        Images[("uploads_data\nprivate image bytes")]
    end

    SPA --> HTTP
    Map --> SPA
    HTTP --> Auth
    Auth --> Domain
    Domain --> Analysis
    Domain --> Models
    Models --> Mongo
    Domain --> Files
    Domain --> Images
```

The repository uses route → controller → service → Mongoose model boundaries. A separate repository layer is not required and is not presented as implemented. Shared validation, error, name-key, GeoJSON, and electrical-calculation utilities remain framework-independent.

## 4. Implemented runtime data flows

```mermaid
flowchart TD
    Operator["Operator"] -->|"Login"| Auth["Auth service"]
    Auth -->|"Persist HMAC-hashed opaque session"| Sessions[("sessions")]
    Auth -->|"HttpOnly session cookie\nReadable CSRF cookie"| Operator

    Operator -->|"Read dashboard"| Dashboard["Dashboard service"]
    Dashboard --> Transformers[("transformers")]
    Dashboard --> Measurements[("measurements")]
    Dashboard --> Customers[("customers")]
    Dashboard --> Guests[("guest_visits")]

    Operator -->|"Upload source file"| Preview["Import preview service"]
    Preview -->|"Validate every row"| Canonical[("Canonical collections")]
    Preview -->|"Persist job and issues"| Jobs[("import_jobs / import_job_issues")]
    Preview -->|"Store source and diff"| Stage[("GridFS import_staging")]
    Operator -->|"Commit approved job"| Commit["Import commit service"]
    Commit --> Jobs
    Commit --> Canonical

    Operator -->|"Upload avatar or transformer photo"| ImageWrite["Validated image service"]
    ImageWrite -->|"Private bytes and random filename"| UploadFiles[("uploads_data")]
    ImageWrite -->|"Metadata only"| Canonical

    GAS["Google Apps Script"] -->|"Token-protected list"| Sync["Guest synchronization service"]
    Sync -->|"Validate and deduplicate"| Guests
    GAS -->|"Token-protected photo relay"| Relay["Bounded image relay"]
    Relay -->|"Validate MIME, signature, and size"| UploadFiles
    Relay -->|"Metadata only"| Guests
    Sync -->|"Insertion/duplicate/rejection and image counts"| Operator
```

## 5. Component responsibilities and current state

| Component | Implemented responsibility | Current evidence/state |
|---|---|---|
| Frontend | React/Vite/TypeScript SPA; API-driven views; CSRF-aware client; server pagination; Leaflet; import/export/profile modals | Typecheck, build, unit/component tests, and Playwright desktop/mobile evidence are rerun in the current verification record |
| Backend API | Versioned Express API with stable envelopes, request IDs, AJV validation, centralized errors, role checks, and domain modules | Static API-contract gate and backend unit/integration suite exist in the repository |
| Authentication | Revocable opaque server-side session, independent session-bound CSRF, exact-origin checks, credentialed CORS allowlist, controlled admin bootstrap | Password change/logout/deactivation revoke affected sessions; raw tokens are never returned in JSON |
| Transformer domain | Canonical `name`/`nameKey`, full-replacement writes, nullable provenance, GeoJSON, period-aware list/detail/map/anomaly queries | Production startup verifies canonical identity and the unique index before accepting traffic |
| Measurement domain | One current WBP/LWBP document per transformer/period; manual `PUT` replacement | `POST` is deliberately `405`; omitted date/time/branches are not fabricated |
| Customer domain | 12-digit string identity, raw/scaled power, search, pagination, full-replacement writes | CSV/XLSX ground-truth reconciliation completed in an isolated migration dry run |
| Guest integration | Backend-only list fetch, strict per-record validation, versioned fingerprint idempotency, separate token-protected lazy photo relay, per-image failure isolation/retry, no fallback rows | A protected Apps Script deployment is published and one real synthetic list/photo smoke test has passed; production approval, Script Property provisioning/rotation, and inspection of the original uploads' Drive sharing state remain unresolved |
| Customer/guest separation | Separate operator pages and server-side pagination/search; customer CRUD/import/export; guest synchronization/export remain read-only for guest records | Covered by backend/frontend integration and authenticated desktop/mobile layout evidence |
| Image storage | Shared persistent storage for avatar, transformer, and guest photos; MIME/signature/size validation; random filenames; replace/delete lifecycle; MongoDB metadata only | Repository tests cover the lifecycle and normalized local-write failures; real upload-volume backup/restore/retention remains open |
| Import/export | Persisted preview/job/issues, owner/token/hash binding, lease, conflict detection, bounded commit, complete bounded exports | 100,000-row and 64 MiB export ceilings, capped concurrent exports; CSV uses semicolons, UTF-8 BOM, and spreadsheet-safe output |
| Database | Mongoose models, unique business keys, TTL session/import metadata, GridFS staging, bounded image metadata | Implemented field/index details are normative in the [schema](../database/schema.md) |
| Deployment | Docker/Compose/Nginx artifacts, persistent `uploads_data`, and release-control scripts exist in the working tree | Historical disposable image build/runtime health passed; the expansion tree was not rerun with Docker/Trivy, and production image scan/publication/deployment remain open |

## 6. Cross-component contracts

### 6.1 Data authority

- The transformer CSV is canonical for 1,238 transformer master records.
- The customer CSV is canonical for 68,742 customer records. The equivalent XLSX is a reconciliation source, not a second population.
- The HTML source contains 53 transformer names and 106 period objects. It supplies 46 reconciled names/92 eligible period records and leaves 7 names/14 period records unresolved.
- Missing values are `null`. Source and operator values are not replaced with defaults.

### 6.2 Transformer identity

```mermaid
flowchart LR
    A["Display name"] -->|"trim + Unicode NFC"| B["name"]
    B -->|"NFC + trim + Unicode full case folding"| C["nameKey"]
    C --> D["Unique transformer_name_key_unique"]
    D --> E["Canonical migration/import matching"]
```

- `name` is the operator-visible spelling.
- `nameKey` is the canonical identity and upsert key.
- The exact backfill command is `npm run migrate:transformer-name-keys`; it defaults to dry-run and supports `--apply` and `--report`.
- Missing/mismatched keys fail closed with `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`.
- Duplicate canonical keys fail closed with `TRANSFORMER_IDENTITY_DUPLICATE_KEYS`; no record is merged or deleted.

### 6.3 HTTP and security

- Success bodies use `{ "data": ... }`; list pagination uses top-level `meta`; transformer/anomaly lists also use top-level `counts`.
- Errors use `{ "error": { "code", "message", "details"? } }` and do not expose internal exceptions.
- Every response has `X-Request-ID`. A valid inbound ID is reused; otherwise a UUID is generated.
- Unsafe methods require a valid session, an exact allowed `Origin`, a readable CSRF cookie, an equal `X-CSRF-Token`, and a matching server-side CSRF hash.
- The session token is stored as an HMAC-SHA-256 hash keyed by `SESSION_SECRET`; the CSRF token is stored as a SHA-256 hash.

### 6.4 Electrical analysis and GIS

```mermaid
flowchart TD
    A["Selected period"] --> B{"R/S/T currents present,\nnonnegative, positive average,\ncapacityKva positive?"}
    B -->|No| U["not_applicable / null metrics"]
    B -->|Yes| C["Average current"]
    C --> D["Unbalance percent"]
    D --> E["Nominal current and loading"]
    E --> F{"Strict thresholds"}
    F --> G["normal / warning / critical / overload"]
    G --> H["GeoJSON Point [longitude latitude]"]
```

- Pincang is strictly `>10%`; overload is strictly `>80%`.
- Recommendation critical is unbalance `>15%` or neutral current `>40 A`; visual critical is unbalance `>20%`.
- An unavailable map/visual/recommendation status is `unknown`.
- The map consumes the backend GeoJSON `FeatureCollection`; the frontend does not reverse coordinates or fabricate markers.

### 6.5 Imports and exports

- Preview parses and compares every selected source row, persists the job/issues in MongoDB, and stores source/diff artifacts in GridFS.
- Commit remains bound to the original owner and opaque preview token, checks expiry/state/source hash, uses a renewable 15-minute lease and 1,000-row batches, detects changed targets, and never deletes.
- Committed records carry `source: "operator_import"`, source file/row, and `sourceMetadata.importJobId`.
- Export is a file response. The maximum population is 100,000 rows and the generated file is capped at 64 MiB; a larger set fails explicitly rather than returning a partial file. Exports are generated into a bounded temporary file and streamed to the client, and at most two exports may be generated concurrently.

## 7. Architectural quality attributes

| Attribute | Implemented mechanism | Evidence still required for production |
|---|---|---|
| Security | Opaque revocable sessions, session-bound CSRF, exact-origin/CORS checks, rate limit, upload/body limits, safe error redaction | Approved production configuration, scan results, and operational review |
| Data integrity | Canonical keys, unique indexes, full-replacement writes, source hashes, provenance, owner-bound import jobs | Approved migration rehearsal and alias resolution |
| Performance | Database-side pagination and bounded search; no browser-side load of the full customer/transformer population | Representative production-like latency/query-plan evidence |
| Reliability | Bounded upstream calls, import leases, idempotent upserts, isolated per-image retry, TTL metadata, health/readiness | MongoDB and upload-volume backup/restore plus production topology rehearsal |
| Usability | PLN visual identity, responsive dashboard/table/map workflows, period controls, accessible controls | Final visual/e2e evidence review against the supported states |
| Maintainability | Explicit API/schema/migration contracts and static contract/ground-truth gates | Keep API, schema, migration, ADR, and frontend types synchronized |
| Privacy | Role checks, PII-aware responses/log policy, server-only Google endpoint/tokens, private local image storage, explicit export controls | Approved PII retention/export/audit policy and live Drive/upload-volume ownership/retention evidence |

## 8. Release blockers and evidence boundary

The repository is not release-ready while any of the following remains unresolved:

1. The production transformer `nameKey` migration has not been approved and rehearsed against the target volume.
2. The seven unresolved HTML names/14 period objects still require approved aliases or an explicit exclusion decision.
3. The canonical Apps Script has separate list/relay token branches in the repository, and a protected deployment has been published and smoke-tested once, but production approval, Script Property provisioning/rotation, live token enforcement on the production host, and inspection of the original uploads' Drive sharing state require operator action.
4. The `uploads_data` volume containing private avatar, transformer-photo, and guest-photo bytes needs a separately approved encrypted backup, isolated restore rehearsal, off-host copy, and live-file/backup retention decision. MongoDB-only backup tooling does not close this gate.
5. Production domain, DNS, firewall/TLS, MongoDB topology, backup/restore target, PII policy, and supported version matrix remain operational decisions.
6. A disposable local Docker image build and runtime health check passed at the historical 27 November checkpoint, but the 16 December expansion tree was not rerun with Docker or Trivy. Approved production image digests/scans and a production-like deployment/rehearsal record are still required.

The current documentation and test evidence do not convert any of these blockers into a completed production operation.

## 9. Architecture documents

- [Backend architecture](backend.md)
- [Frontend architecture](frontend.md)
- [Database architecture](database.md)
- [External integrations](integrations.md)
- [Deployment and CI architecture](deployment.md)
- [Data migration strategy](../database/migration.md)
- [Architecture decision records](../decisions/README.md)
