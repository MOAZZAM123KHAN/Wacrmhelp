# Decisions and Approval Gates

Updated: 2026-12-18 (Phase 1C Lead Management Frontend Completed Locally).

| ID | Decision / Gate | Status & Recorded Outcome |
|---|---|---|
| D-01 | Approve CRM transformation scope & Phase 1B backend. | **Approved & implemented (`060`–`068`, `/api/crm/**`).** Reuses `contacts`, `conversations`, `messages`, `profiles`, `pipelines`; keeps `leads` distinct from `deals`. |
| D-02 | WhatsApp conversation cardinality (`036` one-conversation-per-contact). | **Preserved.** Multiple `leads` for a customer link to the shared `conversations` row via `lead_conversations` (`064`/`068`). |
| D-03 | Branch-level authorization & branch-aware contact/WhatsApp visibility. | **Approved & implemented (`060`, `065`, `067`, `branch-access.ts`).** Owner & unrestricted Admin access all account branches; Restricted Admin (`branch_scope_restricted = TRUE`), Agent, and Viewer access only `profile_branch_access` grants. Restricted staff only see contacts linked to authorized branches and only see WhatsApp threads/messages when 100% of that contact's enquiries/vehicles/appointments belong to authorized branches (`can_access_conversation`). |
| D-04 | Canonical branch records (`ISM-MW`, `ISM-HW`, `ISM-WW`). | Branch management APIs (`GET/POST/PATCH /api/crm/branches`) implemented; official workshop names, addresses, phone numbers, and codes remain unverified — **do not seed production branch rows until verified**. |
| D-05 | 11-stage lead lifecycle & transition rules. | **Implemented (`064`, `065`, `068`, `leads-service.ts`).** Includes mandatory lost/reopen reasons, anti-stale `status_change_reason`, and `/convert` conversion gate. |
| D-06 | Service category catalogue (20 IS MOTORS categories). | **Implemented (`064`, `service-catalog.ts`, `POST /api/crm/service-categories/provision`).** Idempotent per-account provisioning API only; does not auto-seed unrelated accounts. |
| D-07 | Acquisition source (`13`) vs communication channel (`10`) & click/UTM IDs. | **Implemented (`064`, `068`, `leads-service.ts`).** External attribution window / multi-touch override rules remain pending for Phase 2+/7. |
| D-08 | Consent, privacy, retention & data-sharing policy. | **`customer_consents` schema exists (`064`, defaults to `'unknown'`),** but marketing/recording/ad-upload activation remains blocked pending India privacy/legal approval. |
| D-09 | Follow-up/appointment operational semantics & capacity rules. | Supporting CRUD & validation APIs implemented in Phase 1B (`appointments`, `follow-ups`); calendar capacity & SLA escalation rules remain for Phase 1E/8. |
| D-10 – D-15 | Website, Google Ads, Meta Ads, GBP, Cloud Telephony, GA4 credentials & adapters. | Deferred to Phases 2–6; do not enable or fabricate data. |
| D-16 / D-19 / D-22 | Dependency alignment & lint rule behavior. | `eslint-config-next` `^16.4.5` aligned (`0` errors, `63` existing hook warnings untouched). |
| D-17 | Production rate limiter, durable job runner, monitoring & key rotation. | `rate-limit.ts` (`crmRead` 120/min, `crmWrite` 60/min) is per-process in-memory; swap to Redis/gateway before multi-instance deployment. |
| D-18 | Phase 1C frontend & Phase 1D standalone modules gate. | **Phase 1C approved & implemented locally** (see [FRONTEND_ARCHITECTURE.md](./FRONTEND_ARCHITECTURE.md)). **Phase 1D (standalone Customers & Vehicles UI) remains pending approval** — do not start Phase 1D until reviewed and authorized. |
| D-20 | MCP dependency advisories (8 advisories, incl. `cross-spawn` critical). | Keep `mcp-server` excluded from production deployment until reviewed/remediated separately. |
| D-21 | Restored `AGENTS.md` and `.env.local.example`. | Restored cleanly in Phase 1A without touching `.env.local`. |
