# Functional Requirements — SIGAP ULP Labuhan

These requirements describe the implemented repository contract. The exact request/response shape is normative in the [REST API contract](../api/overview.md); collection fields and indexes are normative in the [implemented schema](../database/schema.md).

## FR-01: Authentication and account management

- **FR-01.1**: The system shall authenticate an active administrator by administrator ID and password, using a bcrypt password hash with work factor 10.
- **FR-01.2**: The system shall use a random 32-byte opaque session token in an `HttpOnly`, `SameSite=Lax`, path-scoped cookie. The database shall store only its HMAC-SHA-256 hash keyed by `SESSION_SECRET`.
- **FR-01.3**: The system shall expire sessions server-side, revoke them on logout/password change/account deactivation, and never return raw session or CSRF tokens in JSON.
- **FR-01.4**: The system shall issue an independent random 32-byte CSRF token, store only its SHA-256 hash, expose it through the SPA-readable `sigap_csrf` cookie, and require the cookie value to equal `X-CSRF-Token` for unsafe methods.
- **FR-01.5**: Unsafe methods shall require an authenticated session, a session-bound CSRF token, and an exact configured `Origin`. Credentialed CORS shall allow only configured exact origins.
- **FR-01.6**: Public registration shall be disabled. Initial administrator provisioning shall use a controlled server-side CLI with explicit input; creating another administrator shall require an authenticated `superadmin`.
- **FR-01.7**: `PUT /auth/profile` shall accept only `fullName` and `email`. Avatar upload shall use the separate multipart `POST /auth/profile/avatar` endpoint, and avatar retrieval shall use `GET /auth/avatar/:userId` with the documented ownership/superadmin rule.
- **FR-01.8**: Production shall not start with a usable default administrator credential or a predictable secret fallback.

## FR-02: Dashboard and GIS

- **FR-02.1**: The system shall summarize total, analyzable, not-analyzable, pincang, and overload transformer counts for the selected WBP/LWBP period. The dashboard shall show the customer total as **Total Pelanggan** and the guest total as **Daftar Tamu** as two distinct cards, each navigating to its own page.
- **FR-02.2**: `notAnalyzableTotal` shall count records that lack valid electrical-analysis eligibility for the selected period.
- **FR-02.3**: The dashboard shall retain summaries for both periods while using the selected period for anomaly counts, previews, and map statuses.
- **FR-02.4**: The map shall consume backend GeoJSON `FeatureCollection` data with `Point` coordinates ordered `[longitude, latitude]` and shall render only valid point features.
- **FR-02.5**: The map popup shall show available transformer name, feeder, capacity, and analysis status and shall provide a detail action.
- **FR-02.6**: Tile/API failure shall not fabricate a marker, coordinate, transformer, or canonical record.

## FR-03: Transformer management and electrical analysis

- **FR-03.1**: Transformer list queries shall use server-side pagination, bounded search, feeder filtering, and a selected `wbp`/`lwbp` period. Implemented list endpoints do not expose a `sort` parameter.
- **FR-03.2**: The all-transformer list shall return top-level `counts` containing `total`, `analyzable`, `notAnalyzable`, `pincang`, and `overload`; `meta.total` shall be the filtered total.
- **FR-03.3**: Anomaly views shall use `GET /transformers/anomalies` with category `unbalanced` or `overloaded`, not client-side filtering of the full population.
- **FR-03.4**: The system shall calculate average current, maximum phase deviation/unbalance percentage, nominal current from numeric kVA, and loading percentage using the formulas in the API contract.
- **FR-03.5**: Electrical eligibility shall require complete R/S/T incoming currents, nonnegative values, positive average current, and positive `capacityKva`. Otherwise numeric results shall be `null` and the operational status shall be `not_applicable`.
- **FR-03.6**: Pincang shall be strictly greater than 10%; overload shall be strictly greater than 80%.
- **FR-03.7**: Recommendation critical shall be unbalance greater than 15% or neutral current greater than 40 A; visual unbalance shall be warning above 10% and critical above 20%. Overload shall take priority.
- **FR-03.8**: Backend operational statuses shall be `normal`, `warning`, `critical`, `overload`, or `not_applicable`; an unavailable visual/map/recommendation status shall be `unknown`.
- **FR-03.9**: Transformer create/update shall use full replacement for writable fields: `name` is required, and omitted `feeder`, `capacity`, `capacityKva`, `brand`, `grounding`, `location`, and `rawCoordinates` shall clear their previous values.
- **FR-03.10**: Transformer display names shall be trim + Unicode NFC, and `nameKey` shall be NFC + trim + Unicode full case folding with a unique `transformer_name_key_unique` index.
- **FR-03.11**: Operator-created provenance shall use `source: "operator"`; an update shall preserve existing provenance. Capacity shall hold one numeric kVA value; a compound label shall remain raw for review.
- **FR-03.12**: Canonical location shall be GeoJSON `Point` `[longitude, latitude]`. When raw coordinates accompany a location, they shall parse to the same longitude/latitude pair.
- **FR-03.13**: Each transformer shall have at most one optional photo. The photo shall be uploaded, replaced, and deleted through the dedicated `POST|GET|DELETE /transformers/:id/image` endpoints; the JSON transformer write body shall never create, replace, or delete it.
- **FR-03.14**: Transformer photos shall accept JPEG, PNG, and WebP only, shall match the declared MIME type against the file signature, shall not exceed 5 MiB, and shall be stored on the persistent upload volume with a server-generated filename. Image bytes shall not be embedded in MongoDB.
- **FR-03.15**: Replacing a transformer photo shall store the new file and commit its metadata before the previous file is removed. Deleting a transformer shall also remove its photo file.
- **FR-03.16**: Transformer photo retrieval shall require an authenticated session; upload and delete shall require `admin` or `superadmin`.
- **FR-03.17**: A local upload-volume write failure shall return `500 IMAGE_STORAGE_ERROR`, shall not expose the filesystem error, and shall best-effort remove a partial file before the request fails.

## FR-04: Measurement management

- **FR-04.1**: The system shall store at most one current measurement per `(transformerId, period)`, with `period` equal to `wbp` or `lwbp`.
- **FR-04.2**: Measurements shall support `GET` and `PUT`; `POST /measurements/:transformerId` shall return `405` with `Allow: GET, PUT`.
- **FR-04.3**: A manual `PUT` shall require the selected period, complete R/S/T voltage, and complete incoming R/S/T/N values; it shall replace the period document, clear omitted date/time/branches, set `source: "manual"`, and clear `sourceRecordKey`.
- **FR-04.4**: Measurement date shall use `YYYY-MM-DD`, measurement time shall use `HH:mm`, and absent source date/time shall remain null rather than being copied from server timestamps.
- **FR-04.5**: Embedded transformer measurements shall expose canonical string IDs and the fields defined by the API contract, without MongoDB `_id`.

## FR-05: Customer and guest management

The operator-facing UI exposes **Data Pelanggan** and **Daftar Tamu** as two separate pages over separate populations. The customer page owns customer CRUD, server-side search and pagination, import, and export. The guest page is read-only apart from the manual backend synchronization and export actions; it receives visitor data from the Google Form and has no guest create, edit, delete, or import surface.

- **FR-05.1**: Customer list queries shall use server-side pagination and bounded search by customer ID, name, and address.
- **FR-05.2**: `customerId` shall be a string containing exactly 12 ASCII digits and shall preserve leading zeros.
- **FR-05.3**: Customer responses shall expose raw power text as `power` and the derived nonnegative integer as `powerVa`. Missing or malformed power shall not become zero.
- **FR-05.4**: Customer `PUT` shall require `customerId` and `name`; omitted writable optional fields shall clear rather than preserve their previous values.
- **FR-05.5**: The backend shall fetch guest data only from the server-configured Google Apps Script endpoint. The frontend shall send only `{}` and shall not expose an Apps Script URL.
- **FR-05.6**: Each guest record shall be validated independently. Malformed records shall be counted as rejected and shall not create fallback rows.
- **FR-05.7**: A versioned SHA-256 fingerprint and unique `syncFingerprint` index shall make repeated synchronization idempotent.
- **FR-05.8**: Guest responses shall expose parsed `timestamp`, original `timestampRaw`, `syncedAt`, `source`, and `sourceRecordId`; `syncedAt` shall never replace the source visit time.
- **FR-05.9**: Customer CRUD shall expose `customerId`, `name`, `tariff`, `power`, `address`, and the optional `feeder`. Deleting a customer shall remain restricted to `superadmin`.
- **FR-05.10**: The customer import shall accept an optional `feeder` column, compare it during preview, and persist it on commit; an import file without that column shall not erase an existing feeder value.
- **FR-05.11**: A guest may carry one or more optional photos submitted through the Google Form question titled `Foto Dokumentasi`, each at most 5 MiB. The backend shall store a local copy on the persistent upload volume and shall never embed image bytes in MongoDB, copy photos into a Drive folder, or expose a public Drive link.
- **FR-05.12**: Guest photo metadata shall not affect `syncFingerprint`. A guest synchronized without a photo may receive its photo in a later synchronization without creating a duplicate document. The `Foto Dokumentasi` question shall accept multiple files, so a guest may carry several photos stored as an `images` array; each photo is relayed and stored individually and a photo already stored (matched by its upstream file id) shall be skipped rather than re-fetched.
- **FR-05.13**: A failed guest photo download or local upload-volume write shall not delete the guest record or the guest's other stored photos. The guest shall remain stored, a photo that could not be stored shall be reported in the synchronization summary, and the next synchronization shall retry it. A failed local write shall not leave a partial file in the upload directory, and a stored photo the source no longer references shall be removed only after the new `images` array is committed.
- **FR-05.14**: Guest photos shall be retrievable only through the authenticated admin endpoint `GET /guests/:id/image/:index` (zero-based index into the guest's `images` array). The relay token, upstream file identifier (`sourceFileId`), and filesystem path shall never be returned to the browser.
- **FR-05.15**: The main content area of every page shall use the same responsive padding (`p-4` on mobile, `sm:p-6` from the small breakpoint upward).
- **FR-05.16**: The operator UI shall expose **Data Pelanggan** and **Daftar Tamu** as separate pages over separate customer and guest populations. Dashboard customer and guest totals shall remain distinct and navigate to their respective pages.
- **FR-05.17**: The **Data Pelanggan** page shall expose customer create, edit, and delete actions, server-side search and pagination, and customer import and export controls. Guest synchronization shall not create or modify a customer.
- **FR-05.18**: The **Daftar Tamu** page shall remain read-only except for manual backend synchronization and export. It shall have no guest create, edit, delete, or import action, and the browser shall not call Google directly.
- **FR-05.19**: The guest table shall include a **Foto Dokumentasi** column that distinguishes an available stored copy, a failed retrieval (`Gagal Diambil`), and no photo (`Belum Ada Foto`). The browser shall not receive the internal image error code, upstream Drive file id, or relay token.
- **FR-05.20**: The Google guest-list branch shall require a server-only `GOOGLE_FORM_LIST_TOKEN` that is at least 32 characters, differs from the relay token, is never exposed to the browser, and is required for production startup. Its value shall match the Apps Script Script Property of the same name.
- **FR-05.21**: The Google photo-relay branch shall require a separate, server-only `GOOGLE_FORM_IMAGE_RELAY_TOKEN` that is at least 32 characters when configured and differs from the list token. This credential shall be conditional: the list synchronization remains available when the optional photo relay is not configured. Its value, when enabled, shall match the Apps Script Script Property of the same name.
- **FR-05.22**: For each Google branch token, the backend runtime shall support either the inline environment value or the corresponding file-backed `*_FILE` value, shall reject simultaneous inline/file configuration, and shall keep the value out of frontend bundles, browser storage, API responses, and normal logs. The Compose contract shall forward both forms and mount file-backed secrets read-only under `/run/secrets`.
- **FR-05.23**: A per-image relay or local-storage failure shall be isolated from the guest-list synchronization. It shall normally produce a successful `200` synchronization summary with `imageFailedCount`, or `imageDeferredCount` when the 50-attempt/30-second aggregate image budget is exhausted. Later images in the same batch shall still be processed, and internal `imageErrorCode` values shall not be returned as HTTP API envelope errors.
- **FR-05.24**: The **Daftar Tamu** table and guest export shall expose the optional **Nama Petugas** received from the Google Form question titled `Nama Petugas`. The field shall not participate in `syncFingerprint`, and a non-empty value shall update an existing visit without creating a duplicate.
- **FR-05.25**: Customer addresses supplied by import, operator writes, or canonical migration shall have their trailing `RT/RW` block removed before persistence. The protected source CSV/XLSX shall remain unchanged, and existing customer records shall be cleaned through the explicit dry-run/apply address migration.

## FR-06: Import and export

- **FR-06.1**: The system shall support transformer/customer CSV and customer XLSX import with encoding-aware parsing and the semicolon delimiter used by the canonical customer source.
- **FR-06.2**: The canonical customer CSV shall be parseable as CP1252 with RFC 4180 quoting, including addresses containing internal semicolons.
- **FR-06.3**: Preview shall compare every source row and report total, valid, insert, update, unchanged, rejected, and field-level issues.
- **FR-06.4**: Preview state shall be persisted as a 24-hour `ImportJob`; source and diff artifacts shall be stored in GridFS and bound by SHA-256.
- **FR-06.5**: Commit shall be bound to the original owner, opaque preview token, expiry, status, and source hash. It shall use a renewable 15-minute lease and 1,000-row batches.
- **FR-06.6**: Commit shall write only validated insert/update rows, shall not delete records, shall detect changed target records with `409 IMPORT_TARGET_CONFLICT`, and shall return the stored result for a repeated successful commit.
- **FR-06.7**: Committed transformer/customer provenance shall be `source: "operator_import"`, source file/row, and `sourceMetadata.importJobId`.
- **FR-06.8**: Missing source values shall remain null; import shall not invent tariff, power, capacity, alias, date, or time values.
- **FR-06.9**: Rows and issues shall be owner-scoped; `superadmin` may inspect another job, while commit remains bound to the original owner.
- **FR-06.10**: The system shall export transformer, customer, and guest data to CSV/XLSX. CSV shall use semicolon delimiters, UTF-8 BOM, and spreadsheet-safe quoting/formula neutralization.
- **FR-06.11**: Export shall enforce a 100,000-row maximum and return an explicit error for a larger population instead of silently truncating or returning a partial file.
- **FR-06.12**: Export shall enforce a maximum output-byte ceiling in addition to the row ceiling, shall not hold the complete export in memory, and shall reject exports above the configured concurrent-export limit with an explicit error.
- **FR-06.13**: Export shall not embed image binaries. A guest export may record the photo status, while the photo itself remains available only through the authenticated admin image endpoint.

## FR-07: Canonical data and migration

- **FR-07.1**: `.temp/sigap/` shall remain read-only for runtime, migration, tests, and deployment.
- **FR-07.2**: The transformer CSV shall be canonical master data with 1,238 records.
- **FR-07.3**: The customer CSV shall be the canonical import path with 68,742 records; the XLSX shall be an equivalent row-for-row cross-check.
- **FR-07.4**: The HTML source shall be interpreted as 53 transformer names containing 106 period objects. Forty-six reconciled names shall produce 92 eligible period records; seven unresolved names shall produce 14 unresolved period records until explicit aliases are approved.
- **FR-07.5**: Migration shall be dry-run capable, encoding-aware, schema-validated, idempotent, progress-reporting, and mismatch-reporting.
- **FR-07.6**: Migration/import shall not fabricate a missing source value, date, time, alias, or transformer.
- **FR-07.7**: Transformer identity shall be backfilled with `npm run migrate:transformer-name-keys`. Missing/mismatched keys shall fail with `TRANSFORMER_NAME_KEY_BACKFILL_REQUIRED`; duplicate keys shall fail with `TRANSFORMER_IDENTITY_DUPLICATE_KEYS` without merging or deleting records.

## FR-08: Auditability and operational feedback

- **FR-08.1**: Every API response shall include `X-Request-ID`; a valid inbound request ID shall be reused and an invalid one shall be replaced with a UUID.
- **FR-08.2**: Success bodies shall use `{data: ...}`; lists shall use top-level `meta`, and transformer/anomaly lists shall also use top-level `counts`. Errors shall use `{error: {code, message, details?}}`.
- **FR-08.3**: Import jobs shall persist actor, source hash, summary, expiry, lease/progress, and commit result, and shall expose at most 100 inline issues with pagination for the complete set.
- **FR-08.4**: Session and import-job state shall be revocable/expirable on the server and shall have TTL cleanup.
- **FR-08.5**: Dashboard, export, health, and operational feedback shall distinguish source timestamps from server processing timestamps.

## Implementation status

The behaviors above are present in the current repository contract and test suite. Production migration approval, the seven aliases, operator approval and Script Property provisioning for Google Apps Script, protected deployment publication, real synthetic Google/Drive verification, production image scan/publication, and operational deployment remain release gates; see the [implementation plan](../implementation-plan.md) and [testing strategy](../testing/strategy.md).
