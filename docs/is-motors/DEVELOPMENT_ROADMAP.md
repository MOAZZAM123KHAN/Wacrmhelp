# Development Roadmap

Updated: 2026-12-18 (Phase 1C Frontend Complete Locally).

## Completed Phases

- **Phase 0 & 0.1 — Repository Audit & Stabilization**: Verified TypeScript/ESLint/Vitest baselines and architectural boundaries.
- **Phase 1A — Database & Security Foundation (`060`–`066`)**: Applied core IS MOTORS schema, 11-stage lead lifecycle, attribution, conversion accounting RPCs, consent ledger, webhook inbox, and pgTAP RLS tests.
- **Phase 1B — Security Hardening & CRM Backend APIs (`067`–`068` + `/api/crm/**`)**:
  - Added branch-aware RLS (`067`) for `contacts`, `contact_*`, `conversations`, `messages`, `message_reactions`, and `dashboard_overview()`.
  - Revoked authenticated `SELECT` access to secret columns in `whatsapp_config`, `ai_configs`, `webhook_endpoints`, `api_keys`, adding safe `has_*` flags and server-side `getSecretsAdminClient`.
  - Replaced spoofable `app.*` session GUCs with private `crm_internal.tx_guards` and added atomic `create_lead_bundle(JSONB)` RPC (`068`).
  - Implemented authenticated `/api/crm/**` services & 25 route files (leads lifecycle/search/assign/transfer/activities/attributions/convert/adjustments/history/conversations, branches/members, service categories + 20-category provisioning, customers, vehicles, follow-ups, appointments).
  - Verified with `tsc`, `mcp-server` `tsc`, ESLint, `1713` Vitest unit/route tests, `5` live local Supabase + concurrent conversion integration tests, `77` pgTAP assertions, `66/66` isolated migration replay, and isolated `next build`.

- **Phase 1C — Lead Management Frontend & Kanban Pipeline (Completed Locally)**:
  - Built executive IS MOTORS CRM shell ([sidebar.tsx](../../src/components/layout/sidebar.tsx), [header.tsx](../../src/components/layout/header.tsx)), [CrmWorkspaceProvider](../../src/components/crm/crm-workspace-provider.tsx), and updated `/dashboard` (`Branch-Scoped Workspace Active` card for restricted staff).
  - Implemented `/leads` server-backed Lead Inbox & Filters, `CreateLeadDrawer` (5-section atomic creation with preserved `Idempotency-Key`), `/leads/pipeline` 11-stage Kanban (`@dnd-kit/core` + accessible `Move` menu + Lost/Reopen & Conversion dialogs), `/leads/[id]` Lead Details workspace (`tel:`, `067`-gated WhatsApp action, activity timeline in `Asia/Kolkata`, branch transfer & conversion adjustments), and `/branches` minimal setup UI (`D-04`).
  - Added `GET /api/crm/assignees`, middleware protection for `/leads` & `/branches`, and fixed duplicate Realtime channel subscription in `useUnreadNotifications()`.
  - Verified with `tsc`, `mcp-server` `tsc`, ESLint (`0` errors), `1719` Vitest unit/route tests, `5` live local integration tests, `77` pgTAP assertions, `verify-schema.sql`, headless Chrome CDP E2E across `1440px`/`1024px`/`768px`/`375px` + dark/light mode, and isolated `next build`.

## Upcoming Phases (Pending Approval — Do Not Start Unprompted)

1. **Phase 1D — Customer & Vehicle Management UI**: Unified customer view showing vehicles + service enquiries.
3. **Phase 1E — Appointments & Follow-up Management UI**: Calendar view, today/upcoming/overdue follow-up queues.
4. **Phase 1F — WhatsApp Inbox CRM Side-Panel Integration**: Link conversations to leads, create enquiries directly from chat, display vehicle & enquiry summaries inline.
5. **Phase 1G — Management Analytics UI**: Branch, employee, source, channel, and service-category KPIs backed by verified database views/queries (no fabricated metrics).
6. **Phase 2 — Website Integration (`https://www.ismotors.in/`)**: Signed intake endpoint, UTM/GCLID/FBCLID capture, spam protection.
7. **Phase 3 — Cloud Telephony Integration**: Provider adapter (Exotel/MyOperator evaluation), incoming/missed calls, recordings (post-D-08 consent), AI call summaries.
8. **Phase 4 — Google Ads Integration**: OAuth, campaign/keyword spend sync, Lead Form webhook, consent-gated offline conversion uploads.
9. **Phase 5 — Meta Ads Integration**: Meta Marketing API spend sync, Instant Forms Leadgen webhook, CTWA attribution, Meta CAPI.
10. **Phase 6 — Google Business Profile Integration**: Verified location metrics, reviews & manual replies.
11. **Phase 7 — Marketing Attribution & ROI Reporting**: End-to-end CPL, CAC, ROAS strictly on verified spend + `lead_conversions` actual revenue.
12. **Phase 8–9 — AI Advisor & Automation Workflows, Production Security, Rate Limiter/Outbox Hardening & Deployment**.
