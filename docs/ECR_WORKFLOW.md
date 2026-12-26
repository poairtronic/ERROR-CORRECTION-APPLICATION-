# ECR Application (Velan Quality Hub) — Current Workflow Audit

> **Audit Scope:** Strictly read-only inspection of source code in `c:\Users\Admin\Downloads\ERROR CORRECTION APPLICATION`. No code, schema, data, config, or `.env` files were modified. No database migrations, seeds, writes, or emails were executed. Live production database schema/env values are **UNVERIFIED** where they cannot be confirmed from committed code. Secrets and credentials are redacted (`[REDACTED]`).

---

## 1. Overview

### 1.1 Tech Stack

| Layer | Technology | Evidence |
| :--- | :--- | :--- |
| Monorepo | npm Workspaces (`frontend`, `ecr-system`), Node `22.x` | `package.json:6-17` |
| Backend API | NestJS `10.4.x`, TypeScript `5.5.3`, Express | `ecr-system/package.json:14-43` |
| ORM & Database | TypeORM `0.3.31` + PostgreSQL (`pg` `8.12.0`) | `ecr-system/package.json:37-40`, `ecr-system/src/app.module.ts:96-119` |
| Auth | Passport JWT (`passport-jwt`), `bcrypt`, HttpOnly cookie `token` + Bearer fallback | `ecr-system/src/auth/auth.service.ts:61-68`, `ecr-system/src/auth/strategies/jwt.strategy.ts:24-27` |
| Real-Time & Events | `@nestjs/event-emitter` `2.0.4`, Socket.IO (`@nestjs/platform-socket.io`, `socket.io-client`) | `ecr-system/src/app.module.ts:81`, `ecr-system/src/notifications/notifications.gateway.ts:25-33` |
| Email | Nodemailer `9.0.3` (Gmail SMTP) and/or Google Apps Script webhook (`GMAIL_SCRIPT_URL`), Handlebars `4.7.9` templates | `ecr-system/src/email/services/email.service.ts:107-198`, `ecr-system/src/email/services/email-template.service.ts:1-205` |
| Scheduling | `@nestjs/schedule` `4.1.0` (`cron`) | `ecr-system/src/app.module.ts:82`, `ecr-system/src/email/services/email-queue.service.ts:99-121` |
| Media Storage | Cloudinary `2.10.0` (+ Multer upload interceptors) | `ecr-system/package.json:28`, `ecr-system/src/attachments/cloudinary.service.ts`, `ecr-system/src/defect-reports/defect-reports.controller.ts:111-118` |
| Frontend SPA | React `18.2.0`, Vite `5.0.0`, React Router `6.24.1`, TanStack React Query `5.101.2`, Axios `1.7.2` | `frontend/package.json:13-34` |
| Charts & Exports | Recharts `3.9.1`, `xlsx` `0.18.5`, `jspdf` `4.2.1`, `jspdf-autotable` `5.0.8`, `html2pdf.js` `0.14.0` | `frontend/package.json:16-24` |
| Security / Middleware | `helmet`, `compression`, `cookie-parser`, `@nestjs/throttler` (60/min default, 10/min auth; login overrides to 20/min) | `ecr-system/src/main.ts:47-67`, `ecr-system/src/app.module.ts:69-80`, `ecr-system/src/auth/auth.controller.ts:16` |
| Deployment | Render single web service (`ecr-system-web`), health check `/api/health/live` | `render.yaml:1-10` |

### 1.2 Folder Structure

```text
ERROR CORRECTION APPLICATION/
├── package.json                  # npm workspaces root (frontend, ecr-system)
├── render.yaml                   # Render deployment config & env var keys
├── ecr-system/                   # NestJS backend
│   ├── public/                   # Built Vite SPA served statically (outDir of frontend)
│   └── src/
│       ├── app.module.ts         # Root module, env validation, TypeORM, throttler
│       ├── main.ts               # Early boot adapter, helmet, CORS, ValidationPipe, /api prefix
│       ├── config/data-source.ts # TypeORM CLI DataSource (synchronize: false)
│       ├── common/               # Enums (Role, ReportStatus, etc.), guards, interceptors, BaseCrudController
│       ├── auth/                 # Login, logout, me, password reset, JWT strategy
│       ├── users/                # User entity, LoginHistory, CRUD controller
│       ├── defect-reports/       # Core entity, sequence, controller, mutation/workflow/image services, cost calc
│       ├── inspection/           # InspectionDetail entity
│       ├── sm-review/            # SmReview entity
│       ├── gm-approval/          # GmApproval entity
│       ├── component-issue/      # ComponentIssue entity, controller, service (stock decrement)
│       ├── vendor-fault/         # VendorFaultLog entity, event listener, controller, service
│       ├── salary-deduction/     # SalaryDeduction entity, event listener, controller, service
│       ├── attachments/          # ReportAttachment entity, Cloudinary/local upload & view endpoints
│       ├── audit-log/            # AuditLog entity, read-only controller/service
│       ├── notifications/        # Notification entity, gateway, listener, status/event handlers, retry cron stub
│       ├── email/                # EmailLog, NotificationPreference, template/SMTP/GAS/queue services, HTML templates
│       ├── email-monitoring/     # Admin email queue monitoring UI API & audit logs
│       ├── analytics/            # Executive KPIs, trends, intelligence, SLA endpoints
│       ├── master-data/          # Components, CostRates, ErrorTypes, Operators, Vendors (BaseCrudController)
│       ├── internal/             # RM App (V-SMART) inbound endpoints protected by x-internal-secret
│       ├── monitoring/           # Health/metrics/performance endpoints
│       ├── image-upload/         # Image upload helper service for legacy report.images[]
│       └── migrations/           # 9 TypeORM migration files
└── frontend/                     # React SPA (Vite)
    ├── vite.config.mjs           # Builds to ../ecr-system/public; dev proxies /api -> localhost:3000
    └── src/
        ├── main.jsx              # Routes & RoleGuard wrappers
        ├── contexts/             # AuthContext, NotificationContext (Socket.IO)
        ├── services/             # apiClient.js, excelExportService.js, pdfExportService.js
        ├── utils/                # constants.js (STATUS_*, ROLES, PROCESS_TEMPLATES), formatters.js
        ├── components/           # layout/, ui/, dashboards/, analytics/, export/, ReportAttachments.jsx
        └── pages/                # Login, ResetPassword, Dashboard, Reports, NewReport, ReportDetail, Users, MasterData, AuditViewer, Analytics, Notifications, dashboards/*
```

### 1.3 How Frontend, Backend, and DB Connect

1. **Production static serving:** Vite builds the SPA directly into `ecr-system/public` (`frontend/vite.config.mjs:6-8`). NestJS serves it via `ServeStaticModule.forRoot({ rootPath: join(__dirname, '..', 'public'), exclude: ['/api/(.*)'] })` (`ecr-system/src/app.module.ts:83-86`).
2. **API prefix & proxy:** Backend registers global prefix `api` (`ecr-system/src/main.ts:104`) and rewrites accidental `/api/api/...` requests to `/api/...` (`ecr-system/src/main.ts:23-28`). Frontend Axios client uses `baseURL: import.meta.env.VITE_API_BASE || '/api'` with `withCredentials: true` (`frontend/src/services/apiClient.js:4-7`). In local dev, Vite proxies `/api` to `http://localhost:3000` (`frontend/vite.config.mjs:19-25`).
3. **CORS:** Backend allows any origin with `credentials: true` (`ecr-system/src/main.ts:90-95`).
4. **Authentication:** Login sets an HttpOnly cookie `token` (`sameSite: 'lax'`, 8h TTL) and also returns `accessToken` (`ecr-system/src/auth/auth.service.ts:64-83`). Frontend stores the user summary JSON in `localStorage` under `'ecr_user'` (`frontend/src/contexts/AuthContext.jsx:14`). `JwtStrategy` reads cookie `token` first, then `Authorization: Bearer` header, and re-queries `users` for `isActive` and latest `role` (`ecr-system/src/auth/strategies/jwt.strategy.ts:24-40`).
5. **WebSocket:** `NotificationsGateway` uses Socket.IO with wildcard CORS + `credentials: true`, authenticating via `handshake.auth.token`, `Authorization` header, or `token` cookie (`ecr-system/src/notifications/notifications.gateway.ts:25-32,87-96`).
6. **Database:** TypeORM connects to PostgreSQL via `DATABASE_URL` with SSL derived by `buildPostgresSslConfig(...)`, connection pool `DB_POOL_MAX` (default 20), `autoLoadEntities: true`, `synchronize: !isProduction`, and `migrationsRun: true` (`ecr-system/src/app.module.ts:96-119`, `ecr-system/src/common/utils/postgres-ssl.ts:5-73`).

---

## 2. Roles

Roles are defined in `Role` enum (`ecr-system/src/common/enums/role.enum.ts:1-9`): `OPERATOR`, `INSPECTOR`, `SENIOR_MANAGER`, `GENERAL_MANAGER`, `STORE_MANAGER`, `ACCOUNTS`, `ADMIN`.

> **Global note on `GET /defect-reports` & `GET /defect-reports/:id`:** Both have **no `@Roles(...)` decorator** — every authenticated role can list and view all non-`DRAFT` reports (`ecr-system/src/defect-reports/defect-reports.controller.ts:53-71`, `ecr-system/src/defect-reports/defect-reports.service.ts:144-180`). Only `DRAFT` is restricted to `report.raisedById === actor.id` on `findOne` (`defect-reports.service.ts:144-148`). Note: `INSPECTOR_DRAFT` and `ACCOUNTS_DRAFT` are **not** excluded in `findAll` or `findOne`.

### 2.1 Per-Role Screens, Actions & Enforcement

| Role | Screens Visible (Sidebar / Routes) | Actions Allowed | Enforcement Location |
| :--- | :--- | :--- | :--- |
| **OPERATOR** | Dashboard (`OperatorDashboard`), Reports, Notifications; can open `/reports/new` & `/reports/edit/:id` directly (`main.jsx:51-55`). Analytics link hidden in `Sidebar.jsx:55` (route lacks `RoleGuard`). | Create report (hidden on dashboard because `SIMPLIFIED_WORKFLOW=true`, visible on `ReportsPage.jsx:294`), save/submit own `DRAFT`, upload/delete images & attachments, view reports/notifications. | **Both** for create/update/media (`@Roles`); **UI-only** hiding of `/reports/new` button on dashboard (`OperatorDashboard.jsx:42`) and `/analytics` link (`Sidebar.jsx:55`). **No ownership check** on attachment delete or legacy image upload/delete. |
| **INSPECTOR** | Dashboard (`InspectorDashboard`), Reports, Notifications, `/reports/new`, `/reports/edit/:id`. Analytics link hidden (`Sidebar.jsx:55`), but route accessible. | Create report with inline inspection (goes straight to `PENDING_ACCOUNTS_REVIEW`), save `INSPECTOR_DRAFT`, inspect `PENDING_INSPECTION` / `INSPECTOR_DRAFT` reports, upload/delete images & attachments, view `vendor-intelligence`, `material-intelligence`, `machine-intelligence`, `component-issue/report/:id`, `salary-deduction/report/:id`, `vendor-fault/report/:id`, `GET /users`. | **Both** for inspect/create/update; **API-only** allows deleting any attachment (`attachments.controller.ts:89-95`) while UI (`ReportAttachments.jsx:35,123`) hides delete button for non-`ADMIN`. |
| **ACCOUNTS** | Dashboard (`AccountsDashboard`), Reports, Notifications. Analytics link hidden (`Sidebar.jsx:55`), route accessible. | Edit financial fields (`materialCost`, `labourCost`, `otherCost`, `lossAmount`, `costRemarks`, `costEstimate`, `rejectionStageCosts`, `componentName`, `errorTypeName`) while status is `PENDING_ACCOUNTS_REVIEW` or `ACCOUNTS_DRAFT`; save `ACCOUNTS_DRAFT`; submit to `PENDING_SM_REVIEW`; view `analytics/kpis`, `trends`, `material-intelligence`, `GET /users`. | **Both** for cost verification & transition (`defect-reports.controller.ts:91-108,131-143`, `defect-reports-workflow.service.ts:460-476,679-697`). **UI-only** hiding of `/analytics` link (`Sidebar.jsx:55`). |
| **SENIOR_MANAGER** | Dashboard (`SeniorManagerDashboard`), Reports, Notifications, Analytics (`Sidebar.jsx:55`). Direct access to `/audit` (`main.jsx:69-72`, link hidden in sidebar). | Create report (API requires `inlineInspection` + `inlineSmReview`, UI lacks `inlineSmReview`!), edit 13 whitelisted fields (`smAllowedFields`) in **any status** (no status lock in API; UI restricts to `PENDING_SM_REVIEW`), review `PENDING_SM_REVIEW` (forward to GM or reject; cannot review own raised report), transition status (API allows any valid state-machine transition except `APPROVED`!), upload/delete images & attachments, create/update vendor faults, create salary deductions, read audit logs & analytics. | **API broader than UI** for `editField(s)` (API has no status check for SM at `workflow.service.ts:456-481`, UI locks to `PENDING_SM_REVIEW` at `ReportDetailPage.jsx:529-532`) and `transitionStatus` (UI has no buttons for post-GM transitions). |
| **GENERAL_MANAGER** | Dashboard (`GeneralManagerDashboard`), Reports, Notifications, Analytics (`Sidebar.jsx:55`). Direct access to `/audit` (`main.jsx:69-72`, link hidden in sidebar). | Edit 6 whitelisted fields (`gmAllowedFields`) while `PENDING_GM_APPROVAL`, approve/reject `PENDING_GM_APPROVAL` (with optional `messageToSm`), transition status (except `APPROVED`), create/update vendor faults, create/update salary deductions, read audit logs & analytics. | **Both** for approve/reject & field edits; **UI-only** hides `/audit` link (`Sidebar.jsx:61`). |
| **STORE_MANAGER** | Dashboard (`StoreManagerDashboard`), Reports, Notifications. Analytics link hidden. | Issue components on `APPROVED` reports via `PATCH /defect-reports/:id/issue-components` or `POST /component-issue`; create/update master data (`POST`/`PATCH` on `/master-data/*`, even though `/master-data` page is hidden from `STORE_MANAGER` in UI `main.jsx:64-68` & `Sidebar.jsx:61`!). | **Both** for issuing components. **UI-only** restricts `/master-data` page to `ADMIN` (`main.jsx:64-68`), whereas API allows `STORE_MANAGER` to create/update master data (`base-crud.controller.ts:75,84`). |
| **ADMIN** | Dashboard (`AdminDashboard`), Reports, Notifications, Analytics, Users, Master Data, System Audit, Email Queue (`Sidebar.jsx:55-76`). Admin **must** use the "Administrator" login tab (`auth.service.ts:49-59`). | Create/update any report (API allows editing non-draft reports too), edit **any** field (except `status`) in any status, transition status (except `APPROVED`), hard delete single/bulk reports, upload/delete images & attachments, manage users, manage master data (including deactivate), manage email queue/monitoring, manage salary deductions, update vendor faults (cannot `POST /vendor-fault`!), view audit & analytics. | **Both** for admin pages & hard deletes. Note: `POST /vendor-fault` excludes `ADMIN` (`vendor-fault.controller.ts:15`). |

### 2.2 Actions Protected **Only** in the UI (or Mismatched)

- **Route `/analytics`:** Hidden in `Sidebar.jsx:55` for `OPERATOR`, `INSPECTOR`, `STORE_MANAGER`, `ACCOUNTS`, but `main.jsx:56` has **no `RoleGuard`**. Backend blocks sensitive endpoints, leaving `kpis`/`trends`/`material-intelligence` accessible to `ACCOUNTS` and `vendor`/`material`/`machine-intelligence` to `INSPECTOR` (`analytics.controller.ts:13-63`).
- **Route `/audit`:** Hidden in `Sidebar.jsx:61` for `GENERAL_MANAGER` and `SENIOR_MANAGER`, but both are allowed in `main.jsx:70` and `audit-log.controller.ts:17`.
- **Master Data write UI vs API:** `MasterDataPage` route is `ADMIN`-only in `main.jsx:65`, but `BaseCrudController` permits `STORE_MANAGER` on `POST` and `PATCH` (`base-crud.controller.ts:75,84`).
- **Master Data read endpoints (`GET /master-data/*`):** **Completely unauthenticated** (no `JwtAuthGuard` on `BaseCrudController.findAll` or subclasses `components`, `cost-rates`, `error-types`, `operators`, `vendors`).
- **Operator "Create New Report" button:** Hidden on `OperatorDashboard.jsx:42` when `SIMPLIFIED_WORKFLOW === true`, but shown on `ReportsPage.jsx:294` and allowed in API (`defect-reports.controller.ts:39`).
- **Attachment deletion:** `ReportAttachments.jsx:35,123` shows delete only to `ADMIN`, but `DELETE /defect-reports/:reportId/attachments/:id` permits `INSPECTOR`, `OPERATOR`, `SENIOR_MANAGER`, `ADMIN` with no ownership check (`attachments.controller.ts:89-96`).
- **Notification read (`PATCH /notifications/:id/read`):** No ownership check (`notifications.controller.ts:43-46`); any authenticated user can mark any notification ID read.
- **Draft/report editing by `SENIOR_MANAGER`:** UI limits `canEdit` to `PENDING_SM_REVIEW` (`ReportDetailPage.jsx:529-532`), but backend `editFields` has **no status check** for `SENIOR_MANAGER` (`defect-reports-workflow.service.ts:456-481`).
- **`PATCH /defect-reports/:id` (update draft):** Backend allows `GENERAL_MANAGER` (`defect-reports-mutation.service.ts:281`) in the inner check, though controller `@Roles` blocks `GENERAL_MANAGER` (`defect-reports.controller.ts:45`). Meanwhile, `INSPECTOR` or `SENIOR_MANAGER` can edit **another user's** `DRAFT` or `INSPECTOR_DRAFT` (`defect-reports-mutation.service.ts:281`).

### 2.3 Role × Action Matrix

Legend: **API+UI** = enforced in both | **API** = allowed by API (no UI button or UI hidden) | **UI-gap** = UI shows button, API rejects | **—** = denied in both.

| Action | API Endpoint | OPERATOR | INSPECTOR | ACCOUNTS | SM | GM | STORE | ADMIN | RM Internal |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Create report (form) | `POST /defect-reports` | API+UI¹ | API+UI | — | UI-gap² | — | — | API+UI | — |
| Create report (RM intake) | `POST /internal/rm-intake` | — | — | — | — | — | — | — | Secret |
| Update draft / report | `PATCH /defect-reports/:id` | API+UI (own DRAFT) | API+UI (any draft³) | — | API+UI (any draft³) | — | — | API+UI (any status) | — |
| Submit inspection / save draft | `PATCH /defect-reports/:id/inspect` | — | API+UI | — | — | — | — | — | — |
| Accounts cost edit | `PATCH /defect-reports/:id/field(s)` | — | — | API+UI (pend/draft) | API+UI⁴ | API+UI (pend GM) | — | API+UI (any) | — |
| Submit Accounts → SM / draft | `PATCH /defect-reports/:id/status` | — | — | API+UI | API (no UI) | API (no UI) | — | API (no UI) | — |
| SM review (forward / reject) | `PATCH /defect-reports/:id/sm-review` | — | — | — | API+UI (not own) | — | — | — | — |
| GM approve / reject | `PATCH /defect-reports/:id/gm-approve` | — | — | — | — | API+UI | — | — | — |
| Issue components (workflow) | `PATCH /defect-reports/:id/issue-components` | — | — | — | — | — | API+UI | — | — |
| Issue components (inventory) | `POST /component-issue` | — | — | — | — | — | API (no UI) | — | — |
| Material issued webhook (RM) | `POST /internal/material-issued` | — | — | — | — | — | — | — | Secret |
| Transition post-GM statuses | `PATCH /defect-reports/:id/status` | — | — | — | API (no UI) | API (no UI) | — | API (no UI) | — |
| Hard delete / bulk delete | `DELETE /:id`, `POST /bulk-delete`, `DELETE /bulk` | — | — | — | — | — | — | API+UI | — |
| Upload/delete legacy images | `POST/DELETE /defect-reports/:id/images` | API | API | — | API | — | — | API | — |
| Upload attachment | `POST /defect-reports/:id/attachments` | API+UI | API+UI | — | API+UI | — | — | API+UI | — |
| Delete attachment | `DELETE /defect-reports/:id/attachments/:attId` | API | API | — | API | — | — | API+UI | — |
| Create/update vendor fault | `POST /vendor-fault` / `PATCH /:id` | — | — | — | API | API | — | PATCH only | — |
| Create/update salary deduction | `POST /salary-deduction` / `PATCH /:id/status` | — | — | — | POST only | API | — | API | — |
| Manage users | `/admin/users` (`POST/PATCH/DELETE`) | — | — | — | — | — | — | API+UI | — |
| Manage master data | `/master-data/*` (`POST/PATCH`) | — | — | — | — | — | API (no UI) | API+UI | — |
| Deactivate master data | `/master-data/*` (`DELETE`) | — | — | — | — | — | — | API+UI | — |
| Email monitoring actions | `/email-monitoring/*`, `/email/*` | — | — | — | — | — | — | API+UI | — |
| Read audit logs | `GET /audit-logs` | — | — | — | API (hidden link) | API (hidden link) | — | API+UI | — |
| Read approved reports (RM) | `GET /internal/approved-reports` | — | — | — | — | — | — | — | Secret |

¹ Hidden on `OperatorDashboard.jsx:42` (`SIMPLIFIED_WORKFLOW = true`), visible on `ReportsPage.jsx:294`.
² `NewReportPage.jsx:55` permits `SENIOR_MANAGER`, but never sends `inlineSmReview`, so backend rejects with 400 (`defect-reports-mutation.service.ts:194-198`).
³ Backend `update` allows `INSPECTOR` or `SENIOR_MANAGER` to edit any draft report, even another user's (`defect-reports-mutation.service.ts:281`), though `ReportDetailPage.jsx:579` only shows "Edit Draft" for `status === 'DRAFT'` (not `INSPECTOR_DRAFT`).
⁴ Backend `editFields` omits status guard for `SENIOR_MANAGER` (`workflow.service.ts:456-481`).

---

## 3. Workflow

### 3.1 All Status Values

Defined in `ReportStatus` (`ecr-system/src/common/enums/report-status.enum.ts:1-15`):
1. `DRAFT`
2. `PENDING_INSPECTION`
3. `INSPECTOR_DRAFT`
4. `PENDING_ACCOUNTS_REVIEW`
5. `ACCOUNTS_DRAFT`
6. `PENDING_SM_REVIEW`
7. `PENDING_GM_APPROVAL`
8. `APPROVED`
9. `REJECTED` (terminal)
10. `COMPONENTS_ISSUED`
11. `REWORK_IN_PROGRESS` (no UI button)
12. `NEW_PRODUCTION` (no UI button)
13. `CLOSED` (terminal; no UI button)

### 3.2 Full Workflow Flowchart (Mermaid)

```mermaid
flowchart TD
    Start(["Create Report"])
    RM(["RM App: POST /internal/rm-intake"])

    subgraph Creation["Creation / Drafts"]
        DRAFT["DRAFT"]
        INSP_DRAFT["INSPECTOR_DRAFT"]
    end

    PENDING_INSP["PENDING_INSPECTION"]
    PENDING_ACC["PENDING_ACCOUNTS_REVIEW"]
    ACC_DRAFT["ACCOUNTS_DRAFT"]
    PENDING_SM["PENDING_SM_REVIEW"]
    PENDING_GM["PENDING_GM_APPROVAL"]
    APPROVED["APPROVED"]
    REJECTED["REJECTED (Terminal)"]
    COMP_ISSUED["COMPONENTS_ISSUED"]
    REWORK_IP["REWORK_IN_PROGRESS (API only)"]
    NEW_PROD["NEW_PRODUCTION (API only)"]
    CLOSED["CLOSED (Terminal, API only)"]

    Start -->|"Operator/Admin isDraft=true"| DRAFT
    Start -->|"Inspector isDraft=true"| INSP_DRAFT
    Start -->|"Operator/Admin submit"| PENDING_INSP
    Start -->|"Inspector submit + inlineInspection"| PENDING_ACC
    Start -->|"SM submit + inlineInspection + inlineSmReview"| PENDING_GM

    RM -->|"Auto-create + InspectionDetail (skips inspection)"| PENDING_ACC

    DRAFT -->|"Operator submit"| PENDING_INSP
    DRAFT -->|"Inspector submit + inlineInspection"| PENDING_ACC
    DRAFT -->|"SM submit + inlineInspection + inlineSmReview"| PENDING_GM

    PENDING_INSP -->|"Inspector /inspect (saveAsDraft=true)"| INSP_DRAFT
    INSP_DRAFT -->|"Inspector /inspect (saveAsDraft=true) or /update"| INSP_DRAFT
    PENDING_INSP -->|"Inspector /inspect (submit)"| PENDING_ACC
    INSP_DRAFT -->|"Inspector /inspect (submit)"| PENDING_ACC

    PENDING_ACC -->|"Accounts /status (ACCOUNTS_DRAFT)"| ACC_DRAFT
    ACC_DRAFT -->|"Accounts /status (ACCOUNTS_DRAFT)"| ACC_DRAFT
    PENDING_ACC -->|"Accounts /status (PENDING_SM_REVIEW)"| PENDING_SM
    ACC_DRAFT -->|"Accounts /status (PENDING_SM_REVIEW)"| PENDING_SM

    PENDING_SM -->|"SM /sm-review forwardToGm=true"| PENDING_GM
    PENDING_SM -->|"SM /sm-review forwardToGm=false"| REJECTED

    PENDING_GM -->|"GM /gm-approve approved=true"| APPROVED
    PENDING_GM -->|"GM /gm-approve approved=false"| REJECTED

    APPROVED -->|"Store /issue-components OR RM /material-issued OR POST /component-issue"| COMP_ISSUED
    APPROVED -->|"SM/GM/Admin /status (API only)"| CLOSED
    APPROVED -.->|"Webhook: POST RM /api/internal/ecr/material-pending"| RMNotify["RM App Notified"]
    APPROVED -.->|"Operator/Vendor fault events"| FaultEvents["SalaryDeduction / VendorFaultLog"]

    COMP_ISSUED -->|"SM/GM/Admin /status (API only)"| REWORK_IP
    COMP_ISSUED -->|"SM/GM/Admin /status (API only)"| NEW_PROD
    COMP_ISSUED -->|"SM/GM/Admin /status (API only)"| CLOSED
    REWORK_IP -->|"SM/GM/Admin /status (API only)"| NEW_PROD
    REWORK_IP -->|"SM/GM/Admin /status (API only)"| CLOSED
    NEW_PROD -->|"SM/GM/Admin /status (API only)"| CLOSED
```

### 3.3 Complete Transition Table

| From | To | Action | Role | API Endpoint | Validations | DB Writes | Notifications |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| *(none)* | `DRAFT` | Save draft | `OPERATOR`, `SENIOR_MANAGER`, `ADMIN` | `POST /defect-reports` (`isDraft: true`) | DTO (`scOrPoNo`, `stageOfFailure`, `defectDescription`), 10s dup check (`mutation.service.ts:75-100`) | `report_sequence`, `defect_reports`, optional `inspection_details`, `audit_log` | None (`mutation.service.ts:242`) |
| *(none)* | `INSPECTOR_DRAFT` | Save draft | `INSPECTOR` | `POST /defect-reports` (`isDraft: true`) | Same as above | `report_sequence`, `defect_reports`, optional `inspection_details`, `audit_log` | None |
| *(none)* | `PENDING_INSPECTION` | Submit report | `OPERATOR`, `ADMIN` (`mapRoleToRaisedBy` maps `ADMIN`→`INSPECTOR`! Wait: see note below) | `POST /defect-reports` (`isDraft: false`) | DTO + 10s dup check (`mutation.service.ts:75-100`) | `report_sequence`, `defect_reports`, `audit_log` | `report.status.changed` → `INSPECTOR` (APP+EMAIL) |
| *(none)* | `PENDING_ACCOUNTS_REVIEW` | Submit with inline inspection | `INSPECTOR`, `ADMIN` | `POST /defect-reports` (`isDraft: false`) | `inlineInspection` required (`mutation.service.ts:166-170`) | `report_sequence`, `defect_reports`, `inspection_details`, `audit_log` | `report.status.changed` → `ACCOUNTS` (APP+EMAIL) |
| *(none)* | `PENDING_GM_APPROVAL` | Submit with inline inspection + SM review | `SENIOR_MANAGER` | `POST /defect-reports` (`isDraft: false`) | `inlineInspection` + `inlineSmReview` required (`mutation.service.ts:194-198`) | `report_sequence`, `defect_reports`, `inspection_details`, `sm_review`, `audit_log` | `report.status.changed` → `GENERAL_MANAGER` (APP+EMAIL) |
| *(none)* | `PENDING_ACCOUNTS_REVIEW` | RM intake creation | RM App | `POST /internal/rm-intake` | `x-internal-secret` header; `RmIntakeDto` (`type` IN `REWORK`/`REJECTION`, `quantityAffected >= 1`) | `report_sequence` (pessimistic lock), `defect_reports` (`raisedByRole=OPERATOR`, `raisedById=null`), `inspection_details` (**no `audit_log`**) | `report.status.changed` (with `fromStatus: PENDING_INSPECTION`) → `ACCOUNTS` (APP+EMAIL) |
| `DRAFT` | `PENDING_INSPECTION` | Submit draft / transition | `OPERATOR`, `ADMIN` (via `PATCH /:id`); `SM`/`GM`/`ADMIN` (via `PATCH /:id/status`) | `PATCH /defect-reports/:id` or `/:id/status` | Ownership check (except `INSPECTOR`/`SM`/`GM`/`ADMIN`); `pessimistic_write` | `defect_reports`, optional `inspection_details`, `audit_log` | `report.status.changed` → `INSPECTOR` |
| `DRAFT` | `PENDING_ACCOUNTS_REVIEW` | Submit draft (Inspector) / transition | `INSPECTOR`, `ADMIN` (`/:id`); `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id` or `/:id/status` | `inlineInspection` required on `PATCH /:id` for `INSPECTOR` (`mutation.service.ts:323-326`) | `defect_reports`, `inspection_details`, `audit_log` | `report.status.changed` → `ACCOUNTS` |
| `DRAFT` | `PENDING_SM_REVIEW` | Manual transition | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions[DRAFT]` (`workflow.service.ts:664`) | `defect_reports`, `audit_log` | `report.status.changed` → `SENIOR_MANAGER` |
| `DRAFT` | `PENDING_GM_APPROVAL` | Submit draft (SM) | `SENIOR_MANAGER`, `ADMIN` | `PATCH /defect-reports/:id` | `inlineInspection` + `inlineSmReview` required (`mutation.service.ts:329-332`) | `defect_reports`, `inspection_details`, `audit_log` | `report.status.changed` → `GENERAL_MANAGER` |
| `INSPECTOR_DRAFT` | `INSPECTOR_DRAFT` | Save inspection draft / update draft | `INSPECTOR` (`/:id`, `/:id/inspect`), `ADMIN` (`/:id`), `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id`, `/:id/inspect`, `/:id/status` | Status must be `PENDING_INSPECTION` or `INSPECTOR_DRAFT` | `inspection_details`, `defect_reports`, `audit_log` | None for `/inspect` draft (`workflow.service.ts:192-197`) and `isDraft: true` on `/:id`; **fires event** on `/:id/status` (no handler case) |
| `PENDING_INSPECTION` | `INSPECTOR_DRAFT` | Save inspection draft / transition | `INSPECTOR` (`/:id/inspect`); `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id/inspect` (`saveAsDraft: true`) or `/:id/status` | `pessimistic_write`; no required field check on draft (`workflow.service.ts:116-123`) | `inspection_details`, `defect_reports`, `audit_log` | None |
| `PENDING_INSPECTION` / `INSPECTOR_DRAFT` | `PENDING_ACCOUNTS_REVIEW` | Submit inspection / transition | `INSPECTOR` (`/:id/inspect`, `/:id`); `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id/inspect` (`saveAsDraft` falsy), `/:id`, or `/:id/status` | On `/inspect`: `responsibleParty` required, `costEstimate` non-null (`workflow.service.ts:116-123`). On `/:id/status`: **no field check!** | `inspection_details`, `defect_reports`, `audit_log` | `report.status.changed` → `ACCOUNTS` (APP+EMAIL) |
| `PENDING_ACCOUNTS_REVIEW` / `ACCOUNTS_DRAFT` | `ACCOUNTS_DRAFT` | Save Accounts draft | `ACCOUNTS`, `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | For `ACCOUNTS`, `inspectionDetail` must exist (`workflow.service.ts:687-690`); costs NOT required for draft | `defect_reports`, `audit_log` | `report.status.changed` → **`SENIOR_MANAGER` (APP+EMAIL)** (`status-notification.handler.ts:74-96`) |
| `PENDING_ACCOUNTS_REVIEW` / `ACCOUNTS_DRAFT` | `PENDING_SM_REVIEW` | Submit Accounts verification | `ACCOUNTS`, `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | For `ACCOUNTS`: `inspectionDetail` required + `materialCost`, `labourCost`, `lossAmount`, `costEstimate` non-null (`workflow.service.ts:692-696`). For `SM`/`GM`/`ADMIN`: **no cost check!** | `defect_reports`, `audit_log` | `report.status.changed` → `SENIOR_MANAGER` (APP+EMAIL) |
| `PENDING_SM_REVIEW` | `PENDING_GM_APPROVAL` | SM approve & forward | `SENIOR_MANAGER` (`/:id/sm-review`); `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id/sm-review` (`forwardToGm: true`) or `/:id/status` | On `/sm-review`: cannot review own raised report (`workflow.service.ts:223-225`); `loopholeNote`, `costEstimate`, `decisionNote` required by DTO (`sm-review.dto.ts:4-29`). On `/:id/status`: no self-review or DTO check! | `sm_review`, optional `inspection_details` + `defect_reports.rejectionStageCosts` edits, `audit_log` | `report.status.changed` → `GENERAL_MANAGER` (APP+EMAIL) |
| `PENDING_SM_REVIEW` | `REJECTED` | SM reject | `SENIOR_MANAGER` (`/:id/sm-review`); `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id/sm-review` (`forwardToGm: false`) or `/:id/status` | Same as above | `sm_review`, `defect_reports`, `audit_log` | `report.status.changed` → Inspector/Raiser + `ACCOUNTS` + `ADMIN` + Private email to `SENIOR_MANAGER` |
| `PENDING_GM_APPROVAL` | `APPROVED` | GM approve | `GENERAL_MANAGER` | `PATCH /defect-reports/:id/gm-approve` (`approved: true`) — **blocked** on `/:id/status` (`defect-reports.controller.ts:138-140`, `workflow.service.ts:700-702`) | Status must be `PENDING_GM_APPROVAL`; `pessimistic_write` | `gm_approval`, `defect_reports`, `audit_log` (+ async `salary_deduction` if `OPERATOR`, `vendor_fault_log` if `VENDOR`) | `ACCOUNTS`, `STORE_MANAGER`, `ADMIN`, private to `SENIOR_MANAGER` + **RM webhook** `POST /api/internal/ecr/material-pending` + `report.approved.operator_fault` / `vendor_fault` |
| `PENDING_GM_APPROVAL` | `REJECTED` | GM reject | `GENERAL_MANAGER` (`/:id/gm-approve`); `SM`/`GM`/`ADMIN` (`/:id/status`) | `PATCH /defect-reports/:id/gm-approve` (`approved: false`) or `/:id/status` | On `/gm-approve`: status must be `PENDING_GM_APPROVAL` | `gm_approval`, `defect_reports`, `audit_log` | Inspector/Raiser + `ACCOUNTS` + `ADMIN` + Private email to `SENIOR_MANAGER` |
| `APPROVED` | `COMPONENTS_ISSUED` | Store issue components (ECR UI) | `STORE_MANAGER` | `PATCH /defect-reports/:id/issue-components` | Status `APPROVED`, `!componentsIssued` (`workflow.service.ts:753-759`); **Note:** delegates to `ComponentIssueService.issueComponents` inside outer txn (deadlock/UUID bug — see §12) | `component_issue`, `components.stockQty`, `defect_reports`, `audit_log` | `report.status.changed` → `ACCOUNTS` + Inspector + `ADMIN`; `component.issued` → `issuedToId` (emitted **twice** if inner txn ran!) |
| `APPROVED` | `COMPONENTS_ISSUED` | Direct component issue | `STORE_MANAGER` | `POST /component-issue` | Status `APPROVED`, component UUID exists, `stockQty >= qty` (`component-issue.service.ts:44-63`) | `component_issue`, `components.stockQty`, `defect_reports` (**does NOT set `componentsIssued=true` or `componentsIssuedAt`!**), `audit_log` | `component.issued` + `report.status.changed` |
| `APPROVED` | `COMPONENTS_ISSUED` | RM material issued callback | RM App | `POST /internal/material-issued` | `x-internal-secret`; report found by `reportNumber`; idempotent if already `COMPONENTS_ISSUED` or `CLOSED`; else must be `APPROVED` (`internal.service.ts:144-156`) | `component_issue`, `defect_reports` (`componentsIssued=true`, `componentsIssuedById='RM_SYSTEM'`). **No `audit_log`, no transaction, no lock!** | `report.status.changed` (wrongly passes `fromStatus: COMPONENTS_ISSUED`) → `ACCOUNTS` + Inspector + `ADMIN` |
| `APPROVED` | `CLOSED` | Close without issue | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions[APPROVED]` (`workflow.service.ts:671`). No UI button. | `defect_reports`, `audit_log` | `report.status.changed` → `ADMIN` |
| `COMPONENTS_ISSUED` | `REWORK_IN_PROGRESS` | Start rework | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions` (`workflow.service.ts:672`). No UI button. | `defect_reports`, `audit_log` | `report.status.changed` → Raiser + Inspector |
| `COMPONENTS_ISSUED` | `NEW_PRODUCTION` | Start new production | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions` (`workflow.service.ts:672`). No UI button. | `defect_reports`, `audit_log` | `report.status.changed` → Raiser + Inspector |
| `COMPONENTS_ISSUED` | `CLOSED` | Close report | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions` (`workflow.service.ts:672`). No UI button. | `defect_reports`, `audit_log` | `report.status.changed` → `ADMIN` |
| `REWORK_IN_PROGRESS` | `NEW_PRODUCTION` / `CLOSED` | Advance / close | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions` (`workflow.service.ts:673`). No UI button. | `defect_reports`, `audit_log` | Raiser+Inspector (`NEW_PRODUCTION`) / `ADMIN` (`CLOSED`) |
| `NEW_PRODUCTION` | `CLOSED` | Close report | `SM`, `GM`, `ADMIN` | `PATCH /defect-reports/:id/status` | Valid in `validTransitions` (`workflow.service.ts:674`). No UI button. | `defect_reports`, `audit_log` | `ADMIN` |

> **Note on `ADMIN` creating a report:** `mapRoleToRaisedBy(Role.ADMIN)` returns `RaisedByRole.INSPECTOR` (`defect-reports-mutation.service.ts:66`), so `ADMIN` follows the Inspector inline-inspection path (`PENDING_ACCOUNTS_REVIEW` on submit, `INSPECTOR_DRAFT` on draft).

---

## 4. Rework vs Rejection

| Aspect | `REWORK` | `REJECTION` | Code Reference |
| :--- | :--- | :--- | :--- |
| `inspectionType` | `'REWORK'` | `'REJECTION'` | `NewReportPage.jsx:64,458`, `inspect-report.dto.ts:6` |
| Default `errorType` / `rootCause` | `'Rework'` / `'Rework'` | `'Rejection'` / `'Rejection'` | `mutation.service.ts:127,147-148`, `workflow.service.ts:137-138` |
| Default `decision` | `Decision.REWORK` | `Decision.SCRAP` | `mutation.service.ts:151`, `workflow.service.ts:141`, `internal.service.ts:111` |
| Stage field (form) | Free-text / datalist `stageOfFailure` (`Inward Inspection`, `In-Process`, `Final Inspection`, `Customer Return`) | `rejectionProcessTemplate` (22 templates + `OTHERS`) + `rejectionFailedStage` (copied to `stageOfFailure` on submit) | `NewReportPage.jsx:620-733,473` |
| Description field | `reworkDescription` | `rejectionDescription` | `NewReportPage.jsx:467-471,929,1129` |
| Stage cost breakdown | Not shown / sent as `undefined` | `rejectionStageCosts` JSON map (unit rate × `quantity` multiplied in frontend!) | `NewReportPage.jsx:429-449,1135-1285`, `ReportDetailPage.jsx:1505-1635` |
| `costEstimate` calculation | Manual input by inspector; backend fallback `calculateTotalCost` adds `material + labour + other` | Auto-summed from active stage costs × `quantity`; backend `calculateTotalCost` adds `material + labour + other + sum(activeStages)` (returns `0` if failed stage not in template!) | `cost-calculator.ts:44-79`, `NewReportPage.jsx:316-340` |
| `DESIGN_TEAM` responsible party | Present in both `NewReportPage.jsx` (rendered **twice** — duplicate JSX!) and `ReportDetailPage.jsx` | Present in `NewReportPage.jsx`, **missing** in `ReportDetailPage.jsx` Rejection inspect modal & display formatter | `NewReportPage.jsx:860-895,1084`, `ReportDetailPage.jsx:1049,701-708` |
| **Workflow path & approvals** | **Identical** (`PENDING_INSPECTION` → `PENDING_ACCOUNTS_REVIEW` → `PENDING_SM_REVIEW` → `PENDING_GM_APPROVAL` → `APPROVED` → `COMPONENTS_ISSUED` → `CLOSED`) | **Identical** — no branching by `inspectionType` in state machine, SM review, GM approval, or RM webhook | `defect-reports-workflow.service.ts:663-677`, `notification.listener.ts:227-237` |
| RM notification payload | `type: report.inspectionType \|\| 'REWORK'` | `type: report.inspectionType \|\| 'REWORK'` | `notification.listener.ts:229`, `internal.service.ts:204` |
| `REWORK_IN_PROGRESS` / `NEW_PRODUCTION` | Both statuses are valid after `COMPONENTS_ISSUED` regardless of `inspectionType` | Same — not gated by `inspectionType` | `defect-reports-workflow.service.ts:672-674` |

---

## 5. Exceptions

| Exception Action | Who | At Which Stage | Mechanism & Code Reference |
| :--- | :--- | :--- | :--- |
| **Reject** | `SENIOR_MANAGER` | `PENDING_SM_REVIEW` | `PATCH /defect-reports/:id/sm-review` with `forwardToGm: false` → `REJECTED` (`workflow.service.ts:302`). Also via `PATCH /:id/status` by `SM`/`GM`/`ADMIN`. |
| **Reject** | `GENERAL_MANAGER` | `PENDING_GM_APPROVAL` | `PATCH /defect-reports/:id/gm-approve` with `approved: false` → `REJECTED` (`workflow.service.ts:368`). Also via `PATCH /:id/status` by `SM`/`GM`/`ADMIN`. |
| **Reject by Inspector / Accounts / Store** | — | — | **Not supported.** `validTransitions` has no `REJECTED` target from `PENDING_INSPECTION`, `INSPECTOR_DRAFT`, `PENDING_ACCOUNTS_REVIEW`, `ACCOUNTS_DRAFT`, or `APPROVED` (`workflow.service.ts:663-677`). |
| **Send back (return for correction)** | — | — | **Not implemented.** Despite `returned-for-correction.html` existing in `ecr-system/src/email/templates/`, `validTransitions` is strictly forward-only (`workflow.service.ts:663-677`). There is no backward transition from Accounts → Inspector, SM → Accounts, SM → Inspector, or GM → SM. |
| **Resubmit after rejection** | — | — | **Not possible.** `validTransitions[REJECTED] = []` (`workflow.service.ts:675`). Users must create a brand-new report. |
| **Cancel** | — | — | **No cancel action/status exists** on `DefectReport` (`ReportStatus` has no `CANCELLED`). Only `EmailLog` and `RecoveryStatus` have `CANCELLED`. |
| **Delete (hard delete)** | `ADMIN` only | **Any status** | Single: `DELETE /defect-reports/:id`; Bulk: `POST /defect-reports/bulk-delete` or `DELETE /defect-reports/bulk` (`defect-reports.controller.ts:154-181`, `defect-reports.service.ts:227-371`). Permanently deletes related `salary_deduction`, `vendor_fault_log`, `component_issue`, `gm_approval`, `sm_review`, `inspection_details`, `audit_log`, `notifications`, `email_logs`, `email_monitoring_audit_logs` (note: does **not** explicitly delete `report_attachments`, relies on `ON DELETE CASCADE` FK in `report_attachments`). |
| **Edit draft** | Raiser (`OPERATOR`, `INSPECTOR`, `SM`), `INSPECTOR`, `SM`, `ADMIN` | `DRAFT`, `INSPECTOR_DRAFT` (API); `ADMIN` any status | `PATCH /defect-reports/:id` (`mutation.service.ts:276-283`). UI button only shown for `status === 'DRAFT'` or `ADMIN` (`ReportDetailPage.jsx:579`, `NewReportPage.jsx:104`). |
| **Edit individual fields** | `ACCOUNTS` | `PENDING_ACCOUNTS_REVIEW`, `ACCOUNTS_DRAFT` | `PATCH /defect-reports/:id/field(s)` — 9 fields: `materialCost`, `labourCost`, `otherCost`, `lossAmount`, `costRemarks`, `costEstimate`, `rejectionStageCosts`, `componentName`, `errorTypeName` (`workflow.service.ts:454,468-476`). |
| **Edit individual fields** | `SENIOR_MANAGER` | **Any status** (API); `PENDING_SM_REVIEW` (UI) | 13 fields: `defectDescription`, `stageOfFailure`, `errorType`, `rootCause`, `decision`, `loopholeNote`, `costEstimate`, `timeEstimateHours`, `lossAmount`, `decisionNote`, `rejectionStageCosts`, `componentName`, `errorTypeName` (`workflow.service.ts:437-451`, `ReportDetailPage.jsx:529-532`). |
| **Edit individual fields** | `GENERAL_MANAGER` | `PENDING_GM_APPROVAL` | 6 fields: `costEstimate`, `stageOfFailure`, `rejectionStageCosts`, `lossAmount`, `componentName`, `errorTypeName` (`workflow.service.ts:453,464-466`). |
| **Edit individual fields** | `ADMIN` | Any status | Any field except `status` (`workflow.service.ts:489-491`). |
| **Edit after `CLOSED` / `REJECTED`** | `ADMIN`, `SENIOR_MANAGER` | `CLOSED`, `REJECTED` | Allowed by `editFields` (and `PATCH /:id` for `ADMIN`) because neither `ADMIN` nor `SENIOR_MANAGER` has a status lock (`workflow.service.ts:456-481`, `mutation.service.ts:276`). |

---

## 6. Forms

### 6.1 Create / Edit Defect Report Form (`NewReportPage.jsx` → `CreateDefectReportDto`)

| Field | Type | Required | Who Fills | When Locked |
| :--- | :--- | :--- | :--- | :--- |
| `inspectionType` | `'REWORK' \| 'REJECTION'` | Yes (UI gate screen) / Optional (DTO) | Operator / Inspector / SM / Admin | Locked after submit (only draft editable by non-Admin) |
| `componentId` (stored as `componentName`) | String (datalist from `/master-data/components`) | Yes (UI) / Optional (DTO) | Creator | Editable by Accounts (pending), SM (API any/UI pending SM), GM (pending GM), Admin (any) |
| `errorTypeId` (stored as `errorTypeName`) | String (datalist from `/master-data/error-types`) | No | Creator | Same as `componentName` |
| `scNo` | String | Yes (UI) / Optional (DTO) | Creator | Locked after draft (except Admin `PATCH /:id`) |
| `poNo` | String | Yes (UI) / Optional (DTO) | Creator | Locked after draft (except Admin `PATCH /:id`) |
| `scOrPoNo` | String (auto `"scNo / poNo"`) | Yes (DTO) | Auto-built | Locked after draft |
| `stageOfFailure` | String (datalist on Rework; auto-copied from `rejectionFailedStage` on Rejection) | Yes (UI & DTO) | Creator | Editable by SM / GM (pending GM) / Admin |
| `rejectionProcessTemplate` | String (22 templates or `'OTHERS'`) | Yes (UI on Rejection) | Creator / Inspector | Locked after draft (except Admin) |
| `rejectionFailedStage` | String | Yes (UI on Rejection) | Creator / Inspector | Locked after draft (except Admin) |
| `quantity` | Number (`min=1`) | Yes (UI) / Optional (DTO, DB default `1`) | Creator | Locked after draft (except Admin) |
| `defectDescription` | Text | Yes (UI & DTO) | Creator | Editable by SM / Admin |
| `inlineInspection.*` | Nested object (`InlineInspectionDto`) | Yes on submit for `INSPECTOR` & `SENIOR_MANAGER` (`mutation.service.ts:166,194`) | Inspector (on `NewReportPage` because `SIMPLIFIED_WORKFLOW=true`) / Admin | Locked after submit except allowed fields below |
| `inlineSmReview.*` | Nested object (`loopholeNote`, `decisionNote`, `biasedFlag`) | Yes on submit for `SENIOR_MANAGER` | **Not rendered in UI!** | N/A |
| Attachments (`file`) | Multipart (`pdf`, `jpg`, `jpeg`, `png`, `webp`, `doc`, `docx`; max 10 MB, max 10 files UI) | No | Creator (uploaded after report save) | Viewable by all auth users; delete UI Admin-only |

*(Note: `productId`, `partNumber`, `batchNumber`, `images` exist in DTO/entity and legacy endpoints but have no inputs on `NewReportPage.jsx`.)*

### 6.2 Inspector Review Modal (`ReportDetailPage.jsx` → `InspectReportDto`)

| Field | Type | Required | Who Fills | When Locked |
| :--- | :--- | :--- | :--- | :--- |
| `inspectionType` | `'REWORK' \| 'REJECTION'` | Yes (decision modal) | Inspector | Locked once submitted (status ≠ `PENDING_INSPECTION` / `INSPECTOR_DRAFT`) |
| `responsibleParty` | Enum `ResponsibleParty` (UI offers 7 on Rework, 6 on Rejection — omits `DESIGN_TEAM` on Rejection; `PROCESS` & `MACHINE` omitted from UI) | Yes (submit) / No (draft) | Inspector | Locked after submit (except Admin) |
| `responsibleId` | String (UUID if matched operator/vendor, else raw name/text) | Yes (UI when party selected) | Inspector | Locked after submit (except Admin) |
| `dcNumber` | String | Yes (UI when `responsibleParty === 'VENDOR'`) | Inspector | Locked after submit (except Admin) |
| `reworkDescription` | Text | Yes (UI on Rework) | Inspector | Locked after submit (except Admin) |
| `rejectionDescription` | Text | Yes (UI on Rejection) | Inspector | Locked after submit (except Admin) |
| `rejectionProcessTemplate` | String | Yes (UI on Rejection) | Inspector | Locked after submit (except Admin) |
| `rejectionFailedStage` | String | Yes (UI on Rejection) | Inspector | Locked after submit (except Admin) |
| `rejectionStageCosts` | JSON (`Record<stage, number>`, unit × qty) | Yes (UI on Rejection) | Inspector | Editable by Accounts (pending), SM, GM (pending GM), Admin |
| `errorType` | String | No (defaults `'Rework'`/`'Rejection'`) | Inspector | Editable by SM, Admin |
| `costEstimate` | Number (`>= 0`) | Yes (submit) / No (draft) | Inspector | Editable by Accounts, SM, GM, Admin |
| `lossAmount` | Number (`>= 0`) | No | Inspector | Editable by Accounts, SM, GM, Admin |
| `alternativeNote` | Text | No | Inspector | Locked after submit (except Admin) |
| `timeEstimateHours` | Number (`> 0`) | No (not rendered in modal) | API only | Editable by SM, Admin |

### 6.3 Accounts Cost Verification Modal (`ReportDetailPage.jsx` → `PATCH /fields` + `PATCH /status`)

| Field | Type | Required | Who Fills | When Locked |
| :--- | :--- | :--- | :--- | :--- |
| `materialCost` | Number (`>= 0`) | Yes on submit to SM (`workflow.service.ts:693`, UI defaults `0`) | Accounts | Locked once status leaves `PENDING_ACCOUNTS_REVIEW` / `ACCOUNTS_DRAFT` |
| `labourCost` | Number (`>= 0`) | Yes on submit to SM (`workflow.service.ts:693`, UI defaults `0`) | Accounts | Same |
| `otherCost` | Number (`>= 0`) | No (UI defaults `0`) | Accounts | Same |
| `costEstimate` (Total Cost) | Number (`>= 0`) | Yes on submit to SM (`workflow.service.ts:693`) | Accounts (auto-adjusted by delta in UI) | Editable later by SM, GM (pending GM), Admin |
| `lossAmount` | Number (`>= 0`) | Yes on submit to SM (`workflow.service.ts:693` — note UI labels it **Optional**!) | Accounts | Same |
| `costRemarks` (Details Description) | Text | Yes (UI `required`) | Accounts | Same |

### 6.4 Senior Manager Review Modal (`ReportDetailPage.jsx` → `SmReviewDto`)

| Field | Type | Required | Who Fills | When Locked |
| :--- | :--- | :--- | :--- | :--- |
| `loopholeNote` | Text | Yes (UI & DTO) | Senior Manager | Locked after submit (except Admin/SM field edit) |
| `costEstimate` | Number | Yes (UI & DTO) | Senior Manager | Editable by GM (pending GM), Admin, SM |
| `timeEstimateHours` | Number | No | Senior Manager | Editable by SM, Admin |
| `lossAmount` | Number | No | Senior Manager | Editable by GM (pending GM), Admin, SM |
| `forwardToGm` | Boolean (`'true'`/`'false'` select) | Yes (UI & DTO) | Senior Manager | Locked after submit |
| `biasedFlag` | Boolean checkbox | No (default `false`) | Senior Manager | Locked after submit |
| `decisionNote` | Text | Yes (UI & DTO) | Senior Manager | Editable by SM, Admin |
| `rejectionStageCosts` | JSON (passed silently from report) | No | Senior Manager | Editable by GM (pending GM), Admin, SM |

### 6.5 General Manager Approval / Reject Modals (`ReportDetailPage.jsx` → `GmApproveDto`)

| Field | Type | Required | Who Fills | When Locked |
| :--- | :--- | :--- | :--- | :--- |
| `approved` | Boolean (`true` for approve modal, `false` for reject modal) | Yes (DTO) | General Manager | Terminal/Locked after submit |
| `remarks` (Notes / Reason) | Text | Yes (UI enforces non-empty) / Optional (DTO) | General Manager | Locked after submit |
| `messageToSm` | Text (private; exposed only to `SM`, `GM`, `ADMIN` via `gmToSm` serializer group!) | No | General Manager | Locked after submit |
| `budgetApproved` | Number | No (not rendered in UI) | API only | Locked after submit |

### 6.6 Store Manager Issue Components Modal (`ReportDetailPage.jsx` → `PATCH /issue-components`)

| Field | Type | Required | Who Fills | When Locked |
| :--- | :--- | :--- | :--- | :--- |
| `remarks` | Text | No | Store Manager | Locked once `componentsIssued === true` |

*(Direct `POST /component-issue` accepts `reportId`, `issuedToId`, `components: [{ componentId, componentName, qty }]`, `remarks`, but has no UI form.)*

---

## 7. Data Model

### 7.1 Entities / Tables & Relationships

| Table | Entity File | Key Columns & Relationships | Status / Approval History Role |
| :--- | :--- | :--- | :--- |
| `defect_reports` | `defect-reports/defect-report.entity.ts` | `id` (UUID PK), `reportNumber` (unique `AGIPL-YYYY-ERR-XXXXX`), `raised_by_id` (FK→`users`, nullable), `raisedByRole` (`OPERATOR\|INSPECTOR\|SENIOR_MANAGER`), `scOrPoNo`, `scNo`, `poNo`, `componentName`, `errorTypeName`, `quantity`, `stageOfFailure`, `defectDescription`, `reworkDescription`, `images` (simple-json), `status` (`ReportStatus` enum), `inspectionType` (`'REWORK'\|'REJECTION'\|null`), `componentsIssued` (bool), `componentsIssuedById` (varchar), `componentsIssuedAt`, `issueRemarks`, `sales_description` (`accountsDescription` — unused in backend writes), `rejection_*` cols | **Primary source of current `status`** and `componentsIssued` flag |
| `report_sequence` | `defect-reports/report-sequence.entity.ts` | `id` (PK `'AGIPL'`), `lastValue` (int) | Monotonic sequence for `reportNumber` |
| `inspection_details` | `inspection/inspection-detail.entity.ts` | `id`, `report_id` (1:1→`defect_reports`), `inspector_id` (FK→`users`, nullable), `errorType`, `rootCause`, `responsibleParty` (enum, 9 values), `responsibleId` (varchar), `decision` (enum `REWORK\|SCRAP\|ALTERNATIVE`), `alternativeNote`, `costEstimate`, `materialCost`, `labourCost`, `otherCost`, `costRemarks`, `timeEstimateHours`, `lossAmount`, `reworkDescription`, `rejection_*`, `dc_number`, `reviewedAt` | Stores Inspector + Accounts cost verification details |
| `sm_review` | `sm-review/sm-review.entity.ts` | `id`, `report_id` (1:1→`defect_reports`), `sm_id` (FK→`users`, nullable), `loopholeNote`, `decisionNote`, `biasedFlag`, `forwardedToGm`, `reviewedAt` | Stores Senior Manager review decision |
| `gm_approval` | `gm-approval/gm-approval.entity.ts` | `id`, `report_id` (1:1→`defect_reports`), `gm_id` (FK→`users`, nullable), `approved` (bool), `remarks`, `messageToSm` (`@Expose({ groups: ['gmToSm'] })`), `budgetApproved`, `approvedAt` | Stores General Manager approval/rejection |
| `component_issue` | `component-issue/component-issue.entity.ts` | `id`, `report_id` (N:1→`defect_reports`), `store_manager_id` (FK→`users`, nullable), `components` (simple-json), `issued_to_id` (FK→`users`, nullable), `remarks`, `issuedAt` | Records Stores / RM material issuances |
| `audit_log` | `audit-log/audit-log.entity.ts` | `id`, `report_id` (N:1→`defect_reports`), `actor_id` (FK→`users`, nullable), `actorRole`, `actionType` (`AuditActionType`), `fieldName`, `oldValue`, `newValue`, `fromStatus`, `toStatus`, `note`, `timestamp` (+ legacy cols) | **Append-only status & field change history** |
| `report_attachments` | `attachments/report-attachment.entity.ts` | `id`, `report_id` (FK→`defect_reports`, `ON DELETE CASCADE`), `file_name`, `original_name`, `file_url`, `public_id`, `file_type`, `mime_type`, `file_size_bytes`, `uploaded_by_id` | Uploaded documents & photos |
| `salary_deduction` | `salary-deduction/salary-deduction.entity.ts` | `id`, `report_id` (FK→`defect_reports`), `operator_id` (FK→`users`, nullable), `amount`, `status` (varchar `PENDING/APPROVED/CANCELLED/PAID`), `reason`, `monthRef` | Auto-created on GM approve when `responsibleParty=OPERATOR` |
| `vendor_fault_log` | `vendor-fault/vendor-fault-log.entity.ts` | `id`, `report_id` (FK→`defect_reports`), `vendor_id` (FK→`vendors`), `note`, `recoveryAmount`, `recoveryStatus` (`RecoveryStatus` enum), `raisedAt`, `recoveredAt` | Auto-created on GM approve when `responsibleParty=VENDOR` |
| `users` | `users/user.entity.ts` | `id`, `name`, `email` (unique), `passwordHash` (`select: false`), `role` (`Role` enum), `department`, `salaryRefId`, `isActive` | User accounts & roles |
| `login_history` | `users/login-history.entity.ts` | `id`, `user_id` (FK→`users`, cascade), `ipAddress`, `userAgent`, `timestamp` | Successful login trail |
| `notifications` | `notifications/notification.entity.ts` | `id`, `user_id` (FK→`users`), `report_id` (FK→`defect_reports`, nullable), `channel` (`EMAIL\|APP\|APP_AND_EMAIL`), `type`, `message`, `read`, `status` (`QUEUED\|SENT\|FAILED\|DELIVERED`), `attemptCount`, `sentAt` | In-app notifications & WS delivery tracking |
| `email_logs` | `email/entities/email-log.entity.ts` | `id`, `recipient`, `cc`, `bcc`, `subject`, `content`, `isHtml`, `event` (`NotificationEvent`), `status` (`PENDING\|PROCESSING\|SENT\|FAILED\|CANCELLED`), `sentTime`, `retryCount`, `failureReason`, `relatedReportId`, `notificationId`, `providerMessageId` | Async email queue & delivery audit |
| `email_rate_limit_state` | Migration `1783560000000` (no entity class) | `key` (PK `'global'`), `windowStart`, `dispatchedCount` | Cluster-wide email batch rate limit |
| `email_monitoring_audit_logs` | `email-monitoring/entities/email-monitoring-audit-log.entity.ts` | `id`, `emailLogId`, `adminUserId`, `adminUsername`, `action`, `reason`, `timestamp` | Admin email queue override audit |
| `notification_preferences` | `email/entities/notification-preference.entity.ts` | `id`, `user_id` (1:1→`users`), `emailEnabled`, `inAppEnabled`, `dailySummary`, `weeklySummary`, `immediateNotifications` | **Unused** — never checked in delivery pipeline |
| `components`, `cost_rates`, `error_types`, `operators`, `vendors` | `master-data/*/*.entity.ts` | Master data lookup tables (`isActive` soft-delete flag); `components.stockQty` decremented by `ComponentIssueService` | Reference data |

> **Schema drift warning (see §12):** The committed migrations do **not** contain DDL adding `PENDING_ACCOUNTS_REVIEW` to `defect_reports_status_enum`, replacing `'SALES'` with `'ACCOUNTS'` in `users_role_enum`, or adding `inspectionType`, `sales_description`, `scNo`, `poNo`, `reworkDescription`, `rejection_*`, `materialCost`, `labourCost`, `otherCost`, `costRemarks`, or `messageToSm`. How live production PostgreSQL received those changes is **UNVERIFIED**.

---

## 8. Notifications

### 8.1 Delivery Architecture

1. Services emit domain events via `@nestjs/event-emitter` **after** DB transactions commit (`workflow.service.ts:62-88`, `mutation.service.ts:242-246`).
2. `NotificationListener` (`ecr-system/src/notifications/notification.listener.ts`) delegates to `StatusNotificationHandler` (`status-notification.handler.ts`) and `EventNotificationHandler` (`event-notification.handler.ts`).
3. `NotificationsService.create` (`notifications.service.ts:34-108`) applies a 10-second duplicate block (`userId + reportId + type`), saves a `notifications` row, pushes via Socket.IO (`gateway.pushToUser`), and queues an `email_logs` row (`emailService.queueEmail`).
4. `EmailQueueService` (`email/services/email-queue.service.ts`) processes `PENDING`/`FAILED` rows reactively on `email.logs.updated` + fallback cron (`EMAIL_QUEUE_CRON`, `0 */4 * * *` in `render.yaml:31`, default `EVERY_30_MINUTES` in code), max 5 emails per 12s cluster-wide, max 3 retries (`[2s, 5s, 15s]`). It tries Google Apps Script (`GMAIL_SCRIPT_URL`) or Gmail SMTP with automatic cross-fallback (`email.service.ts:200-318`).
5. `NotificationRetryCron` (`notification-retry.cron.ts:35-38`) is intentionally disabled (`0 0 1 1 *`) and calls a no-op stub `retryFailed()`.

### 8.2 Notification Matrix

> **Template note:** Although `ecr-system/src/email/templates/` contains `pending-review.html`, `approved.html`, `rejected.html`, `completed.html`, and `returned-for-correction.html`, `EmailService.queueEmail` forces `templateName = 'system-alert'` whenever `templateData.summaryTable` is present (`email.service.ts:343-344`). All workflow notifications below pass `summaryTable`, so **every workflow email renders `system-alert`**. Only `forgotPassword` explicitly passes `templateName: 'password-reset'` (`auth.service.ts:138`).

| Event / Trigger | Recipients | Channel | Email `event` / Template | Code Location |
| :--- | :--- | :--- | :--- | :--- |
| Status → `PENDING_INSPECTION` | All active `INSPECTOR` users | `APP_AND_EMAIL` | `ReportCreated` / `system-alert` | `status-notification.handler.ts:22-47` |
| Status → `PENDING_ACCOUNTS_REVIEW` (incl. RM intake) | All active `ACCOUNTS` users | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:49-72` |
| Status → `ACCOUNTS_DRAFT` | All active `SENIOR_MANAGER` users *(unexpected on draft!)* | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:74-96` |
| Status → `PENDING_SM_REVIEW` | All active `SENIOR_MANAGER` users | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:98-121` |
| Status → `PENDING_GM_APPROVAL` | All active `GENERAL_MANAGER` users | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:123-146` |
| Status → `APPROVED` | All active `ACCOUNTS`, `STORE_MANAGER`, `ADMIN`, plus private summary email to all active `SENIOR_MANAGER` (`$` currency typo in private email!) | `APP_AND_EMAIL` | `ReportApproved` (`ReportUpdated` for Admin/SM private) / `system-alert` | `status-notification.handler.ts:148-213,310-355` |
| Status → `COMPONENTS_ISSUED` | All active `ACCOUNTS` + Inspector (or raiser if `INSPECTOR`) + all active `ADMIN` | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:215-261` |
| Status → `REJECTED` | Inspector (fallback `raisedById`) + all active `ACCOUNTS` + all active `ADMIN` + private summary email to `SENIOR_MANAGER` | `APP_AND_EMAIL` | `ReportRejected` (`ReportUpdated` for Admin/SM private) / `system-alert` | `status-notification.handler.ts:263-308,310-355` |
| Status → `REWORK_IN_PROGRESS` | `raisedById` + `inspectionDetail.inspectorId` | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:368-406` |
| Status → `NEW_PRODUCTION` | `raisedById` + `inspectionDetail.inspectorId` | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:408-446` |
| Status → `CLOSED` | All active `ADMIN` users | `APP_AND_EMAIL` | `ReportUpdated` / `system-alert` | `status-notification.handler.ts:357-366` |
| Event `component.issued` | `issuedToId` user | `APP_AND_EMAIL` | `ComponentIssued` / `system-alert` | `event-notification.handler.ts:21-56` |
| Event `salary.deduction.created` | All active `ADMIN` users | `APP_AND_EMAIL` | `SalaryDeduction` / `system-alert` | `event-notification.handler.ts:58-87` |
| Event `vendor.fault.created` | All active `ADMIN` users | `APP_AND_EMAIL` | `VendorFault` / `system-alert` | `event-notification.handler.ts:89-125` |
| Forgot password | Requesting user | Email only | `Reminder` / `password-reset` | `auth.service.ts:132-145` |

---

## 9. Integrations (RM App / V-SMART)

### 9.1 Authentication

- **Inbound (RM → ECR):** `InternalSecretGuard` compares `req.headers['x-internal-secret']` against `process.env.ECR_INTERNAL_SECRET` using plain string `!==` (`ecr-system/src/internal/guards/internal-secret.guard.ts:6-10`). If `ECR_INTERNAL_SECRET` is unset, guard rejects all calls (`!secret || secret !== undefined`).
- **Outbound (ECR → RM):** Sends `x-internal-secret` header using `RM_INTERNAL_SECRET` → `ECR_INTERNAL_SECRET` → hardcoded fallback `[REDACTED]` (`ecr-system/src/notifications/notification.listener.ts:201-206`). Target URL uses `RM_API_URL` → hardcoded fallback `https://v-smart-backend.onrender.com` (`notification.listener.ts:199`). `render.yaml:28-29` also sets a plaintext value (`[REDACTED]`) for `RM_INTERNAL_SECRET`.

### 9.2 Inbound Calls (RM → ECR)

| Endpoint | DTO & Payload | Behavior & Auth | Failure Handling |
| :--- | :--- | :--- | :--- |
| `POST /api/internal/rm-intake` (`internal.controller.ts:24-42`) | `RmIntakeDto`: `type` (`'REWORK'\|'REJECTION'`), `scNumber`, `poNumber`, `component`, `quantityAffected` (int ≥ 1), `defectDescription`, `raisedByName`, optional `stageOfFailure`, `errorType`, `responsibleParty`, `operatorName`, `reworkDescription`, `rejectionDescription`, `rejectionProcessTemplate`, `rejectionFailedStage`, `rejectionStageCosts`, `costEstimation`, `lossEstimation`, `alternativeNotes` | Protected by `InternalSecretGuard`. Creates `DefectReport` with `status: PENDING_ACCOUNTS_REVIEW`, `raisedByRole: OPERATOR`, `raisedById: null`, plus `InspectionDetail` (`inspectorId: null`). Returns `{ reportId, reportNumber }`. Emits `report.status.changed` with `fromStatus: PENDING_INSPECTION`. | Wraps errors in `InternalServerErrorException`. **No `AuditLog` written.** If `responsibleParty` is invalid/missing, sets `null` (fails if DB column is `NOT NULL`). Subject to global `IdempotencyInterceptor` (`userId='anonymous'`, 10-min TTL). |
| `POST /api/internal/material-issued` (`internal.controller.ts:44-48`) | `MaterialIssuedDto`: `ecrId`, `reportNumber`, `issuedAt`, `issuedQty` (> 0), `stockTransactionId`, `issuedByName` | Protected by `InternalSecretGuard`. Looks up report by `reportNumber` (**ignores `ecrId`**). If status is already `COMPONENTS_ISSUED` or `CLOSED`, returns `{ success: true, message: 'Already processed' }`. Else requires `APPROVED`. Creates `ComponentIssue` row (`issuedToId: null`, `storeManagerId: null`, `source: 'RM_VSMART'`), sets `componentsIssued=true`, `componentsIssuedAt`, `componentsIssuedById='RM_SYSTEM'`, `status='COMPONENTS_ISSUED'`. Emits `report.status.changed`. | Returns 404 if `reportNumber` missing, 400 if status ≠ `APPROVED`. **No DB transaction, no `pessimistic_write` lock, no `AuditLog`, does not decrement ECR `components.stockQty`, and emits wrong `fromStatus: COMPONENTS_ISSUED`.** |
| `GET /api/internal/approved-reports` (`internal.controller.ts:50-54`) | None | Protected by `InternalSecretGuard`. Returns all reports with `status = 'APPROVED'` ordered by `createdAt DESC`: `{ ecrId, reportNumber, type, scNumber, poNumber, component, quantityAffected, approvedAt, componentsIssued }`. | Standard NestJS error handling. |

### 9.3 Outbound Calls (ECR → RM)

| Trigger | Method & URL | Payload | Failure Handling |
| :--- | :--- | :--- | :--- |
| `@OnEvent('report.status.changed')` when `status === 'APPROVED'` (`notification.listener.ts:192-257`) | `POST ${rmApiUrl}/api/internal/ecr/material-pending` | `{ ecrId, reportNumber, type, scNumber, poNumber, component, quantityAffected, approvedAt }` with header `x-internal-secret` | Logs non-OK response or thrown error to console (`manual retry needed`). **No retry queue, no outbox, no timeout/AbortSignal, no DB flag recording sync status.** |

### 9.4 How a Stores Issue in RM Reflects in ECR

1. GM approves the report → status becomes `APPROVED` → `NotificationListener.handleApprovedNotifyRm` posts to RM `/api/internal/ecr/material-pending` (fire-and-forget). RM can also poll `GET /api/internal/approved-reports` for missed approvals.
2. When Stores issues material in RM/V-SMART, RM calls `POST /api/internal/material-issued` (`internal.controller.ts:44-48`).
3. ECR matches strictly on `reportNumber` (ignoring `ecrId`), inserts a `component_issue` record with `components[0].source = 'RM_VSMART'` and `remarks` containing `issuedByName`, `issuedAt`, and `stockTransactionId`.
4. ECR sets `defect_reports.componentsIssued = true`, `componentsIssuedById = 'RM_SYSTEM'`, `componentsIssuedAt = new Date(dto.issuedAt)`, `status = 'COMPONENTS_ISSUED'`. It does **not** touch `components.stockQty` in ECR or write an `audit_log` entry.
5. ECR emits `report.status.changed`, notifying `ACCOUNTS`, Inspector (if `inspectorId` exists — which is `null` on RM-originated reports!), and `ADMIN`.

---

## 10. Reports, Dashboards & Exports Dependent on Status Values

| Screen / Service | File | Status Dependency / Logic | Notable Discrepancies |
| :--- | :--- | :--- | :--- |
| Executive KPIs API | `ecr-system/src/analytics/analytics.service.ts:40-115` | `closedReports`: `componentsIssued === true \|\| status === CLOSED`. `openReports`: `total - closed - rejected`. `pendingInspect`: `PENDING_INSPECTION \| INSPECTOR_DRAFT`. `pendingAccounts`: `PENDING_ACCOUNTS_REVIEW \| ACCOUNTS_DRAFT`. `pendingSm`: `PENDING_SM_REVIEW`. `pendingGm`: `PENDING_GM_APPROVAL`. `pendingStore`: `APPROVED && !componentsIssued`. | `COMPONENTS_ISSUED` counts as `closedReports` even if status is not `CLOSED`. `DRAFT` reports are **included** in `totalReports` & `openReports`. |
| SLA Metrics API | `ecr-system/src/analytics/analytics.service.ts:240-298` | Avg resolution days calculated **only** on `status = CLOSED`; queue counts use exact status list above. | `CLOSED` has no UI button, so `averageResolutionDays` may stay `0`. |
| Rule-based Insights API | `ecr-system/src/analytics/analytics.service.ts:154-179` | Counts `status = PENDING_INSPECTION` only for bottleneck warning (excludes `INSPECTOR_DRAFT`). | Formats cost with `$` instead of `₹`. |
| `OperatorDashboard` | `frontend/src/pages/dashboards/OperatorDashboard.jsx:22` | Active = `status !== 'CLOSED'`. | Includes `REJECTED` reports as "Active"! |
| `InspectorDashboard` | `frontend/src/pages/dashboards/InspectorDashboard.jsx:25,32-34` | Queue = `PENDING_INSPECTION \|\| INSPECTOR_DRAFT`; fetches `?status=INSPECTOR_DRAFT` separately; computes `completedToday` & `avgTime` from `r.auditLogs`. | `GET /defect-reports` does **not** return `auditLogs`, so `completedToday` and `avgTime` are always `0`/`0m`. |
| `AccountsDashboard` | `frontend/src/pages/dashboards/AccountsDashboard.jsx:28-29,81` | Pending = `PENDING_ACCOUNTS_REVIEW \|\| ACCOUNTS_DRAFT`; Final Queue = `APPROVED, REJECTED, COMPONENTS_ISSUED, REWORK_IN_PROGRESS, NEW_PRODUCTION, CLOSED`. | Reads non-existent `r.closedAt` (falls back to `r.updatedAt`). |
| `SeniorManagerDashboard` | `frontend/src/pages/dashboards/SeniorManagerDashboard.jsx:19,48` | Queue = `PENDING_SM_REVIEW`. | "Average Review Time" hardcoded to `'2.5 hrs'`; `decision` column blank (`findAll` doesn't load it). |
| `GeneralManagerDashboard` | `frontend/src/pages/dashboards/GeneralManagerDashboard.jsx:28` | Queue = `PENDING_GM_APPROVAL`. | Uses KPI `totalLoss` & `openReports`. |
| `StoreManagerDashboard` | `frontend/src/pages/dashboards/StoreManagerDashboard.jsx:19-20,27` | Queue = `APPROVED && !componentsIssued`; issued today checks `componentsIssued && componentsIssuedAt`. | `storeDecision` column doesn't exist (always `'—'`). |
| `ReportsPage` | `frontend/src/pages/ReportsPage.jsx:354` | Status dropdown from `STATUS_LABELS`. | Uses client-side filter over `GET /defect-reports` (capped at `limit=500`, excludes `DRAFT`). |
| `Excel Export` | `frontend/src/services/excelExportService.js:80-89` | `open`: not in `['CLOSED','APPROVED','REJECTED']`; `closed`: `status === 'CLOSED'`; `pending`: in `['PENDING_INSPECTION','PENDING_ACCOUNTS_REVIEW','PENDING_SM_REVIEW','PENDING_GM_APPROVAL']`. | Disagrees with `AnalyticsService.getExecutiveKpis()` on `closed` and `pending` (`INSPECTOR_DRAFT`, `ACCOUNTS_DRAFT`, `APPROVED`, `COMPONENTS_ISSUED`). |
| `PDF Export` | `frontend/src/services/pdfExportService.js:39-48` | Identical status buckets to Excel export. | Same disagreement with KPIs. |
| `AnalyticsReportPDF` | `frontend/src/components/analytics/AnalyticsReportPDF.jsx:94-106,255-263` | Hardcodes 9 status names and converts snake_case to camelCase (`pendingInspection`, `pendingAccountsReview`, etc.) to read `kpis`. | **Mismatch:** `kpis` actually returns `pendingInspect`, `pendingAccounts`, `approvedReports`, `closedReports`, `rejectedReports`, so charts render `0`! |
| `WorkflowAnalyticsWidget` | `frontend/src/components/analytics/WorkflowAnalyticsWidget.jsx:21-27` | Reads `pendingInspect`, `pendingAccounts`, `pendingSm`, `pendingGm`, `pendingStore`. | Matches KPI response. |
| `ReportStatusWidget` | `frontend/src/components/analytics/ReportStatusWidget.jsx:21-30` | Reads `openReports`, `closedReports`. | Matches KPI response. |
| `EnterpriseAnalytics` | `frontend/src/pages/EnterpriseAnalytics.jsx:441` | Displays `STATUS_LABELS` / `STATUS_COLORS` badges in table. | Total Cost formatted with `$` instead of `₹`. |

---

## 11. Hardcoded Points (Change-Impact List)

### 11.1 Backend — Status Names, Role Names & Approval Order

| File | What Is Hardcoded |
| :--- | :--- |
| `ecr-system/src/common/enums/report-status.enum.ts:1-61` | `ReportStatus` (13 values), `RaisedByRole` (3 values), `Decision` (3), `ResponsibleParty` (9), `RecoveryStatus` (6) |
| `ecr-system/src/common/enums/role.enum.ts:1-9` | `Role` (7 values) |
| `ecr-system/src/defect-reports/defect-reports.controller.ts:39,45,74,80,86,92,102,111,123,132,138,146,155,164,173` | `@Roles(...)` per endpoint; explicit check blocking `body.status === ReportStatus.APPROVED` |
| `ecr-system/src/defect-reports/defect-reports-mutation.service.ts:62-68,137-236,276-341` | `mapRoleToRaisedBy` (`ADMIN`→`INSPECTOR`), creation routing (`OPERATOR`→`PENDING_INSPECTION`, `INSPECTOR`→`PENDING_ACCOUNTS_REVIEW`, `SENIOR_MANAGER`→`PENDING_GM_APPROVAL`), draft editing status checks & role checks |
| `ecr-system/src/defect-reports/defect-reports-workflow.service.ts:111-113,164-169,220-225,302,350-352,368,437-481,663-702,753-776` | **State machine `validTransitions` map** (lines 663-677), stage entry checks, `smAllowedFields` / `gmAllowedFields` / `accountsAllowedFields`, `allowedAccountsStatuses`, GM-only `APPROVED` block, self-review check, `issueComponents` `APPROVED` guard |
| `ecr-system/src/defect-reports/defect-reports.service.ts:144-165,228,348` | `DRAFT` scoping in `findOne`/`findAll`, `ADMIN` check in `hardDelete`/`bulkHardDelete` |
| `ecr-system/src/defect-reports/defect-report-serializer.interceptor.ts:14` | `gmToSm` exposure restricted to `SENIOR_MANAGER`, `ADMIN`, `GENERAL_MANAGER` |
| `ecr-system/src/defect-reports/utils/cost-calculator.ts:7-30,61` | 22 hardcoded `PROCESS_TEMPLATES` + `'OTHERS'`/`'Others'` |
| `ecr-system/src/internal/internal.controller.ts:34` | `fromStatus: ReportStatus.PENDING_INSPECTION` emitted on RM intake |
| `ecr-system/src/internal/internal.service.ts:70-112,144-184,197` | RM intake forces `raisedByRole: OPERATOR`, `status: PENDING_ACCOUNTS_REVIEW`, `validResponsibleParties` array; `handleMaterialIssued` checks `COMPONENTS_ISSUED`, `CLOSED`, `APPROVED`, sets `componentsIssuedById: 'RM_SYSTEM'`, emits `role: Role.STORE_MANAGER`; `getApprovedReportsForRm` filters `APPROVED` |
| `ecr-system/src/component-issue/component-issue.controller.ts:23,30` | `@Roles` (`STORE_MANAGER` write; `STORE_MANAGER`/`SM`/`GM`/`INSPECTOR` read) |
| `ecr-system/src/component-issue/component-issue.service.ts:44,75,97,104,116` | Requires `APPROVED`, sets `COMPONENTS_ISSUED`, `actorRole: Role.STORE_MANAGER` |
| `ecr-system/src/notifications/notification.listener.ts:78,125-163,195-212` | `switch (event.status)` routing; `handleApprovedNotifyRm` checks `status !== 'APPROVED'`; hardcoded RM URL & secret fallback `[REDACTED]` |
| `ecr-system/src/notifications/handlers/status-notification.handler.ts:22-446` | Every recipient role (`INSPECTOR`, `ACCOUNTS`, `SENIOR_MANAGER`, `GENERAL_MANAGER`, `STORE_MANAGER`, `ADMIN`), private SM email fields, and `$` currency symbol |
| `ecr-system/src/notifications/handlers/event-notification.handler.ts:60,91` | Hardcoded `Role.ADMIN` recipient |
| `ecr-system/src/notifications/notifications.service.ts:131-146` | `canAccessReportNotifications` hardcoded role list |
| `ecr-system/src/salary-deduction/salary-deduction.controller.ts:15,21,31,37` & `service.ts:180` | `@Roles` + `actorRole: Role.GENERAL_MANAGER` |
| `ecr-system/src/vendor-fault/vendor-fault.controller.ts:15,21,31,37` & `service.ts:160` | `@Roles` (`ADMIN` missing on `POST`) + `actorRole: Role.GENERAL_MANAGER` |
| `ecr-system/src/attachments/attachments.controller.ts:29,91` | `@Roles` (`INSPECTOR`, `OPERATOR`, `SM`, `ADMIN`) |
| `ecr-system/src/audit-log/audit-log.controller.ts:17` | `@Roles` (`ADMIN`, `GM`, `SM`) |
| `ecr-system/src/analytics/analytics.controller.ts:14-62` | `@Roles` per analytics endpoint |
| `ecr-system/src/analytics/analytics.service.ts:75-97,161,244,251-287` | All status grouping logic for KPIs, insights, SLA |
| `ecr-system/src/users/users.controller.ts:26-53` | `@Roles` per user endpoint |
| `ecr-system/src/auth/auth.service.ts:50-58,60,82,94` | Portal role check (`ADMIN` vs non-`ADMIN`) |
| `ecr-system/src/email/email.controller.ts:14` & `email-monitoring.controller.ts:21` | `@Roles(Role.ADMIN)` |
| `ecr-system/src/common/controllers/base-crud.controller.ts:75,84,93` | `@Roles(Role.ADMIN, Role.STORE_MANAGER)` on `POST`/`PATCH`, `ADMIN` on `DELETE` |
| `ecr-system/src/email/services/email.service.ts:343-366` | Template selection keywords (`'approved'`, `'rejected'`, `'correction'`, `'completed'`, `'closed'`) |

### 11.2 Database Constraints & Migrations

| File | Hardcoded DB Enum / Constraint |
| :--- | :--- |
| `ecr-system/src/migrations/1783487119085-PostgresMigration.ts:10-17,31-32,37-38,63,78` | `defect_reports_status_enum` (missing `PENDING_ACCOUNTS_REVIEW`), `users_role_enum` (has `'SALES'`, missing `'ACCOUNTS'`), `defect_reports_raisedbyrole_enum`, `inspection_details_responsibleparty_enum`, `inspection_details_decision_enum`, `audit_log_actiontype_enum`, `vendor_fault_log_recoverystatus_enum`, `notifications_*_enum`, `email_logs_*_enum`; `NOT NULL` on `raised_by_id`, `inspector_id`, `responsibleParty`, `decision`, `store_manager_id`, `issued_to_id` |
| `ecr-system/src/migrations/1783510000000-AddAccountsDraftStatus.ts` | Adds `'ACCOUNTS_DRAFT'` to `defect_reports_status_enum` |
| `ecr-system/src/migrations/1783520000000-AddInspectorDraftStatus.ts` | Adds `'INSPECTOR_DRAFT'` to `defect_reports_status_enum` |
| `ecr-system/src/migrations/1783530000000-AddCustomerAndMaterialToResponsiblePartyEnum.ts` | Adds `'CUSTOMER'`, `'MATERIAL'` |
| `ecr-system/src/migrations/1783540000000-AddInlineQualityAndVendorQualityToResponsiblePartyEnum.ts` | Adds `'INLINE_QUALITY'`, `'VENDOR_QUALITY'`, `'DESIGN_TEAM'` |
| `ecr-system/src/migrations/1783560000000-AddEmailProcessingAndResetEnums.ts` | Adds `'PROCESSING'`, `'PasswordReset'` |

### 11.3 Frontend — Status Names, Role Names, Labels & Approval Order

| File | What Is Hardcoded |
| :--- | :--- |
| `frontend/src/utils/constants.js:1-92` | `SIMPLIFIED_WORKFLOW = true`, `STATUS_COLORS`, `STATUS_LABELS`, `ROLES`, `PROCESS_TEMPLATES` (duplicated from backend!) |
| `frontend/src/index.css:279-290` | `.badge-draft`, `.badge-pending`, `.badge-review`, `.badge-approval`, `.badge-approved`, `.badge-rejected`, `.badge-closed`, `.badge-admin`, `.badge-operator`, `.badge-inspector`, `.badge-sm`, `.badge-gm` |
| `frontend/src/main.jsx:60-76` | `<RoleGuard allowedRoles={...}>` for `/users`, `/master-data`, `/audit`, `/admin/emails` |
| `frontend/src/components/layout/Sidebar.jsx:6,55,61` | `roleLabels`, Analytics & Admin visibility arrays |
| `frontend/src/pages/LoginPage.jsx:54,62,73` | Admin vs Staff portal role checks |
| `frontend/src/pages/Dashboard.jsx:15-24` | Role-to-dashboard `switch` |
| `frontend/src/pages/NewReportPage.jsx:55,61,104,1449` | Allowed creator roles, `isSimplifiedInspector`, `'DRAFT'` edit gate, `formStatus === 'DRAFT'` button gate |
| `frontend/src/pages/ReportDetailPage.jsx:191,238,255-269,522-540,579-599,683,784,940-985,1049,1703` | Hardcoded modal auto-close status checks, `canEdit` role+status+field matrices, action button guards, `status === 'PENDING_SM_REVIEW'` / `'PENDING_GM_APPROVAL'` / `'APPROVED'` / `'PENDING_ACCOUNTS_REVIEW'` / `'ACCOUNTS_DRAFT'`, **numbered sequential comments labels (`1. Inspector`, `2. Accounts`, `3. Senior Manager`, `4. General Manager`)**, `accountsDescription` visibility on `APPROVED` |
| `frontend/src/pages/ReportsPage.jsx:36,294` | `isAdmin`, New Report button role array |
| `frontend/src/components/ReportAttachments.jsx:35` | `isAdmin` delete button check |
| `frontend/src/pages/dashboards/OperatorDashboard.jsx:22,42` | `status !== 'CLOSED'`, `SIMPLIFIED_WORKFLOW` |
| `frontend/src/pages/dashboards/InspectorDashboard.jsx:25,32-49` | `INSPECTOR_DRAFT`, `PENDING_INSPECTION` |
| `frontend/src/pages/dashboards/AccountsDashboard.jsx:28-29,51-54` | Pending & Final queue status arrays |
| `frontend/src/pages/dashboards/SeniorManagerDashboard.jsx:19` | `PENDING_SM_REVIEW` |
| `frontend/src/pages/dashboards/GeneralManagerDashboard.jsx:28` | `PENDING_GM_APPROVAL` |
| `frontend/src/pages/dashboards/StoreManagerDashboard.jsx:19` | `APPROVED && !componentsIssued` |
| `frontend/src/services/excelExportService.js:80-89` | Hardcoded status arrays for `open`, `closed`, `pending` |
| `frontend/src/services/pdfExportService.js:39-48` | Hardcoded status arrays for `open`, `closed`, `pending` |
| `frontend/src/components/analytics/AnalyticsReportPDF.jsx:97-105,255-263` | Hardcoded 9-status list & camelCase mapping |
| `frontend/src/components/analytics/WorkflowAnalyticsWidget.jsx:21-27` | Hardcoded 5-stage ordered pipeline labels |
| `frontend/src/pages/UsersPage.jsx:12` | Default role `'OPERATOR'` |
| `frontend/src/pages/dashboards/EmailMonitoringDashboard.jsx:401-402` | Hardcoded event filter options |

### 11.4 Config / Deployment

| File | What Is Hardcoded |
| :--- | :--- |
| `render.yaml:26-31` | `RM_API_URL`, plaintext `RM_INTERNAL_SECRET` (`[REDACTED]`), `EMAIL_QUEUE_CRON` |

---

## 12. Gaps (Bugs, Dead Ends, Expected-Flow Mismatches & Race Conditions)

### 12.1 Mismatches vs Expected Flow

1. **No post-GM Accounts remarks/verification step:** Expected flow has `GM approval -> Accounts remarks/verification (Stores notified at the same time) -> Stores issue material -> Closed`. In code, GM approval moves directly to `APPROVED`, notifies **Accounts, Store Manager, Admin, SM, and RM App all at once** (`status-notification.handler.ts:148-213`, `notification.listener.ts:192-257`). `ACCOUNTS` is explicitly **blocked** from editing any field once status is `APPROVED` (`workflow.service.ts:468-476`), and `accountsDescription` (`sales_description`) is never included in `accountsAllowedFields` even though `ReportDetailPage.jsx:784` displays it at `APPROVED`.
2. **No UI path to `CLOSED` (or `REWORK_IN_PROGRESS` / `NEW_PRODUCTION`):** Expected flow ends at `Closed`. In code, issuing material stops at `COMPONENTS_ISSUED`, and there is **no button anywhere in the frontend** to transition `COMPONENTS_ISSUED` → `REWORK_IN_PROGRESS` / `NEW_PRODUCTION` / `CLOSED` or `APPROVED` → `CLOSED`.
3. **Accounts Draft notifies Senior Managers:** Saving an `ACCOUNTS_DRAFT` sends `APP_AND_EMAIL` to all active `SENIOR_MANAGER` users (`status-notification.handler.ts:74-96`).
4. **SM creating a report skips Accounts & fails in UI:** `POST /defect-reports` by `SENIOR_MANAGER` jumps directly to `PENDING_GM_APPROVAL` (skipping Accounts), requiring `inlineSmReview`, which `NewReportPage.jsx` never collects (`mutation.service.ts:194-198`).
5. **RM intake skips `PENDING_INSPECTION`:** `POST /internal/rm-intake` sets `raisedByRole: OPERATOR` and `raisedById: null`, yet jumps straight to `PENDING_ACCOUNTS_REVIEW` (`internal.service.ts:70-73`).

### 12.2 Critical Bugs

1. **Deadlock / crash in `DefectReportsWorkflowService.issueComponents` (`workflow.service.ts:744-774` ↔ `component-issue.service.ts:32-99`):**
   - Outer Transaction A acquires `pessimistic_write` on `defect_reports`.
   - It then calls `ComponentIssueService.issueComponents`, which opens a **separate** Transaction B on a new `QueryRunner`, looks up `Component` by `id: report.componentName` (a name string, not a UUID!), and attempts to `UPDATE defect_reports` while Transaction A holds `FOR UPDATE` on that row — causing UUID cast errors, `NotFoundException`, or row-lock deadlock.
   - If it ever succeeded, both transactions emit `component.issued` and `report.status.changed` (duplicate events).
2. **`ReportDetailPage.jsx:806-812` TDZ crash:** Editing `rejectionStageCosts` on an `'OTHERS'` template references `currentCosts` before `let currentCosts = {}` is declared (`ReferenceError`).
3. **`NewReportPage.jsx:860-895` duplicate input:** `DESIGN_TEAM` block is copy-pasted twice in the Rework form.
4. **`ReportDetailPage.jsx:1049,701-708` missing `DESIGN_TEAM`:** Omitted from Rejection inspect dropdown and display check.
5. **`INSPECTOR_DRAFT` dead end in UI:** `ReportDetailPage.jsx:579` and `NewReportPage.jsx:104` only allow editing `status === 'DRAFT'`, blocking Inspectors from editing `INSPECTOR_DRAFT` from `InspectorDashboard.jsx:153` ("Edit Draft" button).
6. **`lossAmount` validation mismatch:** Accounts modal labels `Loss Amount (₹) (Optional)` (`ReportDetailPage.jsx:1810`), while backend rejects `PENDING_SM_REVIEW` submission if `insp.lossAmount == null` (`workflow.service.ts:693`).
7. **`AnalyticsReportPDF.jsx:96-107,255-263` zeroed charts:** Reads non-existent KPI keys (`pendingInspection`, `pendingAccountsReview`, etc.) instead of `pendingInspect`, `pendingAccounts`, etc.
8. **`InspectorDashboard.jsx:33` & `AdminDashboard.jsx:18` always `0`:** Read `r.auditLogs` from `GET /defect-reports`, which does not load that relation (`defect-reports.service.ts:174-177`).
9. **Currency inconsistency:** `status-notification.handler.ts:323-324`, `analytics.service.ts:170`, and `EnterpriseAnalytics.jsx:441` display `$` instead of `₹`.
10. **Schema / migration drift:** `PostgresMigration` lacks `PENDING_ACCOUNTS_REVIEW`, `ACCOUNTS` (has `'SALES'`), and ~14 entity columns used in code (`inspectionType`, `materialCost`, `labourCost`, `otherCost`, `costRemarks`, `scNo`, `poNo`, `reworkDescription`, `rejection_*`, `sales_description`, `messageToSm`).
11. **`calculateTotalCost` silently returns `0`** if `failedStage` is not found in `PROCESS_TEMPLATES[template]` (`cost-calculator.ts:68-71`), wiping out `materialCost + labourCost + otherCost` too.
12. **Double-handling of `quantity` multiplication** for `rejectionStageCosts` relies on a fragile heuristic (`Math.abs(rawSum - costEst) <= 2 && rawSum >= qty * 2`) in `NewReportPage.jsx:115` and `ReportDetailPage.jsx:279`.
13. **Security & access gaps:** Unauthenticated `GET /master-data/*`; no ownership check on `PATCH /notifications/:id/read` or `DELETE /reports/:id/attachments/:attId`; `IdempotencyInterceptor` runs before `JwtAuthGuard` so `userId` is `'anonymous'` (`idempotency.interceptor.ts:41-42`); hardcoded fallback RM secret `[REDACTED]` in `notification.listener.ts:201-206` and plaintext value in `render.yaml:28-29`.
14. **RM integration data integrity gaps:** `handleMaterialIssued` ignores `ecrId`, runs with no DB transaction/lock/audit log, emits wrong `fromStatus: COMPONENTS_ISSUED`, and `handleApprovedNotifyRm` has no retry/outbox/timeout.

### 12.3 Race Conditions & Concurrency Issues

1. **Nested-transaction row-lock deadlock** between `DefectReportsWorkflowService.issueComponents` and `ComponentIssueService.issueComponents` (see above).
2. **`InternalService.handleMaterialIssued` (`internal.service.ts:132-194`):** Read-then-write without transaction or `pessimistic_write` lock — concurrent RM callbacks can insert duplicate `ComponentIssue` rows and emit duplicate notifications.
3. **`DefectReportsMutationService.generateReportNumber` (`mutation.service.ts:45-54`):** Reads `report_sequence` **without** `pessimistic_write` (unlike `InternalService.createFromRM:43-46`) — concurrent report creates can collide on unique `reportNumber`.
4. **`IdempotencyInterceptor` cross-user collision (`idempotency.interceptor.ts:41-54`):** Because `req.user` is not yet populated when global interceptors execute, all users share key prefix `'anonymous'`. Two users submitting identical payloads within 10 min return a 409 or a cached response belonging to the first user.
5. **Dual-step Accounts submission (`ReportDetailPage.jsx:171-189`):** Fires `PATCH /fields` followed by a separate `PATCH /status` request; failure between the two leaves updated costs in DB while status stays `PENDING_ACCOUNTS_REVIEW`.
6. **In-memory caches & idempotency:** `BaseCrudController.cache`, `AnalyticsService.cache`, and `IdempotencyInterceptor.cache` are process-local — unsafe across multiple instances.
