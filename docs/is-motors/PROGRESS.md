# IS MOTORS CRM — Project Progress

Last verified: 2026-12-18 (Phase 1C: IS MOTORS CRM Frontend & Lead Management Interface).

## Current Status

**Phase 1C frontend shell, navigation, All Leads, Create Lead, 11-stage Kanban Pipeline, Lead Details, and Branch/Service Category Setup are completed and verified locally.** Standalone Customers & Vehicles (`Phase 1D`), Appointments & Follow-ups (`Phase 1E`), WhatsApp Inbox CRM Side-Panel (`Phase 1F`), and live external marketing/telephony integrations (`Phase 2+`) have not been started. No remote database (`wccrm-test`), production credentials, or live customer sends were touched.

## Phase Summary

### Phase 0 & 0.1 — Audit & Stabilization (Completed Historically)
- Audited full `wacrm` repository; aligned root/MCP `tsconfig.json`, `eslint-config-next`, and timezone formatting (`usage-days.ts`).

### Phase 1A — Database & Security Foundation (Completed Locally)
- Preserved `060`–`063`; implemented `064`–`066` covering branches, `service_categories`, `vehicles`, 11-stage `leads`, attribution, status history, activities, `lead_conversations`, `follow_up_tasks`, `appointments`, `lead_conversions`, `customer_consents`, `webhook_events`, `transfer_lead_branch()`, conversion RPCs, and `redeem_invitation()` protection.
- Restored `AGENTS.md` and placeholder-only `.env.local.example` (`D-21`).

### Phase 1B — Security Hardening & CRM Backend APIs (Completed Locally)
- **Database & RLS Hardening (`067`–`068`)**:
  - [067_is_motors_security_visibility.sql](../../supabase/migrations/067_is_motors_security_visibility.sql): Implemented branch-aware RLS for `contacts`, `contact_notes`, `contact_tags`, `contact_custom_values`, `conversations`, `messages`, and `message_reactions` (`can_access_contact`, `can_access_conversation`), restricted `dashboard_overview()` for branch-restricted staff, revoked table-level `SELECT` on credential/secret columns in `whatsapp_config`, `ai_configs`, `webhook_endpoints`, and `api_keys`, added generated `has_*` indicators, and restricted write policies on admin configuration tables to unrestricted admins.
  - [068_is_motors_rpc_and_lead_bundle.sql](../../supabase/migrations/068_is_motors_rpc_and_lead_bundle.sql): Replaced spoofable session `app.*` GUCs with private `crm_internal.tx_guards` (zero client privileges), tightened `service_categories` write RLS to unrestricted admins, and implemented atomic `create_lead_bundle(p_payload JSONB)` RPC.
  - Created [secrets-client.ts](../../src/lib/supabase/secrets-client.ts) (`getSecretsAdminClient`) and updated WhatsApp/AI server routes (`src/app/api/whatsapp/**`, `src/app/api/ai/**`, `src/lib/whatsapp/**`, `src/lib/ai/config.ts`, `src/components/settings/whatsapp-config.tsx`) so existing WhatsApp/AI workflows work cleanly after credential column lockdown.
- **Core Backend Services & API Routes (`/api/crm/**`)**:
  - Added `src/lib/auth/branch-access.ts` and `src/lib/crm/{types,validation,errors,origin,audit,route-helper,service-catalog,branches-service,service-categories-service,leads-service,supporting-service}.ts`.
  - Added `crmRead` / `crmWrite` rate-limit presets in [rate-limit.ts](../../src/lib/rate-limit.ts).
  - Implemented 25 route files (43 HTTP handlers) under `src/app/api/crm/` covering leads (list/search/filter/paginate/create/detail/update/assign/status/transfer/activities/attributions/convert/conversion-adjustments/history/conversations), branches & member access, service categories & idempotent 20-category provisioning, customers, vehicles, follow-up tasks, and appointments.
  - **No real branch records (`ISM-MW`, `ISM-HW`, `ISM-WW`) or categories were seeded into live accounts**, preserving `D-04` and multi-account safety.
- **Verification**:
  - `npm run typecheck`: `0` errors.
  - `npm --prefix mcp-server run typecheck`: `0` errors.
  - `npm run lint`: `0` errors, `63` pre-existing warnings.
  - `npx vitest run --maxWorkers=4`: `160/160` files, `1713/1713` unit/route tests passed.
  - `npx vitest run --config vitest.integration.config.ts`: `5/5` live local Supabase + PostgREST + route + concurrent conversion integration tests passed.
  - `npx supabase test db supabase/tests/is_motors_rls.test.sql`: `77/77` pgTAP assertions passed.
  - Isolated replay (`001`–`068` in ephemeral Postgres `17.11.0.018` + `verify-schema.sql`): `66/66` migration files replayed, `VERIFY_EXIT:0`.
  - Isolated `next build` (temp copy without `.env.local` or touching `.next`): `BUILD_EXIT:0`, `62/62` static pages generated.
  - Local database confirmed clean (`0` leftover rows across all tables).

## Next Gate: Phase 1D Readiness

Phase 1C frontend lead management workflows are complete locally. Next step (pending approval) is **Phase 1D: Customer & Vehicle Management UI** (`D-18`). Outstanding non-blocking release gates remain: confirm canonical Mohammedwadi/Handewadi/Wanwadi workshop details before seeding (`D-04`), complete D-08 legal consent review before enabling marketing/recording/ad upload flows, replace in-memory rate limiting before horizontal scale (`D-17`), and resolve `mcp-server` dependency advisories before considering MCP deployment (`D-20`).

### Phase 1C — Lead Management Frontend & Pipeline (Completed Locally)
- **Backend & Security Helpers**:
  - Added `GET /api/crm/assignees` ([assignees/route.ts](../../src/app/api/crm/assignees/route.ts)) + `listBranchAssignees()` & batched `assigned_user_name`/`next_follow_up_at` lead hydration in [leads-service.ts](../../src/lib/crm/leads-service.ts) without exposing emails or weakening `profile_branch_access` RLS.
  - Updated [src/middleware.ts](../../src/middleware.ts) (`protectedPaths` for `/leads` & `/branches`, plus `/api/crm/` `401` JSON guard), [use-auth.tsx](../../src/hooks/use-auth.tsx) (`branchScopeRestricted` / `isUnrestrictedAdmin`), and [use-unread-notifications.ts](../../src/hooks/use-unread-notifications.ts) + [dashboard-shell.tsx](../../src/app/(dashboard)/dashboard-shell.tsx) (fixed duplicate Supabase Realtime channel collision).
- **UI Architecture, Routes & Components** (see [FRONTEND_ARCHITECTURE.md](./FRONTEND_ARCHITECTURE.md)):
  - Built executive IS MOTORS CRM shell ([sidebar.tsx](../../src/components/layout/sidebar.tsx), [header.tsx](../../src/components/layout/header.tsx)), [CrmWorkspaceProvider](../../src/components/crm/crm-workspace-provider.tsx), and client helper module ([src/lib/crm/client.ts](../../src/lib/crm/client.ts)).
  - Updated `/dashboard` ([dashboard/page.tsx](../../src/app/(dashboard)/dashboard/page.tsx)) to gate `dashboard_overview()` RPC strictly for unrestricted admins once workspace branches load.
  - Built `/leads` ([leads/page.tsx](../../src/app/(dashboard)/leads/page.tsx)), `CreateLeadDrawer` ([create-lead-drawer.tsx](../../src/components/crm/create-lead-drawer.tsx)), `/leads/pipeline` ([leads/pipeline/page.tsx](../../src/app/(dashboard)/leads/pipeline/page.tsx)), `/leads/[id]` ([leads/[id]/page.tsx](../../src/app/(dashboard)/leads/[id]/page.tsx)), reusable dialogs ([lead-action-dialogs.tsx](../../src/components/crm/lead-action-dialogs.tsx), [status-badges.tsx](../../src/components/crm/status-badges.tsx)), and `/branches` ([branches/page.tsx](../../src/app/(dashboard)/branches/page.tsx)).
- **Verification**:
  - `npm run typecheck`: `0` errors; `npm --prefix mcp-server run typecheck`: `0` errors.
  - `npm run lint`: `0` errors, `81` warnings (`63` pre-existing + `18` `react-hooks/set-state-in-effect` warnings in new Phase 1C client components).
  - `npx vitest run --maxWorkers=4`: `161/161` files, `1719/1719` tests passed.
  - `npx vitest run --config vitest.integration.config.ts`: `5/5` live local integration tests passed.
  - `npx supabase test db supabase/tests/is_motors_rls.test.sql`: `77/77` pgTAP assertions passed; `verify-schema.sql` exit `0`.
  - Isolated `next build` (temp copy without `.env.local` or touching `.next`): `BUILD_EXIT:0`, `66/66` static pages generated.
  - Headless Chrome CDP browser E2E (`127.0.0.1:3099` backed by local Supabase): `13/13` checks passed (`0` console errors, `0` HTTP failures) across desktop (`1440px`), laptop (`1024px`), tablet (`768px`), mobile (`375px`), dark/light mode, and Owner/Restricted Agent/Restricted Viewer roles, with `10` visually verified screenshots and `0` leftover DB rows.
