# Velan Quality Hub (ECR) — Dual-Approval Rollout Runbook

> **Branch:** `feature/dual-approval-flow` (do **NOT** merge or push to `main` until staging verification passes and Phase 0 blockers are cleared).  
> **Default Launch State:** The application **must deploy with `app_settings.active_flow_type = 'TYPE_1'`**. All existing reports remain `TYPE_1`.  
> **Safety Rule:** Never run tests or experiments against production. Always use a fresh **Neon branch / staging copy** with:
> - `NODE_ENV=production` *(keeps TypeORM `synchronize = false`)*
> - Dummy email credentials (`EMAIL_FROM=noreply@example.invalid`, `GMAIL_APP_PASSWORD=dummy-disabled`, `GMAIL_SCRIPT_URL=""`)
> - `RM_API_URL=http://localhost:9` *(critical — code falls back to the LIVE RM backend URL if unset!)*

---

## 1. Pre-Rollout Gates (Do Not Deploy Until All Pass)

- [ ] **Phase 0 live schema check complete:** Queries `1.1–1.7` from [PHASE0_PROD_CHECK.md](file:///c:/Users/Admin/Downloads/ERROR%20CORRECTION%20APPLICATION/docs/PHASE0_PROD_CHECK.md) pasted and every drift item marked `safe` or `blocker` (with any confirmed blocker resolved via an additive migration before `1783580000000`).
- [ ] **`public.migrations` table verified:** Confirms all 9 historical migrations (`1783487119085`–`1783560000000`) are recorded so `migrationsRun: true` will not re-execute `1783487119085-PostgresMigration.ts`.
- [ ] **Render env check (non-secret values confirmed):**
  - `NODE_ENV=production` (exact lowercase)
  - `DATABASE_URL` points to intended DB with secure `?sslmode=` (no `disable`/`no-verify`/`allow`)
  - `ECR_INTERNAL_SECRET` is `SET` (missing from `render.yaml` — verify in Render dashboard)
  - `RM_INTERNAL_SECRET` is `SET` (rotate out of plaintext `render.yaml` after rollout)
  - `RM_API_URL` matches live RM backend (no trailing slash)
  - `FRONTEND_URL` is `SET` to live ECR frontend URL (otherwise email links default to `http://localhost:5173`)
  - `JWT_SECRET`, `EMAIL_FROM`, and `GMAIL_SCRIPT_URL`+`GMAIL_SCRIPT_TOKEN` or `GMAIL_APP_PASSWORD` are `SET`
- [ ] **Known `issueComponents` bug decision recorded:** Option A fix for `PATCH /defect-reports/:id/issue-components` (UUID crash + nested-transaction deadlock) is awaiting approval; if Stores issues **only** via RM (`POST /api/internal/material-issued`), confirm that in Phase 0 Query 1.6.

---

## 2. Backup & Restore Steps

### 2.1 Backup Before Deploy (Production Read-Only Snapshot)

1. **Neon Branch Snapshot (preferred, instant):**
   - In Neon Console → **Branches** → **Create Branch** from `main`/production.
   - Name it `backup-pre-dual-approval-YYYYMMDD-HHMM` (do **not** delete until 2+ weeks post-rollout).
2. **Logical SQL Backup (`pg_dump` custom format, zero writes):**
   ```bash
   # Use your read-only/prod DATABASE_URL locally via env var (never commit or paste it)
   pg_dump "$PROD_DATABASE_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --file="ecr_pre_dual_approval_$(date +%Y%m%d_%H%M).dump"
   ```
3. **Record Pre-Deploy Row Counts (save output):**
   ```sql
   SELECT table_name,
          (xpath('/row/cnt/text()',
            query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')
          ))[1]::text::int AS row_count
   FROM information_schema.tables
   WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
   ORDER BY table_name;
   ```
4. **Record exact current Git commit / Render deploy ID** for rollback (`main` currently at `78da727`).

### 2.2 Restore Procedure (Emergency Only — Test on Staging Branch First)

1. **Neon Instant Restore:** Promote or branch from `backup-pre-dual-approval-YYYYMMDD-HHMM` in Neon Console and point `DATABASE_URL` in Render to the restored endpoint. *(Remember: normally you do **not** need DB restore — see §6 Rollback Plan, which loses zero data!)*
2. **`pg_restore` onto a fresh database (never overwrite live blindly):**
   ```bash
   pg_restore \
     --dbname="$RESTORE_DATABASE_URL" \
     --no-owner \
     --no-privileges \
     --jobs=2 \
     "ecr_pre_dual_approval_YYYYMMDD_HHMM.dump"
   ```
3. Verify restored row counts match §2.1 step 3 exactly before switching traffic.

---

## 3. Deploy Order

1. **Create Neon staging copy** (`staging-dual-approval-YYYYMMDD`) branched from production.
2. **Run migrations twice on staging copy** with `NODE_ENV=production`:
   ```powershell
   $env:NODE_ENV="production"
   $env:DATABASE_URL="<STAGING_NEON_BRANCH_URL>"
   npm run migration:run --workspace=ecr-system
   # Second run must report: "No migrations are pending"
   npm run migration:run --workspace=ecr-system
   ```
   Expected new migrations (in exact order):
   1. `AddSeniorApproverEnums1783580000000` (`transaction = false`, commits enum values outside transaction)
   2. `AddDualApprovalSchema1783590000000` (adds `defect_reports."flowType"` default `'TYPE_1'`, creates single-row `app_settings` seeded `(1, 'TYPE_1')`, creates `senior_approval`)
   3. `CreateAppSettingsAuditLog1783600000000` (creates `app_settings_audit_log`)
3. **Verify staging DB invariants:**
   - All pre-existing table row counts identical before vs after.
   - `SELECT COUNT(*) FROM defect_reports WHERE "flowType" <> 'TYPE_1';` → `0`.
   - `SELECT * FROM app_settings;` → single row `(1, 'TYPE_1', NULL, <ts>)`.
   - `SELECT COUNT(*) FROM senior_approval;` → `0`.
   - `users_role_enum` includes `SENIOR_APPROVER` and `defect_reports_status_enum` includes `PENDING_SENIOR_APPROVAL` (if native PG enums).
   - Negative check: `INSERT INTO app_settings (id, active_flow_type) VALUES (2, 'TYPE_1');` fails (`CHK_app_settings_single_row`).
   - Negative check: `UPDATE app_settings SET active_flow_type = 'BAD' WHERE id = 1;` fails (`CHK_app_settings_active_flow_type`).
4. **Old-code compatibility test on staging copy:**
   - Checkout `78da727` (`main`), set `DATABASE_URL=<STAGING_NEON_BRANCH_URL>`, `NODE_ENV=production`, dummy email creds, `RM_API_URL=http://localhost:9`.
   - Confirm server boots cleanly, `GET /api/health/live` → `200`, report list/detail load, and creating a staging report defaults `"flowType"` to `'TYPE_1'`.
5. **Run manual test script (§4) on staging copy** with the `feature/dual-approval-flow` build (using `NODE_ENV=production`, dummy email creds, `RM_API_URL=http://localhost:9`).
6. **Take fresh production backup** (§2.1).
7. **Merge approved branch & deploy to Render** with `activeFlowType` **remaining `'TYPE_1'`**!
   - TypeORM runs `1783580000000`, `1783590000000`, and `1783600000000` automatically via `migrationsRun: true` + `migrationsTransactionMode: 'each'`.
8. **Run Post-Deploy Checks (§5)** while still on `TYPE_1`.
9. **Create `SENIOR_APPROVER` user account(s)** via Admin UI (`/users`, Staff Portal login).
10. **Pilot switch to `TYPE_2`** via `/admin/workflow` (after confirming dialog stating only new reports are affected). Monitor first 3–5 `TYPE_2` reports end-to-end before leaving it active.

---

## 4. Manual Test Script (Per Role — Run on Staging Copy Only)

> **Staging Safety Reminder:** Confirm `RM_API_URL=http://localhost:9` and dummy email credentials before executing! Inspect `email_logs` table directly in staging DB to verify queued email recipients & subjects without sending real email.

### 4.1 `TYPE_1` Regression Script (`activeFlowType = TYPE_1`)

| Step | Role | Action | Expected Result |
| :--- | :--- | :--- | :--- |
| T1-1 | `ADMIN` | Open `/admin/workflow` | Shows **Type 1 (Current Flow)** as Active. |
| T1-2 | `OPERATOR` | Create report (draft, then submit) | `flowType = TYPE_1`, status `DRAFT` → `PENDING_INSPECTION`. Inspector alerted in `email_logs`. |
| T1-3 | `INSPECTOR` | Inspect Operator report (`REWORK` & `REJECTION`) | Status → `PENDING_ACCOUNTS_REVIEW`. Accounts alerted. |
| T1-4 | `INSPECTOR` | Create new report directly (`inlineInspection`) | `flowType = TYPE_1`, status `PENDING_ACCOUNTS_REVIEW`. |
| T1-5 | `SENIOR_MANAGER` | Check `/reports/new` availability | Shortcut allowed when `activeFlowType = TYPE_1` (note pre-existing UI gap: `inlineSmReview` not rendered). |
| T1-6 | `ACCOUNTS` | Save `ACCOUNTS_DRAFT` | Status `ACCOUNTS_DRAFT`; SM alerted (existing `TYPE_1` behavior). |
| T1-7 | `ACCOUNTS` | Click `Verify & Submit to SM` | Sends `PENDING_SM_REVIEW` (button label unchanged). SM alerted. |
| T1-8 | `SENIOR_MANAGER` | Open report detail | Shows `Type 1` badge, `SM Review` button, edits allowed. Forward to GM → `PENDING_GM_APPROVAL`. GM alerted. |
| T1-9 | `GENERAL_MANAGER` | Approve (with optional `messageToSm`) | Status → `APPROVED`. `email_logs` queues Accounts, Store Manager, Admin, **and** private SM email. Fault event fires (`salary_deduction` / `vendor_fault_log`). Outbound RM webhook logged as attempted to `localhost:9` (not live RM!). |
| T1-10 | `GENERAL_MANAGER` | Reject another `TYPE_1` report | Status → `REJECTED`. Inspector, Accounts, Admin, private SM email queued. |
| T1-11 | `SENIOR_APPROVER` | Attempt to edit or `PATCH /senior-approve` a `TYPE_1` report | Rejected with `403 Forbidden`; no `Approve`/`Reject` buttons shown in UI. |
| T1-12 | `STORE_MANAGER` / RM | Call `POST /api/internal/material-issued` with `x-internal-secret` | Status → `COMPONENTS_ISSUED`, `componentsIssued = true`, `componentsIssuedById = 'RM_SYSTEM'`. Calling again returns `Already processed`. |

### 4.2 `TYPE_2` Flow Script (`activeFlowType = TYPE_2`)

| Step | Role | Action | Expected Result |
| :--- | :--- | :--- | :--- |
| T2-1 | `ADMIN` | Open `/users` → Create user with role `SENIOR_APPROVER` | Succeeds; badge renders cleanly; user can log in via **Staff Portal** (blocked on Admin tab). |
| T2-2 | `ADMIN` | Open `/admin/workflow` → click **Type 2** | Confirmation dialog states **only new reports are affected**. Confirm → `active_flow_type = 'TYPE_2'`, row inserted in `app_settings_audit_log`. |
| T2-3 | `ANY STAFF` | `GET /api/app-settings` | Returns `{ activeFlowType: 'TYPE_2' }`. Non-Admin `PATCH /api/app-settings` returns `403`. |
| T2-4 | `SENIOR_MANAGER` | Visit `/reports/new` and `POST /api/defect-reports` | UI redirects to `/reports`; API returns `403` (no SM shortcut for `TYPE_2`). |
| T2-5 | `SENIOR_APPROVER` | Verify `New Report` button, `/reports/new`, `POST /defect-reports`, `PATCH /:id/status` | Hidden in UI; all 3 API routes return `403`. |
| T2-6 | `INSPECTOR` | Create `TYPE_2` report (`REWORK` and `REJECTION`) | Stamped `flowType = TYPE_2` server-side, status `PENDING_ACCOUNTS_REVIEW`. |
| T2-7 | `ACCOUNTS` | Save `ACCOUNTS_DRAFT` on `TYPE_2` | Status `ACCOUNTS_DRAFT`. **NO** SM or GM notification/email in `notifications` or `email_logs`! |
| T2-8 | `ACCOUNTS` | Open modal & click `Verify & Submit to Senior Approver` | Sends `PENDING_SENIOR_APPROVAL`. `email_logs` notifies `SENIOR_APPROVER` **only** (NO SM/GM). |
| T2-9 | `ACCOUNTS` (API negative) | Attempt `PATCH /:id/status` to `PENDING_SM_REVIEW` on `TYPE_2` | Rejected (`400`). |
| T2-10 | `SENIOR_MANAGER` / `GENERAL_MANAGER` (negative) | Attempt `sm-review`, `gm-approve`, `field`/`fields`, `status` on `TYPE_2` | All rejected (`403`); UI hides all action & edit buttons on `TYPE_2`. |
| T2-11 | `SENIOR_APPROVER` | Open `SeniorApproverDashboard` | Sees pending `TYPE_2` report in queue. Opens Analytics & `/audit` (read-only access works). |
| T2-12 | `SENIOR_APPROVER` | Edit report fields (e.g., `defectDescription`, `materialCost`, `quantity`), upload & delete an attachment | All succeed; `audit_log` records `FIELD_EDIT` with `oldValue` & `newValue`; `costEstimate` recalculates consistently. Attempting to edit `id`, `reportNumber`, `status`, `flowType` returns `400`. |
| T2-13 | `SENIOR_APPROVER` | Approve report (`Approve` modal: `loopholeNote`, `decisionNote`, `biasedFlag`, `remarks`) | `senior_approval` row created; status jumps **directly to `APPROVED`** (no GM step!). `email_logs` notifies **Accounts, Store Manager, Admin, Inspector** (**NO** SM/GM!). `salary_deduction` / `vendor_fault_log` auto-created; RM webhook attempted to `localhost:9`. |
| T2-14 | `SENIOR_APPROVER` | Post-approval edit / attachment upload/delete attempt | Rejected (`400` / `403`) because status is no longer `PENDING_SENIOR_APPROVAL`. |
| T2-15 | `SENIOR_APPROVER` | Reject a second `TYPE_2` report | Status → `REJECTED`. `email_logs` notifies **Inspector, Accounts, Admin** (**NO** SM/GM!). |
| T2-16 | `STORE_MANAGER` / RM | Call `POST /api/internal/material-issued` for the approved `TYPE_2` report | Status → `COMPONENTS_ISSUED`, `componentsIssued = true`. |
| T2-17 | `ADMIN` | Filter `/reports` by `Type 2` and `Pending Senior Approval`; export Excel & PDF | Shows `Flow Type` column and accurate `pending` count; Analytics `WorkflowAnalyticsWidget` shows `Senior Approval` bar. |

### 4.3 RM Integration & Mid-Report Switch Script

| Step | Scenario | Action | Expected Result |
| :--- | :--- | :--- | :--- |
| RM-1 | RM Intake under `TYPE_1` | `POST /api/internal/rm-intake` with `x-internal-secret` while `activeFlowType = TYPE_1` | Created with `flowType = TYPE_1`, `status = PENDING_ACCOUNTS_REVIEW`. |
| RM-2 | RM Intake under `TYPE_2` | Switch to `TYPE_2`, call `POST /api/internal/rm-intake` | Created with `flowType = TYPE_2`, `status = PENDING_ACCOUNTS_REVIEW`. |
| RM-3 | Draft created before switch | Create `DRAFT` while `activeFlowType = TYPE_1` → Admin switches to `TYPE_2` → Submit draft | Submitted report **stays `TYPE_1`** and routes through SM → GM. |
| RM-4 | `TYPE_2` in-flight during switch back | Create `TYPE_2` report → Admin switches `activeFlowType` back to `TYPE_1` → Accounts submits | Report **stays `TYPE_2`** and routes to `PENDING_SENIOR_APPROVAL`. |
| RM-5 | RM Material Issue | `POST /api/internal/material-issued` for both an `APPROVED` `TYPE_1` and `APPROVED` `TYPE_2` report | Both transition to `COMPONENTS_ISSUED`; duplicate retry returns `{ success: true, message: 'Already processed' }`. |

---

## 5. Post-Deploy Checks (Production — Read-Only)

1. `GET /api/health/live` → `200 OK` (`booting: false` after migrations complete).
2. `SELECT * FROM public.migrations ORDER BY timestamp DESC LIMIT 5;` → confirms `AddSeniorApproverEnums1783580000000`, `AddDualApprovalSchema1783590000000`, and `CreateAppSettingsAuditLog1783600000000` applied.
3. `SELECT * FROM public.app_settings;` → confirms `active_flow_type = 'TYPE_1'` on deploy.
4. `SELECT "flowType", COUNT(*) FROM public.defect_reports GROUP BY "flowType";` → all pre-existing rows are `TYPE_1`.
5. `SELECT COUNT(*) FROM public.senior_approval;` → `0` initially.
6. Confirm existing `TYPE_1` login, `/reports`, `/reports/:id` (shows `Type 1` badge, unchanged buttons), and `/analytics` load with zero 500 errors in Render logs.
7. Confirm RM webhook & `GET /api/internal/approved-reports` still return `200`.

---

## 6. Zero-Data-Loss Rollback Plan

Because all Phase 1/2/3 schema changes are **strictly additive** (no `DROP`, `RENAME`, or column type changes), rollback loses **zero data**:

1. **Immediate mitigation (no redeploy needed):** Admin opens `/admin/workflow` and switches `activeFlowType` back to **`TYPE_1`**. All newly created reports immediately use the legacy flow.
2. **In-flight `TYPE_2` reports:** Either let the `SENIOR_APPROVER` finish approving/rejecting any reports already in `PENDING_SENIOR_APPROVAL` before rolling back code, **or** record their IDs:
   ```sql
   SELECT id, "reportNumber", status
   FROM public.defect_reports
   WHERE "flowType" = 'TYPE_2'
     AND status NOT IN ('APPROVED', 'REJECTED', 'COMPONENTS_ISSUED', 'CLOSED');
   ```
3. **Code rollback (if required):** In Render → **Deploys** → **Rollback** to previous commit (`78da727`).
   - Old code ignores `defect_reports."flowType"`, `app_settings`, `app_settings_audit_log`, `senior_approval`, and unused enum values.
   - New inserts from old code automatically get `"flowType" = 'TYPE_1'` via the DB default.
   - **Zero schema rollback or `DROP` statements required** — all `senior_approval` and `app_settings_audit_log` rows remain safely preserved.
4. **DB restore (last resort only):** Only if data corruption occurred — restore from the §2.1 Neon branch snapshot.

---

## 7. Automated Test Status Against Fresh Copy of Production

- **Local unit tests & builds (executed on branch `feature/dual-approval-flow`):**
  - `npm run build --workspace=ecr-system` → **PASS** (exit code `0`)
  - `npm run build --workspace=frontend` → **PASS** (exit code `0`)
  - `npm run lint --workspace=frontend` → **PASS** (0 errors, 3 pre-existing warnings)
  - `npx jest src/defect-reports/dual-approval-flow.spec.ts` → **PASS** (17/17)
  - `npx jest src/analytics` → **PASS** (2/2 suites, 13/13 tests)
  - Targeted existing workflow/notification/controller/internal suites → **PASS** (6/6 suites, 53/53 tests)
  - Pre-existing unrelated failures left untouched: `auth/auth.service.spec.ts`, `users/users.service.spec.ts`.
- **Automated tests on a fresh copy of production:** **NOT RUN YET** — no staging/Neon branch `DATABASE_URL` has been provided in this session (and production DB must never be touched). Run §3 steps 1–5 once the Neon branch URL is ready.
