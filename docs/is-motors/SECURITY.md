# Security, Privacy, and License Review

Updated: 2026-12-18 (Phase 1C Frontend Security, Middleware, and Realtime Channel Isolation Verified).

Review scope: repository source, migrations `001`–`068`, pgTAP assertions (`77`), and live local Supabase integration checks. This is not a penetration test, legal opinion, or production certification.

## License and commercial use

The repository is MIT-licensed. Review [LICENSE](../../LICENSE) and preserve copyright/permission notices. Third-party API terms (Meta, Google, telephony providers) remain independent requirements.

## Security Findings & Status

| Severity | Finding | Current Status / Action |
|---|---|---|
| **High - release blocker** | Live production credentials, provider approvals, backups, retention jobs, and webhook/cron schedules are unverified outside local development. | Local-only verification completed (`001`–`068`); remote `wccrm-test` untouched. Complete production environment verification and legal review before go-live. |
| **Resolved in Phase 1B (`067`)** | Existing `contacts`, `contact_*`, `conversations`, `messages`, `message_reactions`, and `dashboard_overview()` were account-wide and could leak across branches for restricted staff. | **Implemented & verified:** `067` enforces `can_access_contact` and `can_access_conversation` in RLS and restricts `dashboard_overview()` to unrestricted admins/owners once branches exist. **Trade-off:** restricted staff cannot open shared multi-branch WhatsApp threads (`036`) unless all linked customer records belong to their authorized branches. |
| **Resolved in Phase 1B (`067`)** | Authenticated clients had `SELECT` privileges on `whatsapp_config.access_token/verify_token`, `ai_configs.api_key/embeddings_api_key`, `webhook_endpoints.secret`, and `api_keys.key_hash`. | **Implemented & verified:** table-level `SELECT` revoked from `PUBLIC, anon, authenticated`; replaced with safe column grants + boolean indicator columns (`has_*`). Server routes needing plaintext secrets use `getSecretsAdminClient` only after server-side role checks. |
| **Resolved in Phase 1B (`068`)** | Session-level PostgreSQL `set_config('app.*', ...)` GUCs could theoretically be forged by authenticated callers inside custom SQL/RPC paths. | **Implemented & verified:** replaced all spoofable GUCs with private `crm_internal.tx_guards` (`REVOKE ALL FROM PUBLIC, anon, authenticated`) keyed by `txid_current()`. Verified in pgTAP test 67. |
| **High - privacy blocker** | `customer_consents` ledger exists (`064`), but UI/API consent capture workflows and retention/deletion automation are deferred until legal/privacy sign-off (`D-08`). | Do not activate automated promotional WhatsApp campaigns, call recording, or external ad conversion uploads before D-08 legal approval. |
| **Medium** | `mcp-server` package dependency audit reports 8 advisories (5 moderate, 2 high, 1 critical `cross-spawn`). | Keep `mcp-server` excluded from root production build/deployment until dependency remediation is approved (`D-20`). |
| **Medium** | CRM & Public API rate limiting (`rate-limit.ts`) uses a per-process in-memory `Map` (`crmRead` 120/min, `crmWrite` 60/min). | Fine for single-instance deployment; replace with Redis / Upstash / gateway rate limiting before multi-instance / serverless horizontal scaling. |
| **Medium** | Outbound webhook delivery (`deliver.ts`) is single-attempt best-effort; CSP header is `Report-Only` (`next.config.ts`); AES encryption (`ENCRYPTION_KEY`) has no automated key-rotation workflow yet. | Address durable webhook outbox, CSP enforcement, and key versioning before external integrations & production launch. |
| **Low / residual** | `src/lib/webhooks/ssrf.ts` validates private/reserved ranges on request URLs, with DNS-rebinding noted as residual without pinned egress proxy. | Consider controlled egress proxy for production webhooks. |

## Phase 1B & 1C Positive Controls Verified

- Every `/api/crm/**` route authenticates via Supabase SSR session (`requireBranchRole`), never trusts client-supplied `account_id`/`user_id`/`role`/`branch_id`, enforces `assertSameOrigin` CSRF origin checks and 64 KB bounded JSON parsing on mutations, applies `crmRead`/`crmWrite` rate limits, validates all inputs/enums/ISO codes, strips PostgREST pattern metacharacters on search, redacts database internals via `mapPostgresError`, and emits non-PII `logCrmAudit` logs.
- Edge middleware ([src/middleware.ts](../../src/middleware.ts)) redirects unauthenticated requests to `/leads/**` and `/branches/**` to `/login`, and rejects unauthenticated `/api/crm/**` calls with JSON `401 Unauthorized`.
- `CrmWorkspaceProvider` scopes session branch selection per `accountId:userId`, clears workspace state cleanly on sign-out/account change, and gates `DashboardPage` so branch-restricted staff never invoke `dashboard_overview()` RPC (`067`).
- `GET /api/crm/assignees` returns only non-viewer branch-eligible assignee IDs, display names, roles, and branch scopes without exposing email addresses or relaxing `profile_branch_access` RLS.
- Concurrent `record_lead_conversion` calls across two independent authenticated database sessions were verified live: row-level locking (`FOR UPDATE`) ensures exactly one succeeds and the second fails cleanly.
- Atomic rollback on `create_lead_bundle` was verified live: registering a vehicle already belonging to another contact rolls back contact creation cleanly (`0` orphaned contacts).

## Secret Handling

`.env.local` values were never read or printed. Live local integration tests read ephemeral keys strictly from local `supabase status` in memory and refuse execution against any non-localhost URL.
