# ADR-0007: Server-Only Google Guest Synchronization with Fingerprint Idempotency

## Status

Accepted — implemented in the repository and reconciled on 16 December 2026. The
canonical Apps Script source, the narrow Google redirect policy, the separate
list/relay token contract, and the private guest-photo relay design are part of
the repository. Amended on 29 December 2026: the photo relay is lazy (the list
branch extracts Drive file ids without any Drive work; the relay branch reads
the original uploads in place instead of copying them into a private folder),
the guest-photo limit is 5 MiB, and a protected deployment has been published
and smoke-tested with a real synthetic photo. Operator approval, Script
Property provisioning and rotation, and inspection of the original uploads'
Drive sharing state remain operator-owned release gates.

## Date

Originally 2026-11-26; implementation reconciliation 2026-11-27; redirect,
photo-relay, and customer-page reconciliation 2026-12-16; lazy photo relay and
5 MiB guest-photo amendment 2026-12-29.

## Context

The guest book is populated through Google Form/Apps Script. SIGAP must let an administrator retrieve those records without exposing the external endpoint or credential to the browser, duplicating records on repeated synchronization, or inserting fallback data when the upstream service is unavailable.

The Phase 0 audit found that the baseline could insert static fallback records. It also established that the real Apps Script URL, deployment identity, expected payload contract, and authentication strategy had not been supplied. Those external dependencies cannot be inferred safely.

## Decision

### 1. Server-only integration

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as React SPA
    participant API as Backend guest API
    participant Client as Outbound HTTP client
    participant GAS as Google Apps Script web app
    participant DB as MongoDB guest_visits

    Admin->>SPA: Request synchronization
    SPA->>API: POST /api/v1/guests/sync with session + CSRF + Origin
    API->>API: Authenticate and require admin/superadmin
    API->>Client: Fetch server-configured endpoint
    Client->>GAS: HTTPS GET with bounded redirects
    GAS-->>Client: Bounded response
    Client-->>API: Raw response
    API->>API: Validate envelope and every record
    API->>API: Derive version-2 fingerprint
    API->>DB: Insert new fingerprint and skip existing
    DB-->>API: Inserted and duplicate counts
    API-->>SPA: fetched / inserted / skipped / rejected summary
```

1. The browser calls only `POST /api/v1/guests/sync` on the SIGAP backend and sends only `{}`.
2. The Apps Script URL is runtime server configuration. It is not embedded in frontend source, source maps, API responses, browser storage, or normal logs.
3. Client-supplied URLs and other body values are ignored.
4. The backend performs the outbound HTTPS request with a 10-second timeout, a 5 MiB response limit, and at most two redirects.
5. The configured endpoint must be the stable `https://script.google.com/macros/s/<deployment-id>/exec` shape. The ephemeral `script.googleusercontent.com/macros/echo?...` URL is never stored in configuration.
6. Every redirect destination is revalidated. A redirect is accepted only when it is either the approved Apps Script `exec` path on `script.google.com` or exactly `https://script.googleusercontent.com/macros/echo` on port 443 with a non-empty `user_content_key` query parameter (an optional `lib` parameter is tolerated). It must have no embedded credential, fragment, duplicate key, extra query key, or traversal segment. Any other destination fails the request with `502 UPSTREAM_INVALID_RESPONSE` before the target is fetched.
7. Missing or invalid URL configuration fails closed with `503 DEPENDENCY_UNAVAILABLE`; a missing list token fails closed before any request with `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED`. There is no localhost, demo, or production fallback.
8. The external service cannot write MongoDB directly. The backend is the only integration writer.
9. The guest-list branch requires its own server-only shared token (`GOOGLE_FORM_LIST_TOKEN`). The guest-photo relay branch requires a separate, independent server-only token (`GOOGLE_FORM_IMAGE_RELAY_TOKEN`). Each configured token must contain at least 32 characters, the values must differ, and neither may enter frontend code, browser storage, API responses, or normal logs. Production startup requires the list token; the relay token is conditional and may remain absent when the photo relay is not enabled. For each token, the runtime accepts either the inline value or the matching `*_FILE` path, never both, and the Compose contract forwards both forms while mounting file-backed secrets read-only under `/run/secrets`. The tokens are compared in constant time.
10. The route has a dedicated rate limiter scoped to the authenticated user and the trusted client address. The default budget is 10 requests per 60 seconds per bucket (`GUEST_SYNC_RATE_LIMIT_MAX`, `GUEST_SYNC_RATE_LIMIT_WINDOW_MS`) and a rejected request returns `429 RATE_LIMITED` without reaching the upstream integration.
11. Concurrent synchronization requests are coalesced into one active upstream fetch and database upsert. The first caller and every waiting caller receive the same result, and a failed operation releases the active slot so the next request retries.
12. Synchronization stays manual. A scheduler requires a separate threat model and phase.

### 2. Strict record validation and no placeholders

1. Validate the response envelope and every record independently under the implemented compatibility contract.
2. The top-level response must be a JSON array.
3. Require a non-empty guest name of at most 200 characters, a purpose of at most 1,000 characters, and a phone containing 9–15 digits after non-digit characters are removed.
4. Preserve the original phone text so leading zeros are not lost.
5. Keep customer ID optional and bounded; never invent one.
6. Keep officer name optional for legacy responses and bounded to 200 characters. A non-empty value updates the existing visit without changing its fingerprint.
7. Preserve source timestamp text. A parseable value becomes `timestamp`; an unparseable value leaves `timestamp: null` and retains `timestampRaw`. Never substitute the server synchronization time.
8. Preserve an optional source record ID.
9. Ignore unknown upstream fields rather than promoting them to canonical columns.
10. Reject malformed records and report `rejectedCount`; do not insert a placeholder, fallback guest, or synthetic canonical field.
11. An invalid upstream envelope, unsuccessful response, invalid redirect, or timeout produces an error and no fallback insertion.

The implemented accepted source-key aliases are documented in the [integration architecture](../architecture/integrations.md#4-payload-validation-contract). They are compatibility behavior, not proof that a real deployment has been contract-tested.

### 3. Idempotency

1. Derive a version-2 SHA-256 fingerprint from normalized source timestamp text, guest name, and phone digits using length-delimited fields.
2. Enforce a unique index on `syncFingerprint`.
3. Insert a new valid record when the fingerprint is absent; skip it when present.
4. Repeated synchronization of unchanged source rows produces no additional guest documents.
5. A non-empty officer name may update an existing visit without changing the fingerprint or creating a duplicate.
6. Store `syncedAt` separately from the source visit timestamp.

```mermaid
flowchart LR
    A["Validated source record"] --> B["Normalize timestamp text,\nguest name, and phone digits"]
    B --> C["Length-delimit fields\nwith v2 prefix"]
    C --> D["SHA-256 fingerprint"]
    D --> E{"Fingerprint exists?"}
    E -->|Yes| F["Skip duplicate\ncount duplicateSkipped"]
    E -->|No| G["Insert new record\ncount insertedCount"]
```

### 4. Result and failure reporting

A successful synchronization returns counts for fetched, inserted, duplicate-skipped, and rejected records plus the server completion time. Error responses use the exact API codes and never expose the upstream body, endpoint, or credential.

| Failure | Result | Insert behavior |
|---|---|---|
| Missing or invalid URL configuration | `503 DEPENDENCY_UNAVAILABLE` | No insert |
| Missing list token | `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` | No upstream request and no insert |
| Upstream rejects the list token | `502 UPSTREAM_AUTH_FAILED` | No unvalidated insert |
| Upstream list authentication is not configured | `503 UPSTREAM_AUTH_NOT_CONFIGURED` | No unvalidated insert |
| Timeout | `504 UPSTREAM_TIMEOUT` | No fallback insert |
| Invalid/upstream unsuccessful payload | `502 UPSTREAM_INVALID_RESPONSE` | No unvalidated insert |
| Rejected redirect destination | `502 UPSTREAM_INVALID_RESPONSE` | No insert; the redirect target is not fetched |
| Malformed individual record | `200` summary with rejected count when the enclosing payload is valid | Only valid records may insert |
| Existing fingerprint | `200` summary with duplicate count | No duplicate insert |
| Request rate above the dedicated ceiling | `429 RATE_LIMITED` | No upstream call and no insert |
| Database unavailable | `503 DEPENDENCY_UNAVAILABLE` | No false success |
| Relay token absent, one photo relay fails, or the local upload write fails | `200` summary with `imageFailedCount` and an internal guest `imageErrorCode` | Guest record is kept; the photo is retried by the next synchronization |
| 50-attempt or 30-second image budget exhausted | `200` summary with `imageDeferredCount` | Guest record is kept; the photo is deferred and retried by the next synchronization |

The image codes used by that summary are internal guest-row diagnostics, not HTTP API envelope errors. The stable relay-error-to-internal mapping is normative in the [API contract](../api/overview.md#141-internal-guest-imageerrorcode-values).

### 5. Private guest photo relay

1. The Google Form has one optional file-upload question titled
   `Foto Dokumentasi`. The repository Apps Script source extracts the uploaded
   files' Drive ids lazily and reads the originals in place during the relay; it
   never copies photos into a folder and requests no public sharing permission.
   Whether the original uploads are appropriately shared on the target Google
   account remains an operator verification gate.
2. The guest-list branch returns the top-level JSON array and requires the
   server-only `GOOGLE_FORM_LIST_TOKEN`. The same value is stored as the Apps
   Script Script Property of that name. A configured token must contain at
   least 32 characters, and production startup refuses to run without it.
3. The list branch returns only internal metadata for the photo
   (`imageStatus` and an `images` array of `{ fileId }`, one entry per uploaded
   photo). The photo bytes are served by a separate `action=image` branch so
   the list payload stays small and performs no Drive work.
4. The relay branch requires a second, independent
   `GOOGLE_FORM_IMAGE_RELAY_TOKEN`, stored in the backend environment and the
   matching Apps Script Script Property. Reusing the list token is rejected by
   both the runtime and the script. Both tokens are compared in constant time,
   are rotatable, and are never returned to the browser, written to logs, or
   embedded in the frontend bundle.
5. The backend validates the relayed MIME type, the file signature, and the
   size (5 MiB maximum), stores the bytes on the persistent upload volume, and
   keeps only metadata in MongoDB. Image bytes are never embedded in MongoDB,
   and the repository design neither creates nor returns a public Drive link.
6. The browser reads a stored photo only through `GET /guests/:id/image`,
   which requires an authenticated `admin` or `superadmin` session and returns
   `Cache-Control: private, no-store`.
7. Photo fields are not part of `syncFingerprint`. A guest synchronized without
   a photo receives it in a later synchronization without creating a duplicate
   visit, and a failed download or local upload-volume write never deletes the
   guest record. The summary
   reports `imageFetchedCount`, `imageStoredCount`, `imageFailedCount`,
   `imageSkippedCount`, and `imageDeferredCount` so the operator can see that
   the photo path needs attention. One synchronization run makes at most 50
   relay attempts within a strict 30-second image window; each attempt is
   capped by the remaining window so it cannot extend that window by the full
   per-request timeout.
8. The transformer photo follows the same storage rules with a 5 MiB limit and
   its own `POST|GET|DELETE /transformers/:id/image` endpoints. Avatar,
   transformer, and guest photos share one storage service so validation,
   traversal checks, and cleanup behave identically.

## Consequences

### Positive

- The external URL remains server-side.
- Repeated synchronization is idempotent and auditable.
- A request burst produces one upstream fetch and one upsert instead of one per request.
- Missing/malformed upstream data cannot become a fabricated guest record.
- Source visit time and synchronization time remain distinguishable.
- Operators receive a clear count summary and actionable error code.
- The official Google redirect works without widening the initial-host policy or following an unvalidated redirect.
- The repository guest-photo path avoids public sharing links, keeps binaries out of MongoDB, and serves local copies only to authenticated administrators. The real Google account's sharing state still requires operator verification.

### Negative and operational

- Synchronization depends on an external Apps Script deployment that has been published as a protected version and smoke-tested once for the actual Google account, but still requires operator approval, Script Property provisioning and rotation, and repeated smoke tests after every deployment change.
- The backend must maintain and protect runtime configuration, including the independent list and relay tokens and any operator-managed file-backed secret paths.
- Both tokens travel as query parameters because Google Apps Script does not expose a reliable custom-header mechanism for web-app requests; the URLs can therefore appear in Google-side request logs. The tokens must be treated as secrets with a defined rotation procedure.
- Strict per-record validation can reject records that previously appeared as fallback data.
- Fingerprint semantics must be versioned so a future canonicalization change does not silently deduplicate differently. Phone normalization to E.164 is a separate, explicitly versioned phase.
- The single-flight coordinator is process-local. A deployment that runs more than one backend instance would need a shared lock to keep one upstream call active across instances.
- The upstream service can still be unavailable; fail-closed behavior is intentional.
- Storing photos on the persistent upload volume makes that volume a privacy-sensitive asset that needs backup, retention, and access-control decisions.

## Alternatives considered and rejected

| Alternative | Reason rejected |
|---|---|
| Let the browser call Apps Script directly | Exposes the endpoint/credential and bypasses validation, authorization, and deduplication. |
| Let Google write MongoDB directly | Exposes database access and creates a second, unaudited write path. |
| Insert a fallback guest when upstream fails | Fabricates a visit and pollutes operational/legal records. |
| Trust every upstream field and coerce malformed values to zero/empty | Destroys source distinctions and hides integration defects. |
| Use only a timestamp as the idempotency key | Two legitimate visits can share a coarse timestamp. |
| Include mutable purpose in the fingerprint | A later purpose correction creates a duplicate visit. |
| Poll continuously from the browser | Keeps the external dependency exposed and makes retry/load behavior uncontrolled. |
| Use an opaque public Apps Script URL with no request authentication | URL secrecy alone is not an authentication strategy and can permit unauthorized data fetches. |
| Follow redirects automatically with `redirect: "follow"` | Removes the per-destination host/path/query validation that keeps the upstream boundary narrow. |
| Store Google Drive share links for guest photos | Publishes private guest documentation and couples availability to an external sharing permission. |
| Embed image bytes in the MongoDB guest document | Bloats the operational collection and removes the bounded, validated file lifecycle. |
| Include the photo in `syncFingerprint` | A late or corrected photo would split one visit into two records. |

## Related documents

- [Canonical schema](../database/schema.md#9-guest_visits)
- [API contract](../api/overview.md#10-guests-and-google-synchronization)
- [Integration architecture](../architecture/integrations.md)
- [Implementation plan unresolved decisions](../implementation-plan.md#8-explicit-unresolved-decisions)
