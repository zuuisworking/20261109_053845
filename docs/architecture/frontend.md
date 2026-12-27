# Implemented Frontend Architecture — SIGAP ULP Labuhan

**Status:** Repository frontend implementation as reconciled on 16 December 2026. It describes the current React/Vite/TypeScript behavior and does not claim an approved production release or an unconditional pixel-identical match to the supplied HTML.
**Contracts:** [API contract](../api/overview.md), [system architecture](overview.md), [ADR-0001](../decisions/ADR-0001-react-vite-frontend.md).

## 1. Implemented stack and boundaries

| Item | Implemented state |
|---|---|
| Framework | React 19 |
| Build tool | Vite 8 |
| Language | TypeScript 7 with strict type checking |
| Styling | Tailwind CSS 4 and local PLN visual assets |
| Map | Leaflet 1.9 with OpenStreetMap tiles |
| API access | Central typed client in `frontend/src/services/api.ts` |
| Runtime normalization | Defensive normalizers in `frontend/src/services/contracts.ts` |
| Unit/component tests | Vitest + React Testing Library |
| Browser verification | Playwright end-to-end and visual tests |
| Browser persistence | No canonical master-data store in `localStorage`/`sessionStorage`; session/CSRF remain cookies |

The frontend consumes the API as the canonical source. It does not ship the protected ground-truth files, MongoDB data, the Google Apps Script endpoint, or raw session tokens.

## 2. Component architecture

```mermaid
flowchart TB
    subgraph Entry["Application entry"]
        Main["main.tsx"]
        App["App.tsx and authenticated shell"]
        Auth["Auth context/provider"]
        Toast["Notification/confirm provider"]
        Api["Typed API client"]
    end

    subgraph Layout["Authenticated shell"]
        DashboardLayout["Dashboard layout\nsidebar, header, navigation"]
        Login["Login view"]
        Profile["Profile/password/admin modals"]
    end

    subgraph Views["Operational views"]
        OverviewView["Dashboard view\nperiod summary, anomalies, map"]
        TransformerView["Transformer management\nfilter, table, pagination"]
        CustomerView["Data Pelanggan\nCRUD, search, pagination, import/export"]
        GuestView["Daftar Tamu\nread-only sync, server pagination, export"]
        ImportView["Import preview/commit modal"]
        ExportView["Export modal"]
    end

    subgraph Components["Reusable presentation"]
        UI["Buttons, inputs, tables, cards"]
        Modal["Dialogs and confirmations"]
        Map["Leaflet GeoJSON map"]
        Form["Typed forms and validators"]
    end

    Main --> App
    App --> Auth
    App --> Toast
    Auth --> Api
    Toast --> Api
    App --> Login
    App --> DashboardLayout
    DashboardLayout --> OverviewView
    DashboardLayout --> TransformerView
    DashboardLayout --> CustomerView
    DashboardLayout --> GuestView
    DashboardLayout --> ImportView
    DashboardLayout --> ExportView
    DashboardLayout --> Profile
    Views --> Components
    CustomerView --> UI
    CustomerView --> Form
    GuestView --> UI
    ImportView --> Form
    TransformerView --> Map
    OverviewView --> Map
```

## 3. API-driven data flow

```mermaid
sequenceDiagram
    autonumber
    actor User as Operator
    participant View as Feature view
    participant Client as Typed API client
    participant Normalize as Contract normalizer
    participant API as Backend /api/v1

    User->>View: Search, filter, page, or edit
    View->>Client: Typed endpoint + query parameters
    Client->>API: Fetch with credentials and required headers
    API-->>Client: JSON envelope or file response
    Client->>Normalize: Canonical resource/value
    Normalize-->>View: Typed data + pagination/counts
    View-->>User: Render result and pagination metadata
```

- Components do not construct undocumented URLs or response shapes.
- The API client owns URL/query/body serialization, credentials, CSRF attachment, response parsing, error normalization, and file downloads.
- Feature views own query and interaction state.
- List requests use server-side pagination. The browser does not fetch all 1,238 transformers, the 68,742-customer population, or the full guest population to filter locally.
- Search inputs are debounced. Feature requests use `AbortController` and an active-response guard so an obsolete response does not replace a newer view.

## 4. Authentication and CSRF client flow

```mermaid
sequenceDiagram
    autonumber
    participant User as Operator
    participant Login as Login form
    participant Client as API client
    participant Auth as Auth context
    participant API as Backend

    User->>Login: Enter admin ID and password
    Login->>Client: Submit credentials
    Client->>API: POST /auth/login with credentials
    API-->>Client: Session/CSRF cookies + user data
    Client-->>Auth: Normalized user
    Auth-->>User: Authenticated shell
    User->>Client: Trigger unsafe operation
    Client->>Client: Read sigap_csrf cookie
    Client->>API: Request + session cookie + X-CSRF-Token
    alt Session/CSRF/origin valid
        API-->>Client: Success envelope
        Client-->>User: Updated view
    else Authentication/CSRF expired or rejected
        API-->>Client: 401/403 error envelope
        Client-->>Auth: Unauthorized or CSRF event
        Auth-->>User: Clear protected state or require sign-in
    end
```

Client rules:

1. Use `credentials: "include"` for API requests.
2. Read the same-origin `sigap_csrf` cookie from `document.cookie` for every unsafe request and copy it to `X-CSRF-Token`. The token is never returned by the API in JSON, never kept in module/component state, and never written to `localStorage`/`sessionStorage`.
3. Do not read or persist the HttpOnly `sigap_session` cookie from JavaScript.
4. On `401`, clear user/session state and return to the login view; the client does not retry indefinitely.
5. On `403 CSRF_FAILED`, never retry the rejected state-changing request. The auth context performs one safe `/auth/me` refresh and otherwise requires a deliberate sign-in.
6. Do not log cookies, passwords, CSRF tokens, or unredacted customer PII.

## 5. State and browser persistence

| Data class | Browser policy |
|---|---|
| Transformer/customer/guest master data | Fetch from API; never use browser storage as authority |
| Dashboard/map data | In-memory view state; API remains authoritative |
| Import preview | Hold only the opaque job ID, one-time preview token, and summary needed for review; server job is authoritative |
| Session/CSRF | Browser-managed cookies under the API rules; session token is HttpOnly |
| User profile | In-memory authenticated state, refreshed from `/auth/me` |
| Filters/pagination | In-memory view state |

A browser cache may reduce repeat reads but cannot create, alter, or silently replace a canonical server record.

## 6. API client and normalization contract

```mermaid
flowchart LR
    A["Typed endpoint request"] --> B["URL/query/body serialization"]
    B --> C["Credentials + CSRF"]
    C --> D["Fetch"]
    D --> E{"HTTP status"}
    E -->|200/201| F["Parse JSON or blob"]
    F --> G["Canonical envelope fields\ndata, meta, counts"]
    G --> H["Resource normalizer"]
    E -->|4xx/5xx| I["Parse stable error envelope"]
    I --> J["ApiError\nstatus + code + details"]
```

The backend success contract is `{ "data": ... }`, with top-level `meta` for lists and top-level `counts` for transformer/anomaly lists. The frontend's internal `ApiEnvelope` also exposes compatibility fields such as `success`, `status`, and `message`; it derives them from the HTTP response and canonical payload rather than requiring them from the backend.

The client must:

- use the exact `page` and `pageSize` parameters (default 20, maximum 100 at the API boundary);
- read pagination totals from `meta`;
- preserve nullable canonical values;
- preserve backend error codes for user-facing decisions;
- normalize legacy-shaped responses defensively without changing the canonical backend contract; and
- download exports as blobs/files and surface server errors rather than saving an error page as CSV/XLSX.

## 7. Dashboard and period behavior

```mermaid
flowchart TD
    A["Dashboard period WBP/LWBP"] --> B["GET /dashboard?period=..."]
    B --> C["Selected-period summary"]
    B --> D["Both-period transformer summary"]
    B --> E["GeoJSON map points"]
    C --> F["Analyzable / not-analyzable counts"]
    C --> G["Pincang and overload previews"]
    E --> H["Leaflet map"]
```

- The dashboard sends the selected `wbp` or `lwbp` period to the API.
- The selected period drives the summary, anomaly counts/previews, and map statuses.
- `notAnalyzable` is the count of records lacking valid analysis eligibility for the selected period.
- The response's `transformers.periods` retains summaries for both periods; the frontend does not replace the selected-period summary with a WBP fallback.
- The dashboard consumes the backend GeoJSON `FeatureCollection` embedded in the response and normalizes only valid longitude/latitude points.

## 8. Transformer and measurement behavior

### 8.1 Transformer lists and anomalies

```mermaid
flowchart TD
    A["Transformer view"] --> B{"Semua / Pincang / Overload"}
    B -->|Semua| C["GET /transformers\npage, pageSize, q, period"]
    B -->|Pincang| D["GET /transformers/anomalies\ncategory=unbalanced"]
    B -->|Overload| E["GET /transformers/anomalies\ncategory=overloaded"]
    C --> F["items + meta + counts"]
    D --> F
    E --> F
```

- The “all” view uses the transformer list endpoint and its top-level `counts`.
- The anomaly views use `/transformers/anomalies`; they do not fetch the full transformer population and filter it in the browser.
- The frontend sends the selected period and a bounded search term.
- The response counts distinguish total, analyzable, not-analyzable, pincang, and overload.

### 8.2 Forms

- Transformer create/update requires an operator-entered name and sends nullable feeder, capacity text/numeric kVA, brand, grounding, GeoJSON location, and raw coordinate text independently. The dialog follows the supplied ground truth and does not show `brand`/`grounding` inputs; on edit their existing values are sent back unchanged so a `PUT` does not clear them.
- Transformer `PUT` is a full replacement; the form must not rely on omitted fields preserving old values.
- The **Beban RST** dialog follows `#modal-beban-trafo` in the supplied ground truth: WBP/LWBP comparison cards, four incoming metric cards, phase bars with an automatic recommendation, the PLN measurement table, and one inline manual form (period, date, grounding, R/S/T/N currents, R/S/T voltages). Loading and unbalance are recomputed from the incoming currents with the PLN formula also used by the backend (`nominalA = kVA × 1000 / (√3 × 400)`).
- Manual measurement writes require explicit R/S/T voltage and R/S/T/N incoming values for the selected period. Existing branches are displayed read-only and sent back unchanged so the replacement `PUT` does not drop them. An unmeasured period starts from the ground-truth defaults (0 A, 220 V, today's date).
- Measurement date is `YYYY-MM-DD`, time is `HH:mm`, and both remain empty/null unless entered. The dialog does not expose a time field; it re-sends the stored time so editing the currents does not clear it.
- Grounding is edited inside the measurement form (`Ada`/`Putus`). The transformer `PUT` runs only when the selected grounding differs from the stored value, and `brand` is always sent unchanged.
- The display preserves the strict analysis thresholds and null behavior documented in the [API contract](../api/overview.md#72-analysis-rules).

## 9. Leaflet and GeoJSON behavior

```mermaid
flowchart TD
    API["Backend dashboard/map GeoJSON"] --> Validate["Validate Point coordinates"]
    Validate --> Marker["Render marker and popup"]
    Marker --> Detail["Open transformer detail"]
```

- Backend coordinates are GeoJSON order `[longitude, latitude]`; the client does not reverse them.
- The audited canonical envelope is longitude `98.631590–98.731016`, latitude `3.639622–3.735425`.
- Only finite valid point features are rendered. The client does not geocode an address or invent a marker position.
- Popup attribution includes `© OpenStreetMap contributors`.
- A map/API failure does not replace canonical table/list data with fake records.

## 10. Customer, guest, import, and export behavior

### 10.1 Separate customer and guest pages

Customer master records and Google Form guest visits are separate populations. The frontend renders them on separate routes/pages rather than combining them in one table.

| Page/action | Implemented behavior |
|---|---|
| **Data Pelanggan** | Lists the customer population with server-side pagination and bounded search by customer ID, name, and address. It exposes create, edit, and delete actions; deletion remains `superadmin`-only. It also exposes the customer import and export controls. |
| **Daftar Tamu** | Renders a read-only guest table (No, Waktu Kunjungan, Nama Tamu, Nama Petugas, No. HP, ID Pelanggan, Keperluan/Keluhan, Foto Dokumentasi) with server-side search and pagination. It has no guest create, edit, delete, or import action. It may export the guest dataset because export does not mutate guest records. |
| Guest sync | The operator starts a manual backend synchronization; the browser sends only `{}`. It has no Apps Script URL field, token field, embedded Form URL, or direct Drive access. |
| Import preview | Uploads a transformer or customer file, shows total/valid/insert/update/unchanged/rejected counts and inline issues, retains the job/token, and requires an explicit commit. |
| Import commit | Binds the commit to the job ID and one-time preview token, shows the persisted result, and refreshes affected views. |
| Export | Selects transformer, customer, or guest data plus CSV/XLSX and applicable filters, downloads the server file, and surfaces server errors instead of saving an error response as a data file. |

The dashboard keeps **Total Pelanggan** and **Daftar Tamu** as separate counts and navigation targets. A customer search never filters the guest table, and a guest synchronization never creates or edits a customer record.

### 10.2 Profile avatar and transformer-photo lifecycle

- The profile modal uploads one optional avatar through the dedicated multipart endpoint. A successful replacement updates the protected avatar URL; the browser never reads or constructs a filesystem path.
- Transformer create/edit forms submit the canonical JSON record first and then use the dedicated multipart photo endpoint when a photo was selected. A photo-upload failure after a successful record save is reported as an error without discarding the saved transformer or misrepresenting the photo as stored.
- Transformer detail supports one replaceable photo: selecting a new file calls the upload/replace endpoint, and the delete action removes the stored photo only after explicit confirmation. JSON transformer updates neither create nor remove a photo.
- The frontend applies the shared JPEG/PNG/WebP and size limits, reports validation failures, and resets transient file state when a dialog closes or changes selection.

### 10.3 Guest `Foto Dokumentasi` column

The `Foto Dokumentasi` column renders the canonical `imageStatus` and stored-copy state without exposing an internal error code or a Drive reference:

- `available` with a stored copy: show a thumbnail button; selecting it opens the private preview dialog and loads the bytes from `GET /api/v1/guests/:id/image`;
- `failed`: show **Gagal Diambil**, so an operator can distinguish a failed relay/storage attempt from an absent photo; and
- `none`: show **Belum Ada Foto**.

The guest API exposes only the relative protected image URL and status. The upstream Drive file id, relay token, filesystem path, and internal `imageErrorCode` remain absent from browser-visible data.

### 10.4 Guest synchronization summary

After a manual synchronization, the **Daftar Tamu** page renders the backend summary as an operator-visible panel. It separates record outcomes (records fetched, inserted, duplicate, and rejected) from photo outcomes (photo attempts, stored copies, failures, unchanged skips, and budget deferrals). A failed or deferred photo count includes a retry notice. The typed client accepts only the documented summary fields, so an unexpected internal `imageErrorCode` is discarded and is never rendered.

## 11. Visual, accessibility, and resilience baseline

The supplied static HTML remains the visual/terminology reference. The implemented frontend preserves:

- Plus Jakarta Sans;
- the PLN blue/dark-blue/teal/yellow/red palette;
- responsive sidebar/header and the supplied login assets;
- dashboard cards, separate transformer, customer, and guest tables, filters, WBP/LWBP controls, modals, and notifications.

The acceptance statement is preservation of the supported states with documented visual evidence, not an unsupported claim that every rendered pixel is identical. The implemented UI also provides keyboard-operable dashboard cards, visible focus/pressed/disabled states, accessible form labels, modal accessibility handling, and distinct loading/empty/error states.

## 12. Frontend verification boundary

Frontend evidence consists of typecheck, production build, Vitest/component tests, Playwright end-to-end/visual tests, and API-contract coupling with the backend. The current evidence record must report actual test counts and environments. A local green frontend suite does not prove production deployment, production data migration, or external Google synchronization.
