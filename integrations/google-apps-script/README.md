# Google Apps Script — Canonical Guest Responses

This directory contains the canonical Apps Script web app used by the backend
guest synchronization. The script is bound to a Google Form and has two
branches:

1. **List branch (default)** — returns the Form responses as a **top-level JSON
   array**. It is not a debug object and is not wrapped in another envelope. It
   requires the `GOOGLE_FORM_LIST_TOKEN` shared secret, so the deployment URL
   alone does not expose guest data.
2. **Image relay branch (`action=image`)** — returns one base64-encoded photo
   and is protected by a separate `GOOGLE_FORM_IMAGE_RELAY_TOKEN` secret.

The script never writes to MongoDB, never copies photos into a Drive folder, and
never creates a public sharing permission for the photos.

## Canonical response contract

Each array element contains the canonical visit fields plus the optional photo
metadata:

| Field | Source |
|---|---|
| `Timestamp` | Form response timestamp, serialized as an ISO-8601 UTC string |
| `ID Tamu` | Stable Google Form response ID |
| `Nama Tamu` | Answer to the question titled `Nama Tamu` |
| `Nama Petugas` | Answer to the question titled `Nama Petugas`; empty when unanswered |
| `No HP` | Answer to the question titled `No HP` |
| `ID Pelanggan` | Answer to the question titled `ID Pelanggan`; empty when unanswered |
| `Keperluan` | Answer to the question titled `Keperluan` |
| `imageStatus` | `none`, `available`, or `failed` (aggregate across all photos) |
| `images` | Array of `{ fileId }`, one entry per uploaded photo; empty when there is no photo |
| `imageErrorCode` | Stable failure code when `imageStatus` is `failed` and no photo was stored |

Question titles are case-sensitive. The script does not invent a customer ID
or any other missing value.

The `Foto Dokumentasi` file-upload question accepts **multiple files**, so one
response can carry several photos. The list branch extracts each photo's Drive
file id straight from the Form answer and lists them under `images[].fileId`
**without any Drive work** — no bytes are read and no file is copied during the
list request. The `image*` fields never take part in the backend fingerprint. A
visit that was synchronized without a photo can therefore receive its photo in
a later synchronization without creating a duplicate guest, and an individual
photo that fails to relay does not discard the guest or the other photos.

Photo bytes are fetched lazily: the backend calls the relay branch once per
`images[].fileId` inside its own photo budget, and the relay reads the original
Form upload on demand.

## 1. Prepare the bound Form

1. Create a Google Form for the guest book.
2. Add short-answer/text questions with these exact titles:
   - `Nama Tamu`
   - `Nama Petugas`
   - `No HP`
   - `ID Pelanggan`
   - `Keperluan`
3. Add one **file-upload** question titled `Foto Dokumentasi`, leave it
   optional, and turn on **Allow multiple files** so a visitor/officer can
   attach more than one photo (the canonical script lists every file id).
4. Make `Nama Petugas` required for new Form responses. The backend still
   accepts an empty value for legacy responses so existing visits are not
   rejected.
5. In the Form editor, open **Extensions → Apps Script**. This binds the script
   container to that Form.
6. Replace the generated `Code.gs` contents with `guestResponses.gs` from this
   directory. `appsscript.json` is the manifest for the V8 runtime, the
   `Asia/Jakarta` project time zone, and the Form/Drive OAuth scopes. The
   script uses `https://www.googleapis.com/auth/drive` because the documented
   `DriveApp.getFileById` method — used by the relay branch to read the
   original Form upload — requires that scope; review the permission prompt
   before authorizing.
7. Save the project and grant the requested Form and Drive access when
   prompted.

`ID Tamu` does not need a question. It is generated from the Form response ID.

## 2. Script Properties

| Property | Required | Purpose |
|---|---|---|
| `GOOGLE_FORM_LIST_TOKEN` | Yes | Shared secret for the guest-list branch. The backend sends it as the `token` query parameter of the default branch. Use an independent random value of at least 32 characters. |
| `GOOGLE_FORM_IMAGE_RELAY_TOKEN` | Yes, for the photo relay | Shared secret compared with the `token` query parameter of the `action=image` branch. Use a second, independent random value of at least 32 characters. |

A former `GOOGLE_FORM_IMAGE_FOLDER_ID` property is no longer used: the script
never copies photos into a Drive folder. If it is still set, it is simply
ignored.

Set the properties under **Project Settings → Script Properties**. The same
values must be configured on the backend as `GOOGLE_FORM_LIST_TOKEN` and
`GOOGLE_FORM_IMAGE_RELAY_TOKEN` (each also accepts a `*_FILE` variant).

Both tokens are compared through fixed-size SHA-256 digests and are never
returned to the caller. Because Apps Script web apps do not receive custom
request headers reliably, the token travels as a query parameter; treat it as a
secret, rotate it together with the backend value, and never paste it into an
issue, screenshot, or log.

## 3. Deploy the web app

1. In Apps Script, select **Deploy → New deployment**.
2. Select **Web app** as the deployment type.
3. Set **Execute as** to the account that owns the Form. The script needs that
   identity to read the Form answers and the uploaded files behind them.
4. Set **Who has access** to the level allowed by the deployment policy. The
   backend calls the deployment without an interactive Google login, so the
   deployment cannot require a per-user Google login.
5. Deploy and copy the web-app URL. It must have this shape:

   ```text
   https://script.google.com/macros/s/<deployment-id>/exec
   ```

6. Configure the backend server-only environment variables:

   ```dotenv
   GOOGLE_FORM_APPS_SCRIPT_URL=https://script.google.com/macros/s/<deployment-id>/exec
   GOOGLE_FORM_LIST_TOKEN=<same-value-as-the-list-script-property>
   GOOGLE_FORM_IMAGE_RELAY_TOKEN=<same-value-as-the-image-script-property>
   ```

7. After every code or Form change, publish a **new version** of the
   deployment. Editing the script without redeploying keeps the old version
   live.

Do not use a `dev` or `view` deployment URL. Do not put this URL, the token,
or a Drive file id in frontend code, browser storage, or client-visible API
responses. The `script.googleusercontent.com/macros/echo?...` URL is an
ephemeral redirect target; it changes on every request and must never be
stored in configuration.

## 4. Smoke test the deployment

Submit one test Form response first. A preview response is not counted by
`getResponses()`; only a submitted response appears in the list.

### 4.1 List branch

```bash
export GOOGLE_FORM_APPS_SCRIPT_URL='https://script.google.com/macros/s/<deployment-id>/exec'
export GOOGLE_FORM_LIST_TOKEN='<same-value-as-the-list-script-property>'

# A request without the token must be rejected and must not return guest data.
# Do not use curl -f here: it suppresses the HTTP error body that proves the
# canonical UNAUTHORIZED response shape.
curl -sSL -i "$GOOGLE_FORM_APPS_SCRIPT_URL"

# The authenticated request returns the canonical array.
curl -fsSLG "$GOOGLE_FORM_APPS_SCRIPT_URL" \
  --data-urlencode "token=$GOOGLE_FORM_LIST_TOKEN" > guest-responses.json
```

The unauthenticated request must return `{"error":"UNAUTHORIZED"}` and must not
read the Form. The authenticated response body must start with `[` and parse as
an array. Verify the shape and canonical field names:

```bash
node <<'NODE'
const fs = require('node:fs');
const rows = JSON.parse(fs.readFileSync('guest-responses.json', 'utf8'));
const expected = [
  'Timestamp',
  'ID Tamu',
  'Nama Tamu',
  'Nama Petugas',
  'No HP',
  'ID Pelanggan',
  'Keperluan',
  'imageStatus',
  'images',
  'imageErrorCode',
];

if (!Array.isArray(rows)) {
  throw new Error('Expected a top-level JSON array');
}
if (!rows.length) {
  throw new Error('Expected at least one test response');
}
for (const row of rows) {
  for (const field of expected) {
    if (!Object.prototype.hasOwnProperty.call(row, field)) {
      throw new Error(`Missing canonical field: ${field}`);
    }
  }
}
console.log(`OK: ${rows.length} canonical guest response(s)`);
NODE
```

A normal Apps Script response may first redirect from `script.google.com` to
`script.googleusercontent.com/macros/echo`. The redirect includes a non-empty
`user_content_key` query parameter and may include Google's `lib` parameter.
The backend permits only that official HTTPS host/path and query shape, with a
maximum of two redirects.

### 4.2 Image relay branch

Use the `fileId` of a photo from a response that actually has one (each entry
of the response's `images` array):

```bash
FILE_ID='<images[0].fileId-from-the-list>'
curl -fsSLG "$GOOGLE_FORM_APPS_SCRIPT_URL" \
  --data-urlencode 'action=image' \
  --data-urlencode "fileId=$FILE_ID" \
  --data-urlencode "token=$GOOGLE_FORM_IMAGE_RELAY_TOKEN" | head -c 120
```

Expected result: a JSON object with `mimeType`, `size`, and `base64`. A wrong
or missing token returns `{"error":"UNAUTHORIZED"}`; an unknown file id
returns `{"error":"FILE_NOT_FOUND"}`.

The relay reads the original upload in place; no copy is created. The photos
keep whatever sharing state their original Google Drive storage has, so the
only protection against unauthorized reads is the relay token plus the fact
that `DriveApp` only reaches files the executing account can read. Do not
share the underlying Form upload folder publicly.

### 4.3 Backend synchronization

1. Restart the backend so the new environment values are loaded.
2. Login as `admin` or `superadmin`, open **Daftar Tamu**, and press
   **Sinkronkan GForm**.
3. The first run must report `insertedCount: 1` for the synthetic response and
   `imageStoredCount: 1` when the response carries a photo.
4. Run the synchronization again. It must report `insertedCount: 0` and a
   larger `duplicateCount`; the guest document and its photo must not be
   duplicated.
5. Delete the synthetic response or the synthetic guest document afterwards if
   the data must not remain in the operational database.

Invalid redirects, an invalid JSON envelope, a timeout, or a response larger
than 5 MiB fail without inserting any guest row. The backend timeout remains
10 seconds. A failed photo download keeps the guest row, reports
`imageFailedCount`, and is retried by the next synchronization.

## 5. Account and operational notes

- **Personal Gmail vs Workspace.** The photo branch needs the script to be
  able to read the Form answers and the uploaded files behind them. Verify that
  on the actual account before release. If the account cannot provide read
  access to the uploads, keep the list branch and disable the photo relay
  (`GOOGLE_FORM_IMAGE_RELAY_TOKEN` left empty) instead of falling back to a
  public share link.
- **OAuth scope.** `appsscript.json` requests the full
  `https://www.googleapis.com/auth/drive` scope because `DriveApp.getFileById`
  requires it. Use an account that is dedicated to this Form, review the
  authorization prompt, and re-check the granted scopes after every manifest
  change.
- **Quotas.** `form.getResponses()` reads every response on every call, and the
  lazy list branch itself performs no Drive work; only the relay branch reads
  upload bytes, once per photo, inside the backend's separate photo budget.
  Large guest books therefore increase list execution time slowly; monitor the
  Apps Script execution log. The backend caps one synchronization run at 50
  relay attempts and a 30-second image-processing window; deferred photos are
  retried by the next synchronization.
- **File size.** The script and the backend both reject files above 5 MiB and
  accept JPEG, PNG, and WebP only. The MIME type is derived from the file
  signature, not from the upload metadata.
- **Rotation.** Rotating either token requires updating the Script Property and
  the matching backend environment value together. The backend treats a missing
  image-relay token as a failed photo relay, while a missing list token fails
  the whole synchronization with `503` before any upstream request.

## 6. Related repository documents

- [Guest API contract](../../docs/api/overview.md#10-guests-and-google-synchronization)
- [Integration architecture](../../docs/architecture/integrations.md)
- [ADR-0007](../../docs/decisions/ADR-0007-google-form-sync-integration.md)
- [Development setup](../../docs/development/setup.md)
