# Render Environment Variables (`ecr-system-web`)

Production environment reference derived directly from source code. **No secret values are included here.** Never commit or paste secrets into tickets/chats.

---

## 1. Complete Environment Variable Reference

Every environment variable actively read in `ecr-system/src/` and `frontend/src/`. Values that depend on external dashboards or live services are marked `UNVERIFIED`.

| Name | Required? | Secret? | Correct value (non-secrets only) | What breaks if wrong | Code file and line |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Yes | No | `production` | Enables `synchronize: true` in TypeORM (schema drift/data risk), disables prod SSL guards, logs full queries and error messages | `ecr-system/src/app.module.ts:40,43,94`; `ecr-system/src/config/data-source.ts:13`; `ecr-system/src/common/utils/postgres-ssl.ts:8`; `ecr-system/src/common/structured-logger.ts:7`; `ecr-system/src/common/filters/all-exceptions.filter.ts:69` |
| `PORT` | Optional (set by Render) | No | `3000` (Render may override at runtime) | Early boot HTTP server / NestJS binds wrong port and health check `/api/health/live` fails | `ecr-system/src/main.ts:30,109` |
| `DATABASE_URL` | Yes (boot fails if empty) | Yes | PostgreSQL URI with `sslmode=require` (Neon/Postgres) — `UNVERIFIED` in Render | Backend fails startup validation or cannot connect/run migrations | `ecr-system/src/app.module.ts:47,91`; `ecr-system/src/config/data-source.ts:9,11` |
| `DB_SSL_REJECT_UNAUTHORIZED` | Optional | No | Leave unset (do **not** set `false` in prod) | Setting `false` in production throws `[DATABASE_SSL_ERROR]` at startup unless an explicit secure `sslmode` is present | `ecr-system/src/app.module.ts:93`; `ecr-system/src/config/data-source.ts:12`; `ecr-system/src/common/utils/postgres-ssl.ts:20-26,56-62` |
| `DB_POOL_MAX` | Optional | No | Default `20` (tune to DB plan limits) | Pool exhaustion under load or hitting Neon/Postgres max connection limit | `ecr-system/src/app.module.ts:112` |
| `DB_POOL_IDLE_TIMEOUT_MS` | Optional | No | Default `30000` | Connections stay idle too long or churn unnecessarily | `ecr-system/src/app.module.ts:113` |
| `DB_POOL_CONN_TIMEOUT_MS` | Optional | No | Default `5000` | Slow cold-start DB connections time out too quickly or requests hang | `ecr-system/src/app.module.ts:114` |
| `JWT_SECRET` | Yes (boot fails if empty) | Yes | High-entropy random string — `UNVERIFIED` in Render | Boot fails if empty. **Changing it immediately logs out all users** and invalidates active password-reset tokens | `ecr-system/src/app.module.ts:47`; `ecr-system/src/auth/auth.module.ts:22`; `ecr-system/src/auth/strategies/jwt.strategy.ts:29`; `ecr-system/src/auth/auth.service.ts:124,183` |
| `JWT_EXPIRES_IN` | Optional | No | Default `8h` | Sessions expire too early or stay valid longer than intended | `ecr-system/src/auth/auth.module.ts:23` |
| `FRONTEND_URL` | Strongly recommended | No | Deployed ECR HTTPS origin (no trailing slash) — `UNVERIFIED` in Render | Falls back to `http://localhost:5173`, breaking links in workflow emails and password-reset emails | `ecr-system/src/notifications/notification.listener.ts:30`; `ecr-system/src/auth/auth.service.ts:131` |
| `EMAIL_PRIMARY_PROVIDER` | Optional | No | `gas` (use GAS HTTPS proxy as primary with SMTP fallback) | If `smtp` (or unset without valid GAS vars), Nodemailer connects directly to `smtp.gmail.com:587`, which times out / fails with `ENETUNREACH` on Render Free tier | `ecr-system/src/email/services/gmail-smtp.service.ts:149` |
| `EMAIL_FROM` | Yes (boot fails if empty) | No (treat as env-specific) | Exact Gmail/Workspace sender address owning `GMAIL_APP_PASSWORD` — `UNVERIFIED` in Render | Boot fails if empty; SMTP fallback rejects auth (`535`) if mismatched with `GMAIL_APP_PASSWORD`; appears as support email in templates | `ecr-system/src/app.module.ts:47`; `ecr-system/src/email/services/email.service.ts:70`; `ecr-system/src/email/services/gmail-smtp.service.ts:44`; `ecr-system/src/email/services/email-template.service.ts:121` |
| `EMAIL_FROM_NAME` | Optional | No | Default `Velan Metrology` | Cosmetic only (display name in `From` header and email footer/header) | `ecr-system/src/email/services/email.service.ts:71`; `ecr-system/src/email/services/email-template.service.ts:119` |
| `GMAIL_APP_PASSWORD` | Yes if GAS not configured; recommended for SMTP fallback | Yes | 16-char Google App Password for `EMAIL_FROM` (2FA required) — `UNVERIFIED` in Render | Boot fails if GAS is also missing; SMTP fallback fails with `535` if invalid/revoked | `ecr-system/src/app.module.ts:56,62`; `ecr-system/src/email/services/gmail-smtp.service.ts:45` |
| `GMAIL_SCRIPT_URL` | Yes when `EMAIL_PRIMARY_PROVIDER=gas` | Yes (keep private) | Deployed Google Apps Script Web App `/exec` URL (`Anyone` access) — `UNVERIFIED` in Render | GAS is disabled; code falls back to direct SMTP (`587`). Wrong URL returns HTTP error / invalid JSON | `ecr-system/src/app.module.ts:54`; `ecr-system/src/email/services/gmail-smtp.service.ts:32` |
| `GMAIL_SCRIPT_TOKEN` | Yes when `GMAIL_SCRIPT_URL` is set | Yes | Shared token matching Apps Script deployment — `UNVERIFIED` in Render | If missing, `gmail-smtp.service.ts:37-40` clears `scriptUrl = null` and silently disables GAS. If mismatched, GAS rejects requests as unauthorized (marked permanent / `CANCELLED`) | `ecr-system/src/app.module.ts:55`; `ecr-system/src/email/services/gmail-smtp.service.ts:22,33,37-40` |
| `GAS_REQUEST_TIMEOUT_MS` | Optional | No | Default `10000` (ms) | Slow Apps Script cold starts abort and trigger retries/fallback | `ecr-system/src/email/services/gmail-smtp.service.ts:186` |
| `EMAIL_QUEUE_CRON` | Optional | No | `"0 */4 * * *"` in `render.yaml` (code default `EVERY_30_MINUTES`) | Invalid cron expression logs an error and falls back to `EVERY_30_MINUTES`. Only controls stuck-job/fallback sweep (queue is normally event-driven) | `ecr-system/src/email/services/email-queue.service.ts:96-98` |
| `EMAIL_STUCK_THRESHOLD_MS` | Optional | No | Default `600000` (10 min) | Too low prematurely recovers active sends (risk of duplicates); too high delays recovery of orphaned `PROCESSING` rows | `ecr-system/src/email/services/email-queue.service.ts:159-161` |
| `SLOW_EMAIL_THRESHOLD_MS` | Optional | No | Default `3000` (ms) | Logging only (`[SLOW_OPERATION]` warnings) | `ecr-system/src/email/services/email.service.ts:461`; `ecr-system/src/email/services/email-queue.service.ts:803` |
| `SLOW_QUERY_THRESHOLD_MS` | Optional | No | Default `500` (ms) | Logging only (slow SQL warnings) | `ecr-system/src/common/typeorm-logger.ts:61` |
| `SLOW_API_THRESHOLD_MS` | Optional | No | Default `1000` (ms) | Logging only (slow HTTP warnings) | `ecr-system/src/common/interceptors/correlation.interceptor.ts:73` |
| `SLOW_NOTIFICATION_THRESHOLD_MS` | Optional | No | Default `1000` (ms) | Logging only (slow notification warnings) | `ecr-system/src/notifications/notification-retry.cron.ts:55`; `ecr-system/src/notifications/notifications.gateway.ts:186` |
| `RM_API_URL` | Recommended | No | `https://v-smart-backend.onrender.com` (code default + `render.yaml`; `UNVERIFIED` whether RM's live URL changed) | Outbound `POST /api/internal/ecr/material-pending` on `APPROVED` fails; RM does not get material-pending notifications | `ecr-system/src/notifications/notification.listener.ts:202,223` |
| `RM_INTERNAL_SECRET` | Recommended | Yes | Shared secret matching RM's expected `x-internal-secret` — `UNVERIFIED` in Render (code falls back to `ECR_INTERNAL_SECRET`, then a hardcoded fallback string — do not rely on it) | Outbound `APPROVED` webhook to RM fails with `401`/rejected if it disagrees with RM's server config | `ecr-system/src/notifications/notification.listener.ts:204-208` |
| `ECR_INTERNAL_SECRET` | Yes (for RM → ECR calls) | Yes | Shared secret matching RM's outbound `x-internal-secret` — `UNVERIFIED` in Render | **No fallback in guard:** if unset or mismatched, **all** RM → ECR internal calls (intake, component issue) return `401 Unauthorized` | `ecr-system/src/internal/guards/internal-secret.guard.ts:8`; `ecr-system/src/notifications/notification.listener.ts:206-207` |
| `CLOUDINARY_CLOUD_NAME` | Optional (required for attachments) | Yes (treat as private) | Cloudinary cloud name — `UNVERIFIED` in Render | Report attachment uploads/deletes fail | `ecr-system/src/attachments/cloudinary.service.ts:11` |
| `CLOUDINARY_API_KEY` | Optional (required for attachments) | Yes | Cloudinary API key — `UNVERIFIED` in Render | Report attachment uploads/deletes fail | `ecr-system/src/attachments/cloudinary.service.ts:12` |
| `CLOUDINARY_API_SECRET` | Optional (required for attachments) | Yes | Cloudinary API secret — `UNVERIFIED` in Render | Report attachment uploads/deletes fail | `ecr-system/src/attachments/cloudinary.service.ts:13` |
| `VITE_API_BASE` | Optional (build-time) | No | Leave unset (defaults to `/api` for same-origin serving) | Frontend sends API requests to the wrong base URL after `npm run build` | `frontend/src/services/apiClient.js:5` |

### Unused variables present in `.env.example` (do not need to be set in Render)
- `NOTIFICATION_RETRY_INTERVAL_MIN` — not read in code; `NotificationRetryCron` is a stub scheduled once per year (`ecr-system/src/notifications/notification-retry.cron.ts:36`).
- `RM_FRONTEND_URL` — not read in code.
- Commented-out legacy Cloudinary reads in `ecr-system/src/image-upload/image-upload.service.ts:12-14` are inactive; active uploads use `ecr-system/src/attachments/cloudinary.service.ts:11-13`.

---

## 2. "Change now" List for the Render Dashboard (in order)

Do these directly in **Render Dashboard → `ecr-system-web` → Environment**. Do not commit or paste secret values anywhere.

1. **`EMAIL_PRIMARY_PROVIDER`** → set to `gas`.
   - Status: Required immediately so ECR prefers the Google Apps Script HTTPS proxy instead of direct SMTP port `587`.
   - Side effects: None on users or RM.

2. **`GMAIL_SCRIPT_URL`** → confirm it is set to the deployed Apps Script Web App `/exec` URL (`Anyone` access).
   - Status: `UNVERIFIED` (cannot be verified from repo code).
   - Side effects: If blank or wrong, GAS cannot run and ECR falls back to SMTP (`587`).

3. **`GMAIL_SCRIPT_TOKEN`** → confirm it is set and matches the token checked inside the Apps Script deployment.
   - Status: `UNVERIFIED` (cannot be verified from repo code).
   - Side effects: If missing, `gmail-smtp.service.ts:37-40` silently disables GAS. If mismatched, emails fail as unauthorized and are marked `CANCELLED`.

4. **`EMAIL_FROM` and `GMAIL_APP_PASSWORD`** → confirm `EMAIL_FROM` matches the Gmail/Workspace account that generated the 16-char App Password (`GMAIL_APP_PASSWORD`).
   - Status: `UNVERIFIED`.
   - Side effects: Keeps the SMTP fallback valid (used if GAS quota trips or fails on paid Render plans).

5. **`FRONTEND_URL`** → confirm it is set to your live ECR HTTPS URL (no trailing slash).
   - Status: `UNVERIFIED`.
   - Side effects: If missing, workflow notification and password-reset emails link to `http://localhost:5173`.

6. **`RM_API_URL`** → confirm it matches the live RM / V-Smart backend base URL (no trailing slash; currently `https://v-smart-backend.onrender.com` in `render.yaml` and code fallback).
   - Status: `UNVERIFIED` (whether RM's live URL matches).
   - **RM App Warning:** Changing this to the wrong URL breaks outbound `APPROVED` → `/api/internal/ecr/material-pending` webhooks to the RM app.

7. **`ECR_INTERNAL_SECRET`** → confirm it is **explicitly set** in Render and matches the exact `x-internal-secret` header RM sends to ECR.
   - Status: `UNVERIFIED`. Note: it was previously missing from `render.yaml`, and `InternalSecretGuard` has **no fallback**.
   - **RM App Warning:** Changing this without updating RM's outbound secret at the same time immediately breaks RM → ECR calls with `401 Unauthorized`.

8. **`RM_INTERNAL_SECRET`** → confirm it is **explicitly set** in Render (do not rely on the hardcoded fallback in `notification.listener.ts:208`).
   - Status: `UNVERIFIED`.
   - **RM App Warning:** Must match what RM expects on `/api/internal/ecr/material-pending`; changing one side without the other breaks ECR → RM webhooks.

9. **`JWT_SECRET`** → **leave unchanged** unless rotating intentionally during a planned window. Confirm it is set to a strong secret.
   - Status: `UNVERIFIED` (strength/value cannot be checked from code).
   - **User Logout Warning:** Changing `JWT_SECRET` immediately invalidates every active session cookie/token (**logs all users out**) and breaks any outstanding password-reset links.

10. **Optional check — `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`** → verify present if report attachments are used in production.
    - Status: `UNVERIFIED`.

### After changing env vars
- Trigger a **redeploy** (Save Changes & Deploy in Render).
- Do **not** rely on `GET /api/email/health` alone when `GMAIL_SCRIPT_URL` + `GMAIL_SCRIPT_TOKEN` are set — it returns `smtpConnected: true, smtpVerified: true` without actually probing GAS or SMTP (`ecr-system/src/email/email.controller.ts:28-55`).
- Send one Admin test email (`POST /api/email/test`) or check **Admin → Enterprise Email Monitoring** and use **Retry All Failed** (which skips `deliveryUncertain: true` rows).

---

## 3. Will editing `render.yaml` overwrite Render Dashboard values?

- **If `ecr-system-web` is NOT connected as a Render Blueprint** (created manually in the Dashboard): editing `render.yaml` has **no effect** on live Dashboard env vars.
- **If `ecr-system-web` IS connected as a Render Blueprint** (synced from `render.yaml`):
  - Keys with **`value:`** (`NODE_ENV`, `PORT`, `EMAIL_PRIMARY_PROVIDER: gas`, `RM_API_URL`, `EMAIL_QUEUE_CRON`) **will overwrite** the Dashboard value on Blueprint sync. (`EMAIL_PRIMARY_PROVIDER` is the only new `value:` entry; existing `value:` entries were not changed.)
  - Keys with **`sync: false`** (all secrets and newly added optional/unverified keys) **do not overwrite** existing Dashboard values on Blueprint sync. For newly added `sync: false` keys that do not yet exist in the Dashboard, Render preserves them as unset/manual until you supply a value in the Dashboard (optional keys fall back to the defaults listed above).
- Status of whether your live Render service uses Blueprint sync: `UNVERIFIED` (check Render Dashboard → Blueprints).
