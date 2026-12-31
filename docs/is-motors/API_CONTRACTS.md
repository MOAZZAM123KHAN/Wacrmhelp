# API Contracts: Phase 1B CRM Backend & Existing Routes

Updated: 2026-12-18 (Phase 1C: Added `/api/crm/assignees` + Hydrated Lead Fields).

Phase 1B/1C implements authenticated, validated, branch-authorized Next.js App Router API routes under `/api/crm/**` backed by migrations `060`–`068` and server-side services in [src/lib/crm/](../../src/lib/crm/) and [src/lib/auth/branch-access.ts](../../src/lib/auth/branch-access.ts).

Phase 1C lead-management frontend pages consume these routes (see [FRONTEND_ARCHITECTURE.md](./FRONTEND_ARCHITECTURE.md)). Standalone Customer/Vehicle (`Phase 1D`), Appointment/Follow-up (`Phase 1E`), external ad/GBP/telephony adapters (`Phase 2+`), and `/api/v1` public lead scopes remain **not implemented**.

## 1. Security & Request Conventions (`/api/crm/**`)

All `/api/crm/**` routes enforce:

1. **Authentication & Role Gate**: Resolved strictly server-side from Supabase session cookies via `requireBranchRole(minRole)` in [branch-access.ts](../../src/lib/auth/branch-access.ts). Client-supplied `account_id`, `user_id`, `role`, or unauthorized `branch_id` values are never trusted as authority.
2. **Same-Origin CSRF Guard**: Mutations (`POST`, `PATCH`, `DELETE`) call `assertSameOrigin(request)` in [origin.ts](../../src/lib/crm/origin.ts), rejecting mismatched `Origin` headers with `403 forbidden`.
3. **Bounded JSON Bodies**: `readBoundedJson(request, 65536)` rejects payloads exceeding 64 KB with `413 bad_request`, empty bodies with `400`, and malformed/non-object JSON with `400`.
4. **In-Memory Rate Limiting**: Fixed-window per-(route, account, user) rate limits via [rate-limit.ts](../../src/lib/rate-limit.ts): `crmRead` (120 req/min) and `crmWrite` (60 req/min).
   - **Limitation**: `rate-limit.ts` uses an in-memory per-process `Map`; distributed / serverless horizontal instances require a shared Redis/Upstash limiter or gateway throttling.
5. **Standard Error Envelope**: All errors are mapped via `crmErrorResponse(err)` / `mapPostgresError()` in [errors.ts](../../src/lib/crm/errors.ts) to `{ error: string, code: CrmErrorCode }` without leaking SQL, table names, or stack traces.
   - Error codes: `bad_request` (400 / 413), `unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `unprocessable` (422), `rate_limited` (429), `internal` (500).
6. **Pagination Contract**: List endpoints accept `?page=1&page_size=25` (`1 <= page <= 10000`, `1 <= page_size <= 100`) and return `{ items: T[], pagination: { page, page_size, total, total_pages } }`.
7. **Idempotency**: Accepted via `Idempotency-Key` header (preferred) or `idempotency_key` body field (max 160 chars) on lead creation, activities, follow-ups, appointments, conversions, and conversion adjustments.

## 2. Implemented Endpoints (`/api/crm/**`)

### Lead Management

| Method & Path | Min Role | Purpose | Implemented File |
|---|---|---|---|
| `GET /api/crm/leads` | `viewer` | Paginated search & filtering (`q`/`search`, `branch_id`, `assigned_user_id`, `status`, `source`, `channel`, `service_category_id`, `service_category`, `priority`, `date_from`, `date_to`, `follow_up_status=pending\|overdue\|none`, `sort_by=created_at\|last_activity_at\|priority`, `sort_order=asc\|desc`). Returns `HydratedLead` items including batched `assigned_user_name` and `next_follow_up_at`. | [leads/route.ts](../../src/app/api/crm/leads/route.ts) |
| `POST /api/crm/leads` | `agent` | Atomic lead bundle creation via `create_lead_bundle` RPC (dedupes/creates `contacts`, optionally resolves/creates `vehicles`, creates `leads` + initial `lead_attributions` + `lead_conversations` + optional internal note). Returns `201` (`created: true`) or `200` on idempotent replay (`created: false`). | [leads/route.ts](../../src/app/api/crm/leads/route.ts) |
| `GET /api/crm/leads/[id]` | `viewer` | Hydrated lead detail with contact, vehicle, branch, category, `assigned_user_name`, `next_follow_up_at`, first/last attribution, conversations, conversions, and pending/overdue follow-up summary. | [leads/[id]/route.ts](../../src/app/api/crm/leads/[id]/route.ts) |
| `PATCH /api/crm/leads/[id]` | `agent` | Update lead details (`title`, `description`, `customer_complaint`, `requested_service`, `priority`, `lead_score`, `estimated_value`, `estimated_currency`, `preferred_appointment_at`, `pickup_drop_requested`, `service_category_id`, `service_category`, `vehicle_id`). Rejects `contact_id` (immutable), `status` (use `/status` or `/convert`), and `branch_id` (use `/transfer`). | [leads/[id]/route.ts](../../src/app/api/crm/leads/[id]/route.ts) |
| `GET /api/crm/assignees` | `viewer` | List assignable non-viewer account members scoped by branch access (`?branch_id=<uuid>` optional). Returns `{ items: EligibleAssignee[] }` (`user_id`, `name`, `role`, `branch_scope_restricted`, `branch_ids`) without exposing email addresses or triggering `profile_branch_access` RLS recursion for agents. | [assignees/route.ts](../../src/app/api/crm/assignees/route.ts) |
| `POST /api/crm/leads/[id]/assign` | `agent` | Assign or unassign (`assigned_user_id: uuid \| null`). Validates target user is an account member, not a `viewer`, and holds access to the lead's branch. Logs system activity. | [leads/[id]/assign/route.ts](../../src/app/api/crm/leads/[id]/assign/route.ts) |
| `POST /api/crm/leads/[id]/status` | `agent` | 11-stage transition via DB state machine (`status`, `reason`, `lost_reason`). Enforces `lost_reason` on `lost` and `reason` on reopening from `lost`. Rejects direct `converted` (must use `/convert`). | [leads/[id]/status/route.ts](../../src/app/api/crm/leads/[id]/status/route.ts) |
| `POST /api/crm/leads/[id]/transfer` | `agent` | Atomic cross-branch move via `transfer_lead_branch` RPC (`target_branch_id`, `reason`, optional `new_assignee_user_id`). Synchronizes pending follow-ups and open appointments. | [leads/[id]/transfer/route.ts](../../src/app/api/crm/leads/[id]/transfer/route.ts) |
| `GET /api/crm/leads/[id]/activities` | `viewer` | Paginated lead activity timeline ordered by `occurred_at DESC`. | [leads/[id]/activities/route.ts](../../src/app/api/crm/leads/[id]/activities/route.ts) |
| `POST /api/crm/leads/[id]/activities` | `agent` | Append typed activity (`activity_type`, `summary`, optional `occurred_at`, `idempotency_key`), returns `201`. | [leads/[id]/activities/route.ts](../../src/app/api/crm/leads/[id]/activities/route.ts) |
| `GET /api/crm/leads/[id]/attributions` | `viewer` | Append-only first/multi/last-touch attribution evidence for lead (`items`). | [leads/[id]/attributions/route.ts](../../src/app/api/crm/leads/[id]/attributions/route.ts) |
| `GET /api/crm/leads/[id]/history` | `viewer` | Immutable status history entries (`items`) ordered chronologically. | [leads/[id]/history/route.ts](../../src/app/api/crm/leads/[id]/history/route.ts) |
| `GET /api/crm/leads/[id]/conversations` | `viewer` | Linked WhatsApp conversations for the lead (`items`). | [leads/[id]/conversations/route.ts](../../src/app/api/crm/leads/[id]/conversations/route.ts) |
| `POST /api/crm/leads/[id]/conversations` | `agent` | Link same-account/same-contact WhatsApp conversation (`conversation_id`, optional `is_primary`), returns `201`. | [leads/[id]/conversations/route.ts](../../src/app/api/crm/leads/[id]/conversations/route.ts) |
| `POST /api/crm/leads/[id]/convert` | `agent` | Transactional conversion & verified revenue recording via `record_lead_conversion` RPC (`conversion_type`, `actual_revenue`, `currency`, `invoice_reference`, `notes`, `external_conversion_id`, `converted_at`), returns `201`. | [leads/[id]/convert/route.ts](../../src/app/api/crm/leads/[id]/convert/route.ts) |
| `POST /api/crm/leads/[id]/conversion-adjustments` | `admin` | Audited conversion adjustment via `record_lead_conversion_adjustment` RPC (`parent_conversion_id`, non-zero `adjustment_amount`, `notes`), returns `201`. | [leads/[id]/conversion-adjustments/route.ts](../../src/app/api/crm/leads/[id]/conversion-adjustments/route.ts) |

### Branch & Service Category Administration

| Method & Path | Min Role | Purpose | Implemented File |
|---|---|---|---|
| `GET /api/crm/branches` | `viewer` | List authorized branches (`?include_inactive=true` optional). | [branches/route.ts](../../src/app/api/crm/branches/route.ts) |
| `POST /api/crm/branches` | unrestricted `admin` | Create branch (`code`, `name`, `city`, `address`, `phone`, `email`, `operating_hours`, `timezone`, `is_active`, `is_default`), returns `201`. | [branches/route.ts](../../src/app/api/crm/branches/route.ts) |
| `GET /api/crm/branches/[id]` | `viewer` | Get authorized branch detail. | [branches/[id]/route.ts](../../src/app/api/crm/branches/[id]/route.ts) |
| `PATCH /api/crm/branches/[id]` | unrestricted `admin` | Update branch metadata, default flag, or activate/deactivate (refuses deactivating default branch without a replacement default). | [branches/[id]/route.ts](../../src/app/api/crm/branches/[id]/route.ts) |
| `GET /api/crm/branches/[id]/members` | unrestricted `admin` | List users with explicit access to branch (`items`). | [branches/[id]/members/route.ts](../../src/app/api/crm/branches/[id]/members/route.ts) |
| `POST /api/crm/branches/[id]/members` | unrestricted `admin` | Grant account member access to branch (`user_id`), returns `201`. | [branches/[id]/members/route.ts](../../src/app/api/crm/branches/[id]/members/route.ts) |
| `DELETE /api/crm/branches/[id]/members` | unrestricted `admin` | Revoke branch access (`?user_id=` or JSON `{ user_id }`). | [branches/[id]/members/route.ts](../../src/app/api/crm/branches/[id]/members/route.ts) |
| `GET /api/crm/service-categories` | `viewer` | List account service categories (`?include_inactive=true` optional). | [service-categories/route.ts](../../src/app/api/crm/service-categories/route.ts) |
| `POST /api/crm/service-categories` | unrestricted `admin` | Create service category (`slug`, `name`, `description`, `is_active`, `sort_order`), returns `201`. | [service-categories/route.ts](../../src/app/api/crm/service-categories/route.ts) |
| `PATCH /api/crm/service-categories/[id]` | unrestricted `admin` | Update category name, description, `is_active`, or `sort_order`. | [service-categories/[id]/route.ts](../../src/app/api/crm/service-categories/[id]/route.ts) |
| `POST /api/crm/service-categories/reorder` | unrestricted `admin` | Reorder categories (`ordered_ids: uuid[]`). | [service-categories/reorder/route.ts](../../src/app/api/crm/service-categories/reorder/route.ts) |
| `POST /api/crm/service-categories/provision` | unrestricted `admin` | Idempotently provision the 20 canonical IS MOTORS categories into ONLY the caller's account. | [service-categories/provision/route.ts](../../src/app/api/crm/service-categories/provision/route.ts) |

### Supporting CRM Entities (Phase 1B Lead Workflows)

| Method & Path | Min Role | Purpose | Implemented File |
|---|---|---|---|
| `GET /api/crm/customers` | `viewer` | Paginated branch-aware `contacts` lookup (`q` searches name, email, normalized phone). | [customers/route.ts](../../src/app/api/crm/customers/route.ts) |
| `GET /api/crm/vehicles` | `viewer` | Paginated vehicles filtered by `contact_id`, `branch_id`, or `q` (registration/VIN/make/model). | [vehicles/route.ts](../../src/app/api/crm/vehicles/route.ts) |
| `POST /api/crm/vehicles` | `agent` | Register customer vehicle (`contact_id`, `branch_id`, `registration_number`, `vin`, `make`, `model`, `variant`, `model_year`, `fuel_type`, `odometer_km`, `last_service_date`, `next_service_due_date`, `service_history_summary`, `notes`), returns `201`. | [vehicles/route.ts](../../src/app/api/crm/vehicles/route.ts) |
| `PATCH /api/crm/vehicles/[id]` | `agent` | Update vehicle specifications or service dates. | [vehicles/[id]/route.ts](../../src/app/api/crm/vehicles/[id]/route.ts) |
| `GET /api/crm/follow-ups` | `viewer` | List follow-up tasks filtered by `lead_id`, `branch_id`, `assigned_user_id`, `status`, `overdue=true`. | [follow-ups/route.ts](../../src/app/api/crm/follow-ups/route.ts) |
| `POST /api/crm/follow-ups` | `agent` | Create branch-consistent follow-up task (`lead_id`, `title`, `due_at`, `assigned_user_id`, `notes`, `idempotency_key`), returns `201`. | [follow-ups/route.ts](../../src/app/api/crm/follow-ups/route.ts) |
| `PATCH /api/crm/follow-ups/[id]` | `agent` | Update or complete/cancel follow-up task (`completed_at` stamped automatically). | [follow-ups/[id]/route.ts](../../src/app/api/crm/follow-ups/[id]/route.ts) |
| `GET /api/crm/appointments` | `viewer` | List appointments filtered by `lead_id`, `branch_id`, `status`. | [appointments/route.ts](../../src/app/api/crm/appointments/route.ts) |
| `POST /api/crm/appointments` | `agent` | Create appointment (`lead_id`, `requested_at`, optional `scheduled_start_at`/`scheduled_end_at` pair with `end > start`, `status`, `pickup_drop_requested`, `assigned_user_id`, `notes`), returns `201`. | [appointments/route.ts](../../src/app/api/crm/appointments/route.ts) |
| `PATCH /api/crm/appointments/[id]` | `agent` | Reschedule, confirm, complete, or cancel appointment. | [appointments/[id]/route.ts](../../src/app/api/crm/appointments/[id]/route.ts) |

## 3. Example Payloads

### `POST /api/crm/leads`

Request (`Idempotency-Key: web-req-2026-001`):

```json
{
  "title": "BMW X3 Periodic Service",
  "phone": "9822001122",
  "contact_name": "Aarav Kulkarni",
  "branch_id": "40000000-0000-0000-0000-000000000401",
  "service_category_id": "45000000-0000-0000-0000-000000000451",
  "vehicle_registration": "MH 12 XX 0001",
  "vehicle_make": "BMW",
  "vehicle_model": "X3",
  "priority": "hot",
  "lead_score": 85,
  "estimated_value": 18500,
  "source": "google_ads",
  "channel": "whatsapp",
  "attribution": {
    "source": "google_ads",
    "channel": "whatsapp",
    "utm_campaign": "pune-bmw",
    "gclid": "Cj0KCQtest"
  }
}
```

Response (`201 Created`):

```json
{
  "lead": {
    "id": "70000000-0000-0000-0000-000000000701",
    "status": "new",
    "priority": "hot",
    "contact": { "id": "50000000-0000-0000-0000-000000000501", "phone": "+919822001122" }
  },
  "lead_id": "70000000-0000-0000-0000-000000000701",
  "contact_id": "50000000-0000-0000-0000-000000000501",
  "vehicle_id": "60000000-0000-0000-0000-000000000601",
  "attribution_id": "80000000-0000-0000-0000-000000000801",
  "conversation_id": null,
  "created": true
}
```

### `POST /api/crm/leads/[id]/convert`

Request (`Idempotency-Key: inv-2026-1001`):

```json
{
  "conversion_type": "invoice_paid",
  "actual_revenue": 24500,
  "currency": "INR",
  "invoice_reference": "INV-2026-1001",
  "notes": "Paid by UPI"
}
```

Response (`201 Created`): returns the persisted `lead_conversions` row while atomically transitioning the lead to `converted`.

## 4. Existing & Deferred APIs

- Existing `/api/whatsapp/**`, `/api/ai/**`, `/api/automations/**`, `/api/flows/**`, `/api/account/**`, and `/api/v1/**` remain preserved.
- Secret-reading WhatsApp/AI routes and services now read ciphertext credentials via `getSecretsAdminClient` ([secrets-client.ts](../../src/lib/supabase/secrets-client.ts)) after user authorization, because direct `authenticated` client `SELECT` on credential/secret columns was revoked in migration `067`.
- Website intake, Meta Leadgen, Google Ads, GBP, and cloud telephony webhook adapters remain scheduled for Phase 2–6.
