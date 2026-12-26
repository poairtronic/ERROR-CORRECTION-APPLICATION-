# Phase 2 REST API Specification — Dual-Approval Flow (`TYPE_1` / `TYPE_2`)

> **Status:** Design spec only — **NOT implemented in Phase 1**.  
> **Scope:** Defines the REST API contracts, RBAC, and validation rules for `activeFlowType`, `SENIOR_APPROVER`, and `TYPE_2` reports while keeping `TYPE_1` behaviour unchanged.

---

## Base URL & Auth Summary

| Property | Value |
| :--- | :--- |
| **Base URL** | `/api` (existing NestJS global prefix in `ecr-system/src/main.ts:104`) |
| **Authentication** | HttpOnly JWT cookie `token` (primary) **or** `Authorization: Bearer <JWT>` header (fallback) |
| **Content Type** | `application/json` |
| **Rate Limiting** | Global `ThrottlerGuard` (`60 req / 60s` default) |
| **Role Enforcement** | `@Roles(...)` + `RolesGuard` (DB-revalidated active user & role via `JwtStrategy`) |
| **Login Portal** | `SENIOR_APPROVER` logs in through the **Staff Portal** (`portal: 'user'`), same as all non-`ADMIN` roles; created only by `ADMIN` via `POST /api/admin/users` |

---

## Role Definition: `SENIOR_APPROVER`

| Capability | Allowed? | Constraints |
| :--- | :---: | :--- |
| Log in (Staff Portal) | Yes | Created by `ADMIN` only, own email & password |
| View Dashboard, Reports, Report Detail, Notifications | Yes | Same visibility scope as `SENIOR_MANAGER` |
| View Analytics (`/api/analytics/*`) | Yes | Same 9 analytics endpoints as `SENIOR_MANAGER` |
| View Audit Log (`/api/audit-logs`, `/api/audit-logs/:id`) | Yes | Same as `SENIOR_MANAGER` / `GENERAL_MANAGER` / `ADMIN` |
| View Component Issues / Salary Deductions / Vendor Faults by report | Yes | Read-only (`GET .../report/:reportId`) |
| View Users list (`GET /api/users`) | Yes | Same as `SENIOR_MANAGER` |
| Create Defect Report (`POST /api/defect-reports`) | **No (`403`)** | Explicitly disallowed |
| Update Draft Report (`PATCH /api/defect-reports/:id`) | **No (`403`)** | Explicitly disallowed |
| Edit Entire Form Fields (`PATCH /api/defect-reports/:id/field` & `/fields`) | Yes | **Only** when `report.flowType === 'TYPE_2'` **AND** `report.status === 'PENDING_SENIOR_APPROVAL'`. Cannot edit `status`, `flowType`, `id`, `reportNumber`, `raisedById`, `raisedByRole`, `createdAt`, `updatedAt`. |
| Senior Approve / Reject (`PATCH /api/defect-reports/:id/senior-approve`) | Yes | **Only** when `report.flowType === 'TYPE_2'` **AND** `report.status === 'PENDING_SENIOR_APPROVAL'`. Approve transitions **directly to `APPROVED`** (notifies Stores & triggers RM webhook — **no GM step**). Reject transitions to `REJECTED`. |
| Generic Status Change (`PATCH /api/defect-reports/:id/status`) | **No (`403`)** | Explicitly disallowed |
| GM Approve / SM Review / Inspect / Issue Components | **No (`403`)** | Dedicated to their own roles |
| Hard Delete / Admin / Email Monitoring / Master Data writes | **No (`403`)** | `ADMIN` (and `STORE_MANAGER` master-data write) only |

---

## Endpoints Overview

### App Settings
- `GET /api/app-settings`
- `PATCH /api/app-settings`

### Senior Approval & Full-Form Edit
- `GET /api/defect-reports/{id}/senior-approval`
- `PATCH /api/defect-reports/{id}/senior-approve`
- `PATCH /api/defect-reports/{id}/field` *(extended role rule — existing route)*
- `PATCH /api/defect-reports/{id}/fields` *(extended role rule — existing route)*

### Existing Endpoints Extended with `SENIOR_APPROVER` (Read-Only Access)
- `GET /api/analytics/kpis`, `trends`, `root-causes`, `insights`, `vendor-intelligence`, `operator-intelligence`, `material-intelligence`, `machine-intelligence`, `sla`
- `GET /api/audit-logs`, `GET /api/audit-logs/{id}`
- `GET /api/users`
- `GET /api/component-issue/report/{reportId}`
- `GET /api/salary-deduction/report/{reportId}`
- `GET /api/vendor-fault/report/{reportId}`

### Existing Endpoints Modified in Phase 2 for `TYPE_2` Routing
- `POST /api/defect-reports` — snapshots `app_settings.active_flow_type` into `defect_reports."flowType"` on creation (existing reports keep their stored `flowType`).
- `POST /api/internal/rm-intake` — snapshots `app_settings.active_flow_type` into `defect_reports."flowType"` on creation.
- `PATCH /api/defect-reports/{id}/status` — when `flowType === 'TYPE_2'` and Accounts submits to next stage, routes to `PENDING_SENIOR_APPROVAL` instead of `PENDING_SM_REVIEW` (or per final Phase 2 routing decision — `TYPE_1` remains unchanged: `PENDING_SM_REVIEW` → `PENDING_GM_APPROVAL` → `APPROVED`).
- `POST /api/admin/users` & `PATCH /api/admin/users/{id}` — accepts `role: 'SENIOR_APPROVER'` (via updated `Role` enum).

---

### `APP SETTINGS`

#### `GET /api/app-settings`
> Returns the current global workflow mode (`TYPE_1` or `TYPE_2`) applied to newly created defect reports.

**Headers**
| Header | Value | Required |
| :--- | :--- | :--- |
| `Authorization` | `Bearer <JWT>` (or HttpOnly `token` cookie) | Yes |

**Success Response** — `200 OK`
```json
{
  "id": 1,
  "activeFlowType": "TYPE_1",
  "updatedById": "uuid | null",
  "updatedAt": "2026-12-26T05:45:00.000Z"
}
```

**Error Codes**
| Code | Meaning |
| :--- | :--- |
| `401` | Unauthorized — missing or invalid JWT |
| `500` | Internal Server Error |

---

#### `PATCH /api/app-settings`
> Updates `active_flow_type` for newly created reports only; in-flight and historical reports keep their own `flowType`.

**Headers**
| Header | Value | Required |
| :--- | :--- | :--- |
| `Content-Type` | `application/json` | Yes |
| `Authorization` | `Bearer <JWT>` (or HttpOnly `token` cookie; role: `ADMIN`) | Yes |

**Request Body**
```json
{
  "activeFlowType": "TYPE_2" // required — "TYPE_1" | "TYPE_2"
}
```

**Success Response** — `200 OK`
```json
{
  "id": 1,
  "activeFlowType": "TYPE_2",
  "updatedById": "uuid",
  "updatedAt": "2026-12-26T05:50:00.000Z"
}
```

**Error Codes**
| Code | Meaning |
| :--- | :--- |
| `400` | Bad Request — `activeFlowType` must be `'TYPE_1'` or `'TYPE_2'` |
| `401` | Unauthorized — missing or invalid JWT |
| `403` | Forbidden — caller is not `ADMIN` |
| `500` | Internal Server Error |

---

### `SENIOR APPROVAL`

#### `GET /api/defect-reports/{id}/senior-approval`
> Retrieves the `senior_approval` decision record for a defect report, if present.

**Headers**
| Header | Value | Required |
| :--- | :--- | :--- |
| `Authorization` | `Bearer <JWT>` (or HttpOnly `token` cookie) | Yes |

**Success Response** — `200 OK`
```json
{
  "id": "uuid",
  "reportId": "uuid",
  "approverId": "uuid | null",
  "approved": true,
  "loopholeNote": "Inadequate fixture clamp torque check prior to grinding",
  "decisionNote": "Approved for immediate rework and store issue",
  "biasedFlag": false,
  "remarks": "Proceed directly to Stores",
  "approvedAt": "2026-12-26T06:00:00.000Z"
}
```

**Error Codes**
| Code | Meaning |
| :--- | :--- |
| `401` | Unauthorized — missing or invalid JWT |
| `404` | Not Found — report or senior approval record not found |

---

#### `PATCH /api/defect-reports/{id}/senior-approve`
> Records the `SENIOR_APPROVER` decision on a `TYPE_2` report in `PENDING_SENIOR_APPROVAL`. Approval transitions directly to `APPROVED` (no GM step) and triggers Stores/RM notifications and fault events; rejection transitions to `REJECTED`.

**Headers**
| Header | Value | Required |
| :--- | :--- | :--- |
| `Content-Type` | `application/json` | Yes |
| `Authorization` | `Bearer <JWT>` (or HttpOnly `token` cookie; role: `SENIOR_APPROVER`) | Yes |

**Request Body**
```json
{
  "approved": true,              // required — boolean (true → APPROVED, false → REJECTED)
  "loopholeNote": "string",      // required — systemic loophole note (mirrors SM Review)
  "decisionNote": "string",      // required — final decision note (mirrors SM Review)
  "biasedFlag": false,           // optional — boolean, default false
  "remarks": "string | null",    // optional — additional approval/rejection remarks
  "costEstimate": 12500,         // optional — number (>= 0), audited FIELD_EDIT if changed
  "timeEstimateHours": 4,        // optional — number (> 0), audited FIELD_EDIT if changed
  "lossAmount": 3000,            // optional — number (>= 0), audited FIELD_EDIT if changed
  "rejectionStageCosts": {}      // optional — object map, recalculated into costEstimate if changed
}
```

**Success Response** — `200 OK`
```json
{
  "id": "uuid",
  "reportNumber": "AGIPL-2026-ERR-00042",
  "flowType": "TYPE_2",
  "status": "APPROVED",
  "seniorApproval": {
    "id": "uuid",
    "reportId": "uuid",
    "approverId": "uuid",
    "approved": true,
    "loopholeNote": "Inadequate fixture clamp torque check prior to grinding",
    "decisionNote": "Approved for immediate rework and store issue",
    "biasedFlag": false,
    "remarks": "Proceed directly to Stores",
    "approvedAt": "2026-12-26T06:05:00.000Z"
  }
}
```

**Server-Side Transaction & Side Effects (Phase 2)**
1. Acquire `pessimistic_write` lock on `defect_reports` (`relationLoadStrategy: 'query'`).
2. Enforce `report.flowType === 'TYPE_2'` and `report.status === 'PENDING_SENIOR_APPROVAL'`.
3. Upsert `senior_approval` row (`report_id`, `approver_id = actor.id`, `approved`, `loophole_note`, `decision_note`, `biased_flag`, `remarks`).
4. If numeric cost fields or `rejectionStageCosts` changed, update `inspection_details` / `defect_reports` and write `AuditLog` (`FIELD_EDIT`) entries per changed field.
5. Set `report.status = approved ? 'APPROVED' : 'REJECTED'` and write `AuditLog` (`STATUS_CHANGE`).
6. **After commit:** emit `report.status.changed` (notifies `ACCOUNTS`, `STORE_MANAGER`, `ADMIN`, and triggers RM webhook `POST /api/internal/ecr/material-pending` on `APPROVED`), plus `report.approved.operator_fault` / `report.approved.vendor_fault` when `approved === true` (matching `gmApprove` side effects).

**Error Codes**
| Code | Meaning |
| :--- | :--- |
| `400` | Bad Request — report is not `TYPE_2`, not `PENDING_SENIOR_APPROVAL`, or missing required fields (`loopholeNote`, `decisionNote`, `approved`) |
| `401` | Unauthorized — missing or invalid JWT |
| `403` | Forbidden — caller is not `SENIOR_APPROVER` |
| `404` | Not Found — defect report not found |
| `409` | Conflict — concurrent update or duplicate submission |
| `500` | Internal Server Error |

---

### `FULL-FORM FIELD EDIT (SENIOR_APPROVER)`

#### `PATCH /api/defect-reports/{id}/field` & `PATCH /api/defect-reports/{id}/fields`
> Extends existing endpoints so `SENIOR_APPROVER` can edit any form field on a `TYPE_2` report while `status === 'PENDING_SENIOR_APPROVAL'`. Every edit is recorded in `audit_log` with `oldValue` / `newValue`.

**Headers**
| Header | Value | Required |
| :--- | :--- | :--- |
| `Content-Type` | `application/json` | Yes |
| `Authorization` | `Bearer <JWT>` (or HttpOnly `token` cookie; role: `SENIOR_APPROVER` added to existing list) | Yes |

**Request Body (`PATCH /fields`)**
```json
{
  "fields": [
    { "field": "componentName", "value": "Vernier Caliper 150mm" },
    { "field": "defectDescription", "value": "Updated root cause wording" },
    { "field": "materialCost", "value": "2500" }
  ]
}
```

**Editable Fields for `SENIOR_APPROVER` (Entire Form)**
- **Report fields:** `scNo`, `poNo`, `scOrPoNo`, `productId`, `componentName`, `errorTypeName`, `partNumber`, `batchNumber`, `quantity`, `stageOfFailure`, `defectDescription`, `reworkDescription`, `inspectionType`, `rejectionProcessTemplate`, `rejectionFailedStage`, `rejectionStageCosts`, `rejectionDescription`
- **Inspection & Cost fields:** `errorType`, `rootCause`, `responsibleParty`, `responsibleId`, `decision`, `alternativeNote`, `costEstimate`, `materialCost`, `labourCost`, `otherCost`, `costRemarks`, `timeEstimateHours`, `lossAmount`, `dcNumber`
- **Strictly blocked:** `status`, `flowType`, `id`, `reportNumber`, `raisedById`, `raisedByRole`, `componentsIssued`, `componentsIssuedById`, `componentsIssuedAt`, `createdAt`, `updatedAt`

**Success Response** — `200 OK`
```json
{
  "id": "uuid",
  "flowType": "TYPE_2",
  "status": "PENDING_SENIOR_APPROVAL",
  "componentName": "Vernier Caliper 150mm",
  "inspectionDetail": {
    "materialCost": 2500,
    "costEstimate": 2500
  }
}
```

**Error Codes**
| Code | Meaning |
| :--- | :--- |
| `400` | Bad Request — report is not `TYPE_2`, status is not `PENDING_SENIOR_APPROVAL`, or field is protected/invalid |
| `401` | Unauthorized — missing or invalid JWT |
| `403` | Forbidden — insufficient role |
| `404` | Not Found — defect report not found |
| `500` | Internal Server Error |

---

## Pagination & List Queries (Unchanged)

Existing list endpoints (`GET /api/defect-reports`, `GET /api/audit-logs`, `GET /api/users`) retain their current query parameters and response shapes in Phase 2 to avoid breaking the frontend.

---

## Phase 2 Design Confirmations Needed Before Implementation

1. On `TYPE_2` reports, does **Accounts** still run *before* `SENIOR_APPROVER`, or does `SENIOR_APPROVER` replace SM **and** GM right after Accounts? (Currently assumed: `Inspector → Accounts → SENIOR_APPROVER → APPROVED → Stores → Closed`.)
2. Should `SENIOR_APPROVER` be blocked from approving reports if `raisedById === actor.id` (even though `SENIOR_APPROVER` cannot create reports, useful as defense-in-depth)?
3. When `SENIOR_APPROVER` approves a `TYPE_2` report directly to `APPROVED`, should `GENERAL_MANAGER` and `SENIOR_MANAGER` receive a read-only FYI notification/email, or only `ACCOUNTS`, `STORE_MANAGER`, and `ADMIN` (plus RM webhook)?
4. Should `PATCH /api/app-settings` be `ADMIN`-only or also allow `GENERAL_MANAGER`?
