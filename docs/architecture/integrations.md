# Implemented External Integration Architecture — SIGAP ULP Labuhan

**Status:** Repository integration implementation as reconciled on 16 December 2026 and updated for the lazy photo relay on 29 December 2026. It describes the backend-only guest synchronization, the separately token-protected guest list and photo relay, and Leaflet/OpenStreetMap behavior. The repository contains the canonical Apps Script source, the token/response contract, and the narrow redirect policy. A protected Apps Script deployment is published and a real synthetic photo has been relayed and stored end to end; production secret provisioning, rotation, and approval remain operator-owned release gates.

**Decision:** [ADR-0007](../decisions/ADR-0007-google-form-sync-integration.md)

**API contract:** [guest endpoints and error codes](../api/overview.md#10-guests-and-google-synchronization).

**Apps Script source:** [integrations/google-apps-script](../../integrations/google-apps-script/README.md).

## 1. External dependencies

| Dependency | Direction | Browser exposure | Current boundary |
|---|---|---|---|
| Google Apps Script guest source | Backend fetches Google; Google does not write MongoDB directly | None | URL comes from server configuration; the canonical script source is in the repository, but the deployed version still has to be published and smoke-tested |
| Google Drive uploads behind the Form | The lazy list branch reads only the Form answer and extracts original Drive file ids; the backend pulls each original file's bytes on demand through the token-protected relay | None | The source requests no public share permission and the file id stays internal, but the originals keep their existing Drive sharing state, which remains an operator-owned inspection item |
| OpenStreetMap tiles | Browser requests public tiles for map rendering | Tile URL only; no Google endpoint or credential | External availability and usage policy remain operational dependencies |

The browser may know the OpenStreetMap tile URL required to render the map. It must not know the Google Apps Script endpoint, the list token, the relay token, a Google file id, the MongoDB URI, or any server secret.

## 2. Implemented Google guest synchronization

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin
    participant SPA as React SPA
    participant API as Guest API
    participant Sync as Guest sync service
    participant Client as Outbound HTTP client
    participant GAS as Google Apps Script web app
    participant DB as MongoDB guest_visits

    Admin->>SPA: Click synchronize guest book
    SPA->>API: POST /api/v1/guests/sync with session + CSRF + Origin
    API->>API: Authenticate and require admin/superadmin
    API->>Sync: Start bounded synchronization
    Sync->>Client: Request configured server-only endpoint with list token
    Client->>GAS: HTTPS GET with bounded redirects
    alt Timeout
        GAS--xClient: No response before deadline
        Client-->>Sync: Timeout
        Sync-->>API: 504 UPSTREAM_TIMEOUT
        API-->>SPA: Error summary with no fallback rows
    else Invalid/unauthorized response
        GAS-->>Client: Invalid payload or rejected list token
        Client-->>Sync: Invalid or unauthorized upstream response
        Sync-->>API: 502 UPSTREAM_INVALID_RESPONSE / UPSTREAM_AUTH_FAILED
        API-->>SPA: Error summary with no fallback rows
    else Valid response
        GAS-->>Client: Bounded JSON array
        Client-->>Sync: Raw response
        Sync->>Sync: Validate envelope and every record
        Sync->>Sync: Derive version-2 SHA-256 fingerprint
        Sync->>DB: Bulk upsert new and skip existing fingerprints
        DB-->>Sync: inserted / duplicate counts
        Sync-->>API: fetched / inserted / skipped / rejected summary
        API-->>SPA: 200 summary envelope
    end
```

The frontend sends only `{}` to the sync endpoint. Client-provided URLs are ignored. The current route requires an authenticated `admin` or `superadmin`; login and the guest-sync route each have a dedicated rate limiter, and the guest-sync route additionally coalesces concurrent requests into one active upstream fetch and database upsert.

### 2.1 Guest photo relay

```mermaid
sequenceDiagram
    autonumber
    participant Sync as Guest sync service
    participant Client as Outbound HTTP client
    participant GAS as Google Apps Script web app
    participant Drive as Original Form upload (Drive)
    participant FS as Persistent upload volume
    participant DB as MongoDB guest_visits

    Sync->>Client: Read images[].fileId from the list payload (per photo)
    Client->>GAS: GET /exec?action=image&fileId=…&token=…
    GAS->>GAS: Compare token with Script Property
    GAS->>Drive: Read the original upload bytes
    Drive-->>GAS: Bytes (≤ 5 MiB)
    GAS-->>Client: JSON {mimeType, size, base64}
    Client-->>Sync: Bounded base64 payload
    Sync->>Sync: Validate MIME, signature, and size
    Sync->>FS: Write random filename under storage/uploads/guests
    Sync->>DB: Store imageMetadata + imageStatus=available
    Note over FS,DB: The previous file is removed only after the new metadata is stored
```

The relay branch is a separate response from the list branch so the guest list
payload stays small and performs no Drive work at all: it extracts each photo's
file id from the Form answer and leaves byte transfer to the per-photo relay
calls inside the backend's separate image budget. Each branch has its own
shared token, and the repository script compares both tokens through
fixed-size SHA-256 digests before serving the Form or Drive data. The tokens
are never returned to the caller. The backend stores the bytes locally; the
browser only ever loads `GET /api/v1/guests/:id/image`, which requires an
authenticated `admin` or `superadmin` session. This is the implemented
repository privacy path. The relay reads the original uploads in place, so the
originals' existing Drive sharing state remains an operator-owned inspection
item.

## 3. Configuration and outbound boundary

| Setting/behavior | Current implementation |
|---|---|
| Google Apps Script URL | Backend runtime environment variable `GOOGLE_FORM_APPS_SCRIPT_URL`; never bundled or returned; only the stable `https://script.google.com/macros/s/<deployment-id>/exec` shape is accepted |
| Guest-list token | Backend runtime environment variable `GOOGLE_FORM_LIST_TOKEN` or file-backed `GOOGLE_FORM_LIST_TOKEN_FILE` (exactly one); the same value is stored as the Apps Script Script Property `GOOGLE_FORM_LIST_TOKEN`; at least 32 characters, independent from the relay token, never bundled, returned, or logged; production startup requires it when `GOOGLE_FORM_APPS_SCRIPT_URL` is configured |
| Guest-photo relay token | Backend runtime environment variable `GOOGLE_FORM_IMAGE_RELAY_TOKEN` or file-backed `GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE` (exactly one); the same value is stored as the Apps Script Script Property `GOOGLE_FORM_IMAGE_RELAY_TOKEN`; at least 32 characters when configured, independent from the list token, never bundled, returned, or logged; conditional/optional when the photo relay is not enabled |
| URL validation | HTTPS only; no embedded credentials; standard HTTPS port; approved host/path shape; no query, fragment, or traversal segment on the configured URL; no localhost/demo fallback |
| Initial host allowlist | Exactly `script.google.com` with path `/macros/(s/)?<deployment-id>/exec` |
| Redirect policy | At most two redirects; every destination must be either the approved Apps Script `exec` path on `script.google.com` or exactly `https://script.googleusercontent.com/macros/echo` on port 443 with a non-empty `user_content_key` query parameter (an optional `lib` parameter is tolerated), and without credentials, fragment, duplicate key, extra query key, or traversal segment |
| Timeout | 10 seconds for the list request and at most 10 seconds for each relay request; one synchronization run processes at most 50 relay attempts within a strict 30-second image window, and every relay timeout is capped by the remaining window |
| Maximum response | 5 MiB for the list response, 8 MiB for the base64 relay response; both are checked from `Content-Length` and while streaming |
| Stored photo size | 5 MiB per guest photo, 5 MiB per transformer photo, 2 MiB per avatar |
| OpenStreetMap tile URL | Frontend public runtime/build configuration; contains no secret |

The runtime accepts one inline or one file-backed source per token and rejects both forms together. The Compose contract forwards both `*_FILE` variables and mounts the operator-managed secrets directory read-only under `/run/secrets`; in production, one list-token source is required whenever `GOOGLE_FORM_APPS_SCRIPT_URL` is configured and may be absent otherwise, while the relay-token source may always remain absent.

There is no `localhost`/development fallback, demo endpoint, hard-coded public script URL, or static guest seed in the production path.

## 4. Payload validation contract

The implemented upstream envelope is a JSON array. Each object is validated independently:

1. The response must be valid JSON and the top-level value must be an array.
2. Accepted source-key aliases are checked for timestamp, source ID, guest name, officer name, phone, customer ID, and purpose.
3. Guest name is required, trimmed, and at most 200 characters.
4. Officer name is optional for legacy responses, trimmed, and at most 200 characters. A non-empty upstream value updates an existing visit without changing its fingerprint.
5. Phone is required and must contain 9–15 digits after non-digit characters are removed. The original string is preserved, so leading zeros are not lost.
6. Purpose is required, trimmed, and at most 1,000 characters.
7. Customer ID is optional and bounded to 64 characters; it is never invented.
8. Source timestamp text is bounded to 100 characters. A parseable value becomes `timestamp`; an unparseable value leaves `timestamp: null` and preserves `timestampRaw`.
9. Source record ID is optional and preserved when supplied.
10. Unknown fields are ignored rather than becoming canonical columns.
11. Malformed records are counted/reported and are never replaced with a placeholder.
12. Optional photo fields (`imageStatus`, the `images` array of `{ fileId }`, and `imageErrorCode`) are validated separately from the visit fields. A response may carry multiple photos. The list payload carries no photo name, MIME type, or size; those are derived from the relay response when the backend fetches each photo. They never influence `syncFingerprint`, so a photo cannot create or split a visit, and a per-photo relay/storage failure is isolated from the other photos and from the guest record.

The canonical Apps Script source is in
[`integrations/google-apps-script`](../../integrations/google-apps-script/README.md).
It returns the guest list as a top-level JSON array and keeps the photo branch
separate. The repository's tolerant key aliases are an implemented
compatibility behavior, not proof that a real deployment has been
contract-tested.

## 5. Idempotency and fingerprinting

```mermaid
flowchart LR
    A["Validated source record"] --> B["Canonicalize timestamp raw,\nguest name, and phone digits"]
    B --> C["Length-delimit fields\nwith v2 prefix"]
    C --> D["SHA-256 fingerprint"]
    D --> E{"Fingerprint exists?"}
    E -->|Yes| F["Skip duplicate\ncount duplicateSkipped"]
    E -->|No| G["Insert new record\ncount insertedCount"]
```

- The version-2 fingerprint covers normalized source timestamp text, guest name, and phone digits.
- Field values are length-delimited and versioned so separator ambiguity cannot create a collision.
- The unique MongoDB index on `syncFingerprint` is the final duplicate defense.
- A repeated synchronization of unchanged source rows produces no additional guest documents.
- The source visit timestamp and server synchronization time remain separate fields. `syncedAt` is never copied into `timestamp`.

## 6. Failure behavior

| Condition | HTTP/result | Data behavior |
|---|---|---|
| Integration configuration absent/invalid | `503 DEPENDENCY_UNAVAILABLE` | No fetch and no insert |
| Guest-list token absent | `503 GOOGLE_FORM_LIST_TOKEN_NOT_CONFIGURED` | No fetch and no insert |
| Upstream rejects the guest-list token | `502 UPSTREAM_AUTH_FAILED` | No fetch result is parsed and no insert |
| Upstream list authentication is not configured | `503 UPSTREAM_AUTH_NOT_CONFIGURED` | No fetch result is parsed and no insert |
| DNS/TLS/connect/read timeout | `504 UPSTREAM_TIMEOUT` | No partial fallback records |
| Upstream non-success/invalid shape/body | `502 UPSTREAM_INVALID_RESPONSE` | No unvalidated record is inserted |
| Redirect outside the official Google echo shape | `502 UPSTREAM_INVALID_RESPONSE` | No fetch of the redirected target and no insert |
| One malformed record | `200` summary with `rejectedCount` when the enclosing array is valid | Valid records may be inserted; malformed record is not |
| Existing fingerprint | `200` summary with duplicate counts | No duplicate insert |
| Relay token not configured | `200` summary with `imageFailedCount` and `imageErrorCode: "IMAGE_RELAY_NOT_CONFIGURED"` | Guest record is kept; no photo is stored |
| Photo relay unreachable, timed out, or invalid | `200` summary with `imageFailedCount` | Guest record is kept with `imageStatus: "failed"`; the next synchronization retries |
| Local upload-volume write failed | `200` summary with `imageFailedCount` and internal `imageErrorCode: "IMAGE_STORAGE_ERROR"` | Guest record is kept; the partial file is removed best-effort; later images continue and the next synchronization retries |
| Photo already stored and unchanged | `200` summary with `imageSkippedCount` | No relay request and no new file |
| Relay attempt or image-time budget exhausted | `200` summary with `imageDeferredCount` | Guest record is kept with `imageStatus: "failed"` and `imageErrorCode: "IMAGE_SYNC_DEFERRED"`; the next synchronization retries |
| MongoDB unavailable | `503 DEPENDENCY_UNAVAILABLE` | No false success summary |
| CSRF/origin/role failure | `403 CSRF_FAILED` or `403 FORBIDDEN` | No fetch/insert |

The `imageErrorCode` values named in this table are internal guest-row diagnostics, not HTTP API envelope codes. Relay and local-storage failures normally complete the enclosing list synchronization as HTTP `200` and increment `imageFailedCount`; work skipped because the aggregate image budget is exhausted increments `imageDeferredCount`.

The current implementation inserts no static fallback guest.

## 7. OpenStreetMap integration

```mermaid
flowchart LR
    SPA["Leaflet map"] -->|"GET tile resource"| OSM["OpenStreetMap tile service"]
    API["Backend dashboard/map GeoJSON"] --> SPA
    OSM -->|"Tile image"| SPA
    SPA --> Popup["Transformer popup and detail action"]
```

- Leaflet consumes backend GeoJSON `FeatureCollection` data.
- Backend coordinates are longitude-first; the frontend does not swap them.
- Only valid point features receive markers.
- OpenStreetMap attribution remains visible.
- Tile failure shows a map error state; it does not create fake transformer positions or alter canonical data.
- A custom/internal tile service may be selected later, but attribution and data-order rules remain unchanged.

## 8. Security and privacy

1. The Google endpoint is absent from frontend source maps, bundles, API responses, and browser storage.
2. The outbound request is HTTPS-only and validates every redirect destination.
3. Response size and timeout bound the upstream operation.
4. Logs/responses contain counts and safe errors, not full guest datasets or upstream bodies.
5. Guest/customer PII access, export, audit, and retention require the still-unapproved policy.
6. The guest-sync route has a dedicated per-user/per-address rate limiter and single-flight coordination, so a request burst cannot multiply upstream calls or database writes.
7. The repository guest-photo design avoids public sharing links: the Apps Script source requests no public permission and never copies photos, the relay branch requires its independent token, the backend stores a local copy, and the browser can read only that local copy through the authenticated admin endpoint. The relay reads the original uploads in place, so their existing Drive sharing state remains an operator-owned inspection item.
8. The guest-list branch also requires its own shared token, so knowing the deployment URL is not enough to read guest PII.
9. The list token, the relay token, and the upstream file id are never serialized into an API response, a log line, or an export file.

## 9. Verification boundary

Integration tests use mocked upstream payloads to prove valid insert, duplicate
skip, malformed-row rejection, no fallback insert, response limits,
redirect/host validation, timeout/error behavior, single-flight coalescing of
concurrent requests, the dedicated rate ceiling, retry after a failed
synchronization, private guest-photo storage and retrieval, guest-photo failure
isolation, and the transformer photo upload/replace/delete lifecycle.

They do not prove that the protected Apps Script deployment is reachable,
approved, or compatible, and they do not prove the real Google account's Drive
behavior beyond the smoke test that has been run. A protected deployment is
published and a real synthetic photo has been relayed and stored end to end,
but operator approval, Script Property provisioning and rotation, and
inspection of the real Drive sharing state on the original uploads remain
required before the protected path can be declared production-proven.
