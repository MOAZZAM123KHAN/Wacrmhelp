# IS MOTORS Master Architecture

Updated: 2026-12-17 (Phase 1B Backend Services & Security Visibility Implemented Locally).

Status: Phase 1A (`060`–`066`) and Phase 1B (`067`–`068` + `/api/crm/**` backend APIs) are implemented and verified locally. Phase 1C frontend pages, navigation updates, and external marketing/telephony integrations (`Phase 2+`) are **not implemented**.

## 1. Runtime & Backend Architecture

```mermaid
flowchart LR
  Caller[Session Client / Next Server] --> Route[Next.js /api/crm/** Route Handlers]
  Route --> Origin[assertSameOrigin + readBoundedJson + RateLimit]
  Origin --> Auth[requireBranchRole - Server Session + profile_branch_access]
  Auth --> Services[src/lib/crm/* Services]
  Services --> UserDB[(Supabase Postgres + Branch-Aware RLS)]
  AdminRoutes[WhatsApp / AI Server Routes] --> Secrets[getSecretsAdminClient - service_role]
  Secrets --> UserDB
```

### Phase 1B Backend Layers

- **Domain & Validation Layer**:
  - [src/lib/crm/types.ts](../../src/lib/crm/types.ts): Strict domain types matching migrations `060`–`068`.
  - [src/lib/crm/validation.ts](../../src/lib/crm/validation.ts): UUID, Indian/E.164 phone normalization (`normalizeCrmPhone`), 11-stage/source/channel/fuel/conversion enums, bounded pagination (`1..100`), `Idempotency-Key` extraction, and attribution input validation.
  - [src/lib/crm/service-catalog.ts](../../src/lib/crm/service-catalog.ts): Canonical 20 IS MOTORS service categories (`IS_MOTORS_SERVICE_CATEGORIES`).
- **Security & Request Guards**:
  - [src/lib/auth/branch-access.ts](../../src/lib/auth/branch-access.ts): `getBranchAccountContext`, `requireBranchRole`, `assertUnrestrictedAdmin`, `assertCanAccessBranch`, `verifyBranchInAccount`.
  - [src/lib/crm/origin.ts](../../src/lib/crm/origin.ts): `assertSameOrigin` CSRF protection and `readBoundedJson` 64 KB cap.
  - [src/lib/crm/errors.ts](../../src/lib/crm/errors.ts): `CrmApiError`, `mapPostgresError`, `crmErrorResponse` (redacts SQL/stack details).
  - [src/lib/crm/audit.ts](../../src/lib/crm/audit.ts): Structured non-PII `logCrmAudit` logging.
  - [src/lib/crm/route-helper.ts](../../src/lib/crm/route-helper.ts): Shared `withCrmRead` and `withCrmMutation` wrappers (`crmRead` 120/min, `crmWrite` 60/min).
  - [src/lib/supabase/secrets-client.ts](../../src/lib/supabase/secrets-client.ts): `getSecretsAdminClient` for authorized server-side reads of encrypted WhatsApp/AI secrets after migration `067` column privilege revocation.
- **Application Services**:
  - [src/lib/crm/leads-service.ts](../../src/lib/crm/leads-service.ts): Paginated search/filtering (zero N+1 queries via batch `.in()` hydration avoiding PostgREST `PGRST201`), atomic `create_lead_bundle` RPC orchestration, immutable `contact_id` enforcement, assignee branch verification, 11-stage transitions, cross-branch transfers, activity/history/attribution/conversation endpoints, and transactional conversions/adjustments.
  - [src/lib/crm/branches-service.ts](../../src/lib/crm/branches-service.ts): Branch CRUD, default-branch safety, and member branch access grants/revocations.
  - [src/lib/crm/service-categories-service.ts](../../src/lib/crm/service-categories-service.ts): Category CRUD, reordering, and idempotent per-account provisioning.
  - [src/lib/crm/supporting-service.ts](../../src/lib/crm/supporting-service.ts): Branch-aware customer lookup, vehicle management, follow-up task workflows, and appointment scheduling validation.

## 2. Branch-Aware Customer & WhatsApp Visibility Model (`067`)

Preserves migration `036` (one WhatsApp conversation per `(account_id, contact_id)`) and zero-downtime behavior for branchless accounts while protecting branch-restricted employees against cross-branch leaks via both API routes and direct PostgREST queries:

1. **Unrestricted Roles (`owner`, `admin` with `branch_scope_restricted = FALSE`)**: Full account-wide access to `contacts`, `contact_*`, `conversations`, `messages`, `message_reactions`, and `dashboard_overview()`.
2. **Branchless Legacy Compatibility**: When `account_has_branches(account_id)` is `FALSE`, existing account-level access remains active.
3. **Branch-Restricted Employees in Branch-Enabled Accounts**:
   - **Contacts (`can_access_contact`)**: Visible only if the customer has at least one `lead`, `vehicle`, or `appointment` in a branch granted to the employee (`profile_branch_access`). Orphan/unassigned contacts are hidden.
   - **WhatsApp Threads & Messages (`can_access_conversation`)**: Visible only if the contact has at least one linked branch record (`lead`/`vehicle`/`appointment`) AND **zero** linked records in unassigned (`branch_id IS NULL`) or unauthorized branches. If a single customer has enquiries across multiple branches sharing one WhatsApp thread (`036`), restricted employees are denied access to that shared thread/messages/notes/reactions to guarantee zero cross-branch message leakage.
   - **Account-Wide Aggregates**: `dashboard_overview()` raises `42501` for branch-restricted callers once branches exist.
   - **Transfers & Removals**: Moving a lead to another branch via `transfer_lead_branch()` or revoking branch membership immediately revokes restricted access on the next RLS evaluation.

## 3. Sensitive Configuration Access & Trigger Hardening (`067`, `068`)

- **Column-Level Secret Lockdown (`067`)**: Table-level `SELECT` revoked from `PUBLIC, anon, authenticated` on `whatsapp_config`, `ai_configs`, `webhook_endpoints`, and `api_keys`. Explicit column-level `SELECT` grants expose only non-secret configuration fields plus generated booleans (`has_access_token`, `has_verify_token`, `has_api_key`, `has_embeddings_api_key`, `has_secret`). Writes on `webhook_endpoints`, `api_keys`, `service_categories` (`068`) require `is_unrestricted_account_admin(account_id)`.
- **Unforgeable Transaction Guards (`068`)**: Replaced spoofable `set_config('app.*', ...)` GUCs with private `crm_internal.tx_guards` (keyed by `txid_current()`, zero grants to `PUBLIC, anon, authenticated`) inside `SECURITY DEFINER` (`SET search_path = ''`) RPCs and trigger guards (`prevent_lead_contact_mutation`, `validate_and_prepare_lead_status`, `record_lead_status_history`, `enforce_operation_lead_branch_match`, `enforce_lead_branch_transfer_via_rpc`, `transfer_lead_branch`, `record_lead_conversion`).

## 4. Remaining Proposed Modules (Phase 1C+)

- **Phase 1C–1G**: Dashboard UI, Lead Inbox/Kanban/Detail UI, Customer/Vehicle/Follow-up/Appointment UI, WhatsApp CRM side-panel, Management Analytics UI.
- **Phase 2–8**: Website intake adapter, Exotel/MyOperator telephony integration, Google Ads, Meta Ads/Leadgen/CAPI, Google Business Profile, AI advisor/automation workflows.
