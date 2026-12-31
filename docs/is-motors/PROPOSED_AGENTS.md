# Proposed Repository Agent Guidance — Review Copy

This is a proposal for a future root `AGENTS.md`. It is deliberately separate from the deleted root file and does not restore or replace it.

## IS MOTORS project context

This repository is an existing WhatsApp CRM being considered for a dedicated IS MOTORS marketing and lead-management CRM. Preserve existing WhatsApp, contacts, conversations, pipelines/deals, automations, AI, account tenancy and API behavior unless the task explicitly approves a change.

## Safety and authorization

- Never read or print secret values from `.env*`, local settings, logs, database dumps or credentials. Use only variable names and report missing configuration, not values.
- Never run production migrations, destructive database operations, real WhatsApp/customer communications, advertising conversion uploads, call/review actions, or external provider writes during tests.
- Never overwrite or discard user work, dependency edits, generated workspace output or existing documentation. Do not restore deleted files without explicit approval.
- Do not install/upgrade dependencies, alter package manifests, change auth/tenant architecture, or modify existing application source unless the user has authorized implementation.
- Keep account-level and row-level authorization intact. Client-supplied account/branch IDs are not authority; enforce authorization in server code and RLS.
- Mark unverified and proposed functionality explicitly. Do not present mocks, inferred attribution, or fabricated provider data as production data.

## Architecture and implementation

- Consult the locally installed documentation for the repository's Next.js version before changing Next code.
- Reuse existing contacts, conversations/messages, profiles, deals/pipelines and automation systems where suitable; avoid duplicate identity or message stores.
- A service enquiry is distinct from a contact, vehicle, conversation, appointment, conversion and actual revenue.
- Keep external integrations isolated behind adapters; authenticate, validate, deduplicate, apply bounded retries, observe failures, and use durable idempotency before side effects.
- Keep secrets server-side and encrypted at rest; do not log personal data or provider tokens.
- Make narrow changes following nearby patterns. Surface errors explicitly; do not use broad silent catches or success-shaped fallbacks.
- Add focused tests for introduced behavior and run the smallest relevant existing checks, followed by broader checks when needed.

## Current baseline (verify before relying on it)

- Repository is Next.js 16 / React 19 / TypeScript with Supabase.
- Root `AGENTS.md` and `.env.local.example` were deleted in the audited worktree; do not restore automatically.
- `package.json` and `package-lock.json` contain pre-existing user modifications. Keep them intact.
- The Phase 0 audit recorded failing root typecheck/lint and default-timeout tests; see [REPOSITORY_AUDIT.md](./REPOSITORY_AUDIT.md) and [TESTING.md](./TESTING.md).
- Branch-level access, dedicated leads/vehicles/appointments, advertising, GBP and telephony integrations are proposals, not existing implementations.

## Proposed feature gate

Do not implement the Phase 1 CRM additions from this proposal until the project owner approves the relevant decisions in [DECISIONS.md](./DECISIONS.md) and explicitly authorizes the phase.
