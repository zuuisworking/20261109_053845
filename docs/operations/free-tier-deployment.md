# Free-Tier Deployment - Cloudflare Pages, Render Free, MongoDB Atlas, Google Drive

This guide describes the zero-cost topology for a SIGAP ULP Labuhan demo or
internal operation. It is not a replacement for the production release gates in
[production-release.md](production-release.md); Render Free sleeps after 15
minutes without traffic and MongoDB Atlas M0 is capped at 512 MB.

```mermaid
flowchart LR
    Browser["Browser"] -->|"HTTPS"| Pages["Cloudflare Pages\nstatic SPA + Pages Function /api/*"]
    Pages -->|"HTTPS + X-Forwarded-*"| Render["Render Free\nDocker backend"]
    Render -->|"MongoDB protocol"| Atlas[("MongoDB Atlas M0\nSingapore, 512 MB")]
    Render -->|"Drive API v3"| Drive[("Google Drive\nprivate folder")]
    Render -.->|"HTTPS, server-only token"| GAS["Google Apps Script\noptional: guest synchronization"]
```

## 1. Components and repository files

| Component | Free service | Repository configuration |
|---|---|---|
| Frontend | Cloudflare Pages | `frontend/` built to `frontend/dist` |
| Frontend security | `frontend/assets/_headers` | CSP, `nosniff`, Referrer-Policy, Permissions-Policy |
| Same-origin API proxy | Cloudflare Pages Function | `functions/api/[[route]].js`, `BACKEND_ORIGIN` env |
| Backend | Render Free Web Service (Docker) | `render.yaml`, `backend/Dockerfile` |
| Database | MongoDB Atlas M0 (Singapore) | `MONGODB_URI` |
| Images | Google Drive API v3 | `IMAGE_STORAGE=drive`, `GOOGLE_DRIVE_*` |
| Keep-alive | cron-job.org / UptimeRobot | HTTP GET to `https://<render>/api/health` every 10 minutes |

The Pages proxy keeps the browser on a single origin (`https://<pages>.pages.dev`):
the `SameSite=Lax` session cookie, CSRF `Origin` checks, and the CSP
`connect-src 'self'` all work without cross-domain CORS.

## 2. MongoDB Atlas M0

1. Create a free MongoDB Atlas account, then create a project and an **M0** cluster.
2. Choose the **AWS Singapore (ap-southeast-1)** provider/region when available.
3. Create an application-only database user with a strong random password.
4. Under **Network Access**, allow `0.0.0.0/0`. Render Free does not provide a
   static egress IP; protect the database with strong credentials and never
   share the URI.
5. Copy the `mongodb+srv://...` connection string and ensure the database name
   in the URI path is `sigap_ulp_labuhan` (or another deliberate name).
6. URL-encode special characters in the password before placing it in the URI.

Store the URI only in the Render environment and, when migrating, in a local
ignored file (for example `.env.deploy`) or a temporary shell environment. Never
commit or print its value.

## 3. Google Drive (human-account OAuth)

Service accounts have no Drive storage quota and cannot own files in a personal
My Drive. For a personal Gmail account use **OAuth** mode; uploads are owned by
your Google account and count against that account's Drive quota. Service
account mode only fits a Google Workspace Shared Drive.

1. In Google Cloud Console, create a free project and enable the **Google Drive API**.
2. Create a private Drive folder named e.g. `SIGAP Uploads`. Copy the **folder
   ID** from the folder URL (`https://drive.google.com/drive/folders/<FOLDER_ID>`),
   not the full URL.
3. Configure the **Google Auth Platform / OAuth consent screen**:
   - User type: External.
   - Add the `https://www.googleapis.com/auth/drive` scope.
   - Add your Google account as a test user.
   - Publish the app to **In production** so the refresh token does not expire
     after 7 days. Public verification is not required for personal use; ignore
     the "unverified app" warning when granting access.
4. Create an **OAuth client ID** of type **Web application**. Add the authorized
   redirect URI `https://developers.google.com/oauthplayground`. Save the client
   ID and client secret.
5. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground),
   open the gear icon, check **Use your own OAuth credentials**, and enter the
   client ID and client secret.
6. In Step 1, enter the scope `https://www.googleapis.com/auth/drive`, click
   **Authorize APIs**, choose the Google account that owns the folder, and
   approve access.
7. In Step 2, click **Exchange authorization code for tokens** and copy the
   **Refresh token**. This refresh token is a secret.
8. Set the backend environment:
   - `IMAGE_STORAGE=drive`
   - `GOOGLE_DRIVE_AUTH=oauth`
   - `GOOGLE_DRIVE_FOLDER_ID=<FOLDER_ID>`
   - `GOOGLE_OAUTH_CLIENT_ID=<CLIENT_ID>`
   - `GOOGLE_OAUTH_CLIENT_SECRET=<CLIENT_SECRET>`
   - `GOOGLE_OAUTH_REFRESH_TOKEN=<REFRESH_TOKEN>`

For a Google Workspace Shared Drive: set `GOOGLE_DRIVE_AUTH=service_account`, add
the service account as a Shared Drive member, set
`GOOGLE_SERVICE_ACCOUNT_KEY_B64` to the base64-encoded single-line service
account JSON key, and use a folder ID inside that Shared Drive.

## 4. Cloudflare Pages

1. In the Cloudflare dashboard, go to **Workers & Pages > Create > Pages >
   Connect to Git** and select the repository `zuuisworking/20261109_053845`.
2. Configure the build:
   - Framework preset: Vite (or None).
   - Build command: `npm --prefix frontend ci && npm --prefix frontend run build`
   - Build output directory: `frontend/dist`
   - Root directory: `/`
   - Build environment variable: `NODE_VERSION=22.13.0`
3. Deploy and record the production URL, e.g. `https://sigap-ulp-labuhan.pages.dev`.
4. After the Render backend is live (section 5), open **Settings > Variables and
   Secrets > Production** and add `BACKEND_ORIGIN` with the Render origin without
   a trailing path, e.g. `https://sigap-ulp-labuhan.onrender.com`.
5. Trigger a redeploy (Retry deployment or push a commit) so the Pages Function
   reads the environment variable. Without `BACKEND_ORIGIN`, `/api/*` responds
   with `503 PROXY_NOT_CONFIGURED`.

The root `functions/` directory is automatically published as a Pages Function,
and Vite (`publicDir: 'assets'`) copies `frontend/assets/_headers` to
`frontend/dist/_headers`.

## 5. Render Free

1. Create a Render account, connect GitHub, then choose **New > Blueprint** and
   select this repository (branch `main`). Render reads `render.yaml`.
2. When prompted, fill in the environment variables:
   - `MONGODB_URI` = the Atlas connection string.
   - `CLIENT_URL` = the Cloudflare Pages production URL (HTTPS, exact origin
     without a trailing slash).
   - `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_OAUTH_CLIENT_ID`,
     `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN`.
   - Optional: `GOOGLE_FORM_APPS_SCRIPT_URL`, `GOOGLE_FORM_LIST_TOKEN`,
     `GOOGLE_FORM_IMAGE_RELAY_TOKEN` when guest synchronization is enabled. If
     the Apps Script URL is blank, the guest-list token may also be blank.
3. The Blueprint generates `SESSION_SECRET` automatically. Confirm the service
   uses the Free plan, Singapore region, Dockerfile `./backend/Dockerfile`,
   context `.`, and health check `/api/ready`.
4. After a successful deploy, record the `https://<service>.onrender.com` URL,
   then complete `BACKEND_ORIGIN` in Cloudflare Pages (section 4).
5. Verify from a browser or curl:
   - `GET https://<render>/api/health` -> `200`.
   - `GET https://<render>/api/ready` -> `200` with `database: connected`.
   - `GET https://<pages>/api/health` -> `200` through the Pages proxy.

## 6. Render Free keep-alive

Render Free sleeps after 15 minutes without traffic. Create an HTTP GET monitor
to `https://<render>/api/health` every 10 minutes on cron-job.org or UptimeRobot
free tier. This endpoint does not touch MongoDB and requires no authentication.
Never put a token or secret in the monitor URL.

## 7. Administrator and data

For a new database, create the initial administrator from a local machine with a
temporary environment (never print the password):

```bash
MONGODB_URI="<ATLAS_URI>" \
INITIAL_ADMIN_ID="<id>" \
INITIAL_ADMIN_USERNAME="<name>" \
INITIAL_ADMIN_PASSWORD="<strong-password>" \
npm run seed:admin
```

To copy local data from `mongodb://127.0.0.1:27017/sigap_ulp_labuhan` to Atlas,
use `mongodump` followed by `mongorestore` with the Atlas URI from a temporary
environment. Local image files under `storage/uploads/` are not copied to Google
Drive automatically; re-upload images or copy the files into the Drive
subfolders `avatars/`, `transformers/`, and `guests/` with the same file names.

## 8. Final checks

- Log in at `https://<pages>.pages.dev`; the `Secure` session cookie is stored.
- Load the dashboard, transformer list, customers, guests, and map.
- Upload a transformer photo, an avatar, and a guest photo; the files appear in
  the private Drive folder and still render after a backend restart.
- Guest Google Form synchronization (if enabled) works and guest photos are
  stored.
- `GET /api/ready` through the Pages domain returns `database: connected`.
- Render logs never contain tokens, the database URI, or credential contents.
