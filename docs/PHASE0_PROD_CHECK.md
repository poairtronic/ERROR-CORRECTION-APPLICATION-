# Phase 0 — Production Schema & Deploy Safety Check

> **Branch:** `feature/dual-approval-flow` (no code changes; no push or merge to `main`)  
> **Scope:** Read-only preparation before designing or implementing workflow changes. Never run writes, migrations, or `synchronize` against production.  
> **Secrets:** None printed. All env values remain redacted (`[REDACTED]`).

---

## 1. SELECT-Only SQL Queries for Production

Run these **read-only `SELECT` queries** in your Neon SQL Editor or `psql` session. None of them modify data, schema, or hold write locks.

### 1.1 Columns, Types & Nullability (`defect_reports`, `inspection_details`, `component_issue`)

```sql
SELECT
  c.table_name,
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.character_maximum_length,
  c.numeric_precision,
  c.numeric_scale,
  c.is_nullable,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN ('defect_reports', 'inspection_details', 'component_issue')
ORDER BY c.table_name, c.ordinal_position;
```

### 1.2 Foreign Keys & Constraints (`defect_reports`, `inspection_details`, `component_issue`)

```sql
SELECT
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_name AS referenced_table,
  ccu.column_name AS referenced_column,
  rc.delete_rule,
  cc.check_clause
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_name = ccu.constraint_name
  AND tc.table_schema = ccu.table_schema
LEFT JOIN information_schema.referential_constraints rc
  ON tc.constraint_name = rc.constraint_name
  AND tc.table_schema = rc.constraint_schema
LEFT JOIN information_schema.check_constraints cc
  ON tc.constraint_name = cc.constraint_name
  AND tc.table_schema = cc.constraint_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name IN ('defect_reports', 'inspection_details', 'component_issue')
ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name;
```

### 1.3 All PostgreSQL Enum Values (including Report Status & Users Role)

```sql
SELECT
  n.nspname AS schema_name,
  t.typname AS enum_name,
  e.enumsortorder,
  e.enumlabel AS enum_value
FROM pg_type t
JOIN pg_enum e ON t.oid = e.enumtypid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname, e.enumsortorder;
```

Also verify the **actual stored column types** for `defect_reports.status` and `users.role` (in case either is `varchar` rather than native PG enum) and their distinct live values:

```sql
SELECT table_name, column_name, data_type, udt_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'defect_reports' AND column_name IN ('status', 'raisedByRole', 'inspectionType'))
    OR (table_name = 'users' AND column_name = 'role')
    OR (table_name = 'inspection_details' AND column_name IN ('responsibleParty', 'decision'))
    OR (table_name = 'gm_approval' AND column_name = 'messageToSm')
    OR (table_name = 'salary_deduction' AND column_name = 'operator_id')
    OR (table_name = 'audit_log' AND column_name IN ('actor_id', 'report_id', 'user_id', 'action'))
  )
ORDER BY table_name, column_name;

SELECT DISTINCT role::text AS live_user_role, COUNT(*) AS user_count
FROM public.users
GROUP BY role::text
ORDER BY live_user_role;
```

### 1.4 Applied Migrations

First verify whether `public.migrations` exists:

```sql
SELECT EXISTS (
  SELECT 1
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name = 'migrations'
) AS migrations_table_exists;
```

Then run (only if `migrations_table_exists = true`):

```sql
SELECT id, timestamp, name
FROM public.migrations
ORDER BY timestamp ASC, id ASC;
```

### 1.5 Report Count per Status (with `componentsIssued` & `inspectionType`)

```sql
SELECT
  status::text AS status,
  COALESCE("inspectionType", 'NULL/LEGACY') AS inspection_type,
  "componentsIssued",
  COUNT(*) AS report_count
FROM public.defect_reports
GROUP BY status::text, COALESCE("inspectionType", 'NULL/LEGACY'), "componentsIssued"
ORDER BY status, inspection_type, "componentsIssued";
```

Total summary per status only:

```sql
SELECT status::text AS status, COUNT(*) AS report_count
FROM public.defect_reports
GROUP BY status::text
ORDER BY report_count DESC, status ASC;
```

### 1.6 `component_issue` Rows Split by `RM_SYSTEM` vs ECR Store Users

```sql
SELECT
  CASE
    WHEN dr."componentsIssuedById" = 'RM_SYSTEM'
      OR ci.components LIKE '%RM_VSMART%'
      OR ci.remarks LIKE 'Issued from RM/V-Smart%'
      THEN 'RM_SYSTEM'
    WHEN ci.store_manager_id IS NOT NULL
      THEN 'ECR_STORE_USER'
    ELSE 'UNKNOWN_OR_LEGACY'
  END AS issue_source,
  COUNT(*) AS issue_rows,
  COUNT(DISTINCT ci.report_id) AS distinct_reports,
  COUNT(*) FILTER (WHERE ci.store_manager_id IS NULL) AS null_store_manager_id,
  COUNT(*) FILTER (WHERE ci.issued_to_id IS NULL) AS null_issued_to_id,
  MIN(ci."issuedAt") AS first_issued_at,
  MAX(ci."issuedAt") AS last_issued_at
FROM public.component_issue ci
LEFT JOIN public.defect_reports dr ON dr.id = ci.report_id
GROUP BY issue_source
ORDER BY issue_source;
```

Cross-check `defect_reports` marked `componentsIssued = true` vs whether a `component_issue` row exists:

```sql
SELECT
  COALESCE(dr."componentsIssuedById", 'NULL') AS issued_by_id,
  dr.status::text AS status,
  COUNT(*) AS report_count,
  COUNT(*) FILTER (
    WHERE EXISTS (SELECT 1 FROM public.component_issue ci WHERE ci.report_id = dr.id)
  ) AS with_component_issue_row,
  COUNT(*) FILTER (
    WHERE NOT EXISTS (SELECT 1 FROM public.component_issue ci WHERE ci.report_id = dr.id)
  ) AS without_component_issue_row
FROM public.defect_reports dr
WHERE dr."componentsIssued" = true
   OR dr.status::text IN ('COMPONENTS_ISSUED', 'CLOSED')
GROUP BY COALESCE(dr."componentsIssuedById", 'NULL'), dr.status::text
ORDER BY report_count DESC;
```

### 1.7 Optional Presence Check for Auxiliary Tables

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'report_attachments',
    'email_rate_limit_state',
    'login_history',
    'email_monitoring_audit_logs',
    'notification_preferences',
    'report_sequence'
  )
ORDER BY table_name;
```

---

## 2. Deploy Behavior (`synchronize` & `migrationsRun`) and Render Env Checklist

### 2.1 What `synchronize` and `migrationsRun` Do on Deploy

From `ecr-system/src/app.module.ts:90-108`:

```ts
const nodeEnv = config.get<string>('NODE_ENV') || process.env.NODE_ENV;
const isProduction = nodeEnv === 'production';
return {
  ...
  autoLoadEntities: true,
  synchronize: !isProduction,
  migrationsRun: true,
  migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
  logging: isProduction ? ['error', 'schema', 'migration'] : ['query', 'error', 'schema', 'migration'],
  ...
};
```

1. **`synchronize: !isProduction` (`app.module.ts:100`)**
   - Strictly checks `nodeEnv === 'production'` (exact lowercase match).
   - **If `NODE_ENV` is `'production'`:** `synchronize` is `false`. TypeORM does **not** auto-alter tables, enums, indexes, or nullability on boot.
   - **If `NODE_ENV` is unset, `'prod'`, `'Production'`, `'staging'`, or anything else:** `synchronize` is **`true`**. On **every boot**, TypeORM diffs every loaded entity against live PostgreSQL and automatically executes `ALTER TABLE`, `DROP CONSTRAINT`, `CREATE/DROP INDEX`, `DROP/ALTER TYPE`, and column nullability/default changes. With the known entity-vs-migration drift, this can **break or drop production constraints/data** or fail startup mid-alter.
2. **`migrationsRun: true` (`app.module.ts:101`)**
   - Runs **unconditionally on every boot**, even when `NODE_ENV === 'production'`.
   - Reads `public.migrations` and executes any migration file in `dist/migrations/*.js` whose `name` is not recorded in `public.migrations`, in timestamp order.
   - **Critical risk:** If `public.migrations` is missing `PostgresMigration1783487119085` (for example, if the DB was bootstrapped via `synchronize: true`), `migrationsRun: true` will attempt to execute `1783487119085-PostgresMigration.ts`, which runs `DROP INDEX`, `CREATE TABLE`, and `DROP COLUMN` statements on `users` and `audit_log`!
   - **Note on enum migrations:** Migrations `1783510000000`, `1783520000000`, `1783530000000`, `1783540000000`, and `1783560000000` declare `transactional = false;`. In TypeORM `0.3.31` (`node_modules/typeorm/migration/MigrationInterface.d.ts:16`), the actual property name is **`transaction?: boolean`**, not `transactional`. So those migrations actually run **inside a transaction** under default `migrationsTransactionMode` (PostgreSQL 12+ allows `ALTER TYPE ... ADD VALUE` inside a transaction only if the new value is not referenced in the same transaction; any future migration should use `transaction = false`).
3. **Order & early-boot health check (`main.ts:16-39`, `early-boot-adapter.ts:56-89`)**
   - HTTP server binds early and `/api/health/live` returns `200 OK` (`booting: true`) **before** TypeORM connects, synchronizes, or runs migrations. All other endpoints return `503`.
   - If `synchronize` or `migrationsRun` throws, bootstrap logs the error and calls `process.exit(1)` (`main.ts:111-116`).
4. **SSL enforcement (`postgres-ssl.ts:5-73`)**
   - When `NODE_ENV === 'production'`, startup throws `[DATABASE_SSL_ERROR]` if `DB_SSL_REJECT_UNAUTHORIZED=false` (without explicit `sslmode`), or if `DATABASE_URL` contains `sslmode=disable`, `ssl=0`, `ssl=false`, `sslmode=no-verify`, or `sslmode=allow`.
5. **CLI `data-source.ts` (`ecr-system/src/config/data-source.ts:7-17`)**
   - Hardcodes `synchronize: false`, separate from runtime `app.module.ts`.

### 2.2 Render Environment Values to Check (Do NOT Paste Secrets Here)

Report only **SET / UNSET** and exact non-secret values (never paste tokens, passwords, or `DATABASE_URL` credentials).

| Env Variable | In `render.yaml`? | Why You Must Check It | Code Reference |
| :--- | :--- | :--- | :--- |
| **`NODE_ENV`** | Yes (`production`) | **Most critical.** Must be exact lowercase `production` so `synchronize` stays `false` and prod SSL rules apply. | `app.module.ts:90-100`, `postgres-ssl.ts:14` |
| `DATABASE_URL` | Yes (`sync: false`) | Mandatory. Check only the `?sslmode=` parameter (do **not** paste credentials) — must be secure if set (`require`/`verify-full`), not `disable`/`no-verify`/`allow`. Confirm it points to the intended DB (never accidentally staging↔prod). | `app.module.ts:43,92`, `postgres-ssl.ts:31-56` |
| `DB_SSL_REJECT_UNAUTHORIZED` | No | If set to `'false'` in prod without explicit `sslmode`, boot throws `[DATABASE_SSL_ERROR]`. | `postgres-ssl.ts:19-25,58-64` |
| `ECR_INTERNAL_SECRET` | **No (missing from `render.yaml`!)** | Used by `InternalSecretGuard` to authenticate inbound RM calls (`/api/internal/rm-intake`, `/material-issued`, `/approved-reports`). If unset, all RM→ECR calls return `401`. Confirm SET/UNSET only. | `internal-secret.guard.ts:7` |
| `RM_INTERNAL_SECRET` | Yes (plaintext in `render.yaml:28-29` — rotate later, do not print!) | Used for outbound ECR→RM webhook (`x-internal-secret`). Note: code also has a hardcoded fallback `[REDACTED]`. Confirm SET/UNSET only. | `notification.listener.ts:201-206`, `render.yaml:28-29` |
| `RM_API_URL` | Yes (`https://v-smart-backend.onrender.com`) | Outbound webhook target `${RM_API_URL}/api/internal/ecr/material-pending`. Confirm URL matches live RM backend (no trailing slash). | `notification.listener.ts:199,222`, `render.yaml:26-27` |
| `JWT_SECRET` | Yes (`sync: false`) | Mandatory; missing crashes startup. Confirm SET only. | `app.module.ts:43` |
| `EMAIL_FROM` | Yes (`sync: false`) | Mandatory; missing crashes startup. | `app.module.ts:43` |
| `GMAIL_SCRIPT_URL` / `GMAIL_SCRIPT_TOKEN` / `GMAIL_APP_PASSWORD` | Yes (`sync: false`) | Mandatory combination: if `GMAIL_SCRIPT_URL` is set, need `GMAIL_SCRIPT_TOKEN` or `GMAIL_APP_PASSWORD`; else need `GMAIL_APP_PASSWORD`. Confirm SET/UNSET only. | `app.module.ts:50-61` |
| `FRONTEND_URL` | No | Controls direct links in emails and password reset fallback; if unset, defaults to `http://localhost:5173`! | `notification.listener.ts:30`, `auth.service.ts:130` |
| `EMAIL_QUEUE_CRON` | Yes (`0 */4 * * *`) | Overrides default `EVERY_30_MINUTES` fallback email queue sweep. | `email-queue.service.ts:95-99`, `render.yaml:30-31` |
| `PORT` | Yes (`3000`) | HTTP listen port. | `main.ts:30,106`, `render.yaml:14-15` |
| `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT_MS`, `DB_POOL_CONN_TIMEOUT_MS` | No | Optional pool tuning (defaults `20`, `30000`, `5000`). | `app.module.ts:107-111` |
| `EMAIL_STUCK_THRESHOLD_MS` | No | Optional stuck email recovery threshold (default `600000` ms). | `email-queue.service.ts:157-161` |

---

## 3. Schema Drift Matrix (Live DB vs Entities vs Migrations)

### 3.1 Pre-Audit Baseline: Known Drift Between Entities and Committed Migrations

> **Status column is `PENDING LIVE RESULT` until you paste the outputs from Section 1.** Once pasted, Section 3.2 will be populated and every single drift item will be classified definitively as **`safe`** or **`blocker`**.

| # | Table / Type | Item | Committed Migrations | TypeORM Entity | Expected Risk | Live DB Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `public.migrations` | Baseline `1783487119085`–`1783560000000` recorded? | 9 files in `src/migrations/` | N/A | **Blocker** if missing (triggers `CREATE TABLE`/`DROP COLUMN` on boot) | PENDING LIVE RESULT |
| 2 | `defect_reports_status_enum` | `'PENDING_ACCOUNTS_REVIEW'` | **MISSING** from all migrations | Present (`report-status.enum.ts:5`) | **Blocker** if missing; **safe** if already present in live enum / `varchar` | PENDING LIVE RESULT |
| 3 | `users_role_enum` | `'ACCOUNTS'` vs `'SALES'` | Has `'SALES'`, **missing `'ACCOUNTS'`** (`1783487119085:78`) | Has `ACCOUNTS`, **no `SALES`** (`role.enum.ts:7`) | **Blocker** if `'ACCOUNTS'` missing or rows still use `'SALES'` | PENDING LIVE RESULT |
| 4 | `defect_reports.raised_by_id` | Nullability & `ON DELETE` | `NOT NULL`, `NO ACTION` (`1783487119085:18,101`) | `nullable: true`, `SET NULL` (`defect-report.entity.ts:31-37`) | **Blocker** if `NOT NULL` (RM intake inserts `null`) | PENDING LIVE RESULT |
| 5 | `defect_reports` | `scNo`, `poNo`, `reworkDescription`, `inspectionType`, `sales_description`, `rejection_process_template`, `rejection_failed_stage`, `rejection_stage_costs`, `rejection_description` | **ALL 9 MISSING** from migrations | Present (`defect-report.entity.ts:46-132`) | **Blocker** if any missing; **safe** if present | PENDING LIVE RESULT |
| 6 | `defect_reports` | Composite indexes `(status, createdAt)` and `(status, componentsIssued)` | **MISSING** from migrations | Declared (`defect-report.entity.ts:21,82`) | **Safe** (perf only; would be auto-touched if `synchronize=true`) | PENDING LIVE RESULT |
| 7 | `inspection_details.inspector_id` | Nullability & `ON DELETE` | `NOT NULL`, `NO ACTION` (`1783487119085:12,92`) | `nullable: true`, `SET NULL` (`inspection-detail.entity.ts:28-34`) | **Blocker** if `NOT NULL` (RM intake inserts `null`) | PENDING LIVE RESULT |
| 8 | `inspection_details.errorType` | Nullability | `NOT NULL` (`1783487119085:12`) | `nullable: true` (`inspection-detail.entity.ts:36-37`) | **Blocker** if `NOT NULL` (RM intake/draft omits it) | PENDING LIVE RESULT |
| 9 | `inspection_details.rootCause` | Nullability | `NOT NULL` (`1783487119085:12`) | `nullable: true` (`inspection-detail.entity.ts:39-40`) | **Blocker** if `NOT NULL` (RM intake/draft omits it) | PENDING LIVE RESULT |
| 10 | `inspection_details.responsibleParty` | Nullability | `NOT NULL` (`1783487119085:12`) | `NOT NULL` (`inspection-detail.entity.ts:43-44`) | **Blocker** for RM intake when `responsibleParty` is omitted/invalid (`internal.service.ts:91-101` sends `null`) | PENDING LIVE RESULT |
| 11 | `inspection_details.decision` | Nullability | `NOT NULL` (`1783487119085:12`) | `nullable: true` (`inspection-detail.entity.ts:51-52`) | **Safe** if already nullable (or always defaulted to `REWORK`/`SCRAP`) | PENDING LIVE RESULT |
| 12 | `inspection_details.timeEstimateHours` | Nullability | `NOT NULL` default `'0'` (`1783487119085:12`) | `nullable: true` default `0` (`inspection-detail.entity.ts:73-74`) | **Blocker** if `NOT NULL` (UI/API explicitly sends `null` on create/draft: `mutation.service.ts:154,182,210`) | PENDING LIVE RESULT |
| 13 | `inspection_details` | `materialCost`, `labourCost`, `otherCost`, `costRemarks`, `reworkDescription`, `rejection_process_template`, `rejection_failed_stage`, `rejection_stage_costs`, `rejection_description` | **ALL 9 MISSING** from migrations | Present (`inspection-detail.entity.ts:60-92`) | **Blocker** if any missing; **safe** if present | PENDING LIVE RESULT |
| 14 | `component_issue.store_manager_id` | Nullability & `ON DELETE` | `NOT NULL`, `NO ACTION` (`1783487119085:15,97`) | `nullable: true`, `SET NULL` (`component-issue.entity.ts:31-36`) | **Blocker** if `NOT NULL` (RM `/material-issued` omits `storeManagerId` → `null`) | PENDING LIVE RESULT |
| 15 | `component_issue.issued_to_id` | Nullability & `ON DELETE` | `NOT NULL`, `NO ACTION` (`1783487119085:15,98`) | `nullable: true`, `SET NULL` (`component-issue.entity.ts:41-46`) | **Blocker** if `NOT NULL` (RM `/material-issued` sets `issuedToId: null`) | PENDING LIVE RESULT |
| 16 | `gm_approval.messageToSm` | Column missing | **MISSING** from migrations | Present (`gm-approval.entity.ts:43-44`) | **Blocker** if missing; **safe** if present | PENDING LIVE RESULT |
| 17 | `salary_deduction.operator_id` | Nullability | `NOT NULL` (`1783487119085:28`) | `nullable: true` (`salary-deduction.entity.ts:30-31`) | **Blocker** if `NOT NULL` (`salary-deduction.service.ts:165-169` inserts `undefined` when operator not found) | PENDING LIVE RESULT |
| 18 | `audit_log` | Legacy cols (`user_id`, `user_email`, `action`, `entity_type`, `entity_id`, `metadata`, `ip_address`) & `actor_id` nullability | Legacy cols **DROPPED**, `actor_id` `NOT NULL` (`1783487119085:44-49,62`) | Legacy cols declared nullable, `actor_id` `nullable: true` (`audit-log.entity.ts:40-91`) | **Safe** if unused, **Blocker** if missing & selected by `find()` (`select *`) | PENDING LIVE RESULT |
| 19 | Migrations `1783510000000`–`1783540000000`, `1783560000000` | `transactional = false` typo | Wrong property name (`transactional` instead of TypeORM's `transaction`) | N/A | **Safe** on PG12+ if not using new enum value in same txn; **fix pattern** for new migrations | Verified in code |

### 3.2 Live Production Reconciliation (Partial — Render Env Received, DB JSON Pending)

#### Verified Non-Secret Render Env Status *(secrets strictly redacted)*

| Env Variable | Status / Non-Secret Value | Assessment |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` (exact lowercase) | **safe** — `synchronize` stays `false`, prod SSL rules active |
| `DATABASE_URL` | `SET` (`sslmode=require&channel_binding=require`) | **safe** (SSL) / **ROTATE PASSWORD** (credentials were pasted in chat) |
| `DB_SSL_REJECT_UNAUTHORIZED` | `UNSET` | **safe** (explicit `sslmode=require` governs TLS) |
| `ECR_INTERNAL_SECRET` | `SET` | **safe** (present in Render) / **ROTATE** (pasted in chat; add `sync: false` to `render.yaml`) |
| `RM_INTERNAL_SECRET` | `SET` | **safe** (present) / **ROTATE** (pasted in chat & plaintext in `render.yaml`) |
| `RM_API_URL` | `https://v-smart-frontend.onrender.com` | **blocker (integration)** — matches `RM_FRONTEND_URL` instead of backend (`https://v-smart-backend.onrender.com` in `render.yaml:27`); verify whether frontend proxies `/api/*` or if outbound RM webhooks are failing |
| `FRONTEND_URL` | `https://error-correction-application.onrender.com` | **safe** |
| `EMAIL_QUEUE_CRON` | `0 */4 * * *` | **safe** |
| `EMAIL_PRIMARY_PROVIDER` | `smtp` | **safe** |
| `JWT_SECRET` | `SET` *(placeholder/weak value — `[REDACTED]`)* | **blocker (security)** — replace with strong random secret (invalidates active sessions on rotate) |
| `EMAIL_FROM` | `SET` | **safe** |
| `GMAIL_APP_PASSWORD` | `SET` | **safe** / **ROTATE** (pasted in chat) |
| `GMAIL_SCRIPT_URL` / `GMAIL_SCRIPT_TOKEN` | `SET` / `SET` | **safe** / **ROTATE** (pasted in chat) |
| `CLOUDINARY_*` | `SET` | **safe** / **ROTATE** (`CLOUDINARY_API_SECRET` pasted in chat) |
| `PORT` | `3000` | **safe** |
| `JWT_EXPIRES_IN` | `8h` | **safe** |

#### Live Database Schema JSON

> **Pending:** Please run your single-cell `SELECT json_build_object(...) AS phase0;` query in the Neon SQL Editor and paste the resulting JSON here (I will **never** connect to the production `DATABASE_URL`). As soon as the JSON is pasted, every row in §3.1 will be marked **`safe`** or **`blocker`** and any required additive blocker migration will be proposed.
