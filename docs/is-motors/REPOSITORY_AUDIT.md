# Repository Audit

Audit date: 2026-12-13. Read-only inspection except creation of the Phase 0 documentation in this directory. No dependency installation, source edits, database access, or migrations were performed.

## Git and workspace

- Branch: `main`; HEAD: `c81299d` (`origin/main` at inspection).
- Initial/current baseline worktree changes: deleted tracked `AGENTS.md` and `.env.local.example`; modified `package.json` and `package-lock.json`; no untracked non-ignored files reported.
- These pre-existing changes were preserved. Do not restore or overwrite them without owner approval.
- Recent HEAD history is primarily inbox/UI fixes and a Next build-worker cap; the checked-out project is not a blank starter.
- `.next/` and `node_modules/` already exist. `.env.local` is present but was not read.

## Deleted tracked files (committed versions inspected, not restored)

- `AGENTS.md` at HEAD contains Next.js-version guidance: consult the locally installed Next docs before code changes. It is intentionally not restored.
- The committed `.env.local.example` key names are `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`, `META_APP_SECRET`, `NEXT_PUBLIC_SITE_URL`, and `NEXT_PUBLIC_APP_LOCALE`. Values were not inspected or reported. The deleted local template remains deleted.

## Existing package edits

`package.json` changes:

- `next`: pinned `16.3.8` -> range `^16.4.5`.
- `eslint-config-next`: pinned `16.3.8` -> range `^15.5.29`.

The lockfile is heavily re-resolved (1006 additions / 1597 deletions in Git's diff stat; package nodes compare as 45 added, 81 removed, 77 version/resolution-changed). The installed tree reports Next `16.4.5` and eslint-config-next `15.5.29`. This is a major-version mismatch and the lint check fails resolving the configured `eslint-config-next/core-web-vitals` import. Do not normalize or replace the lockfile without approval.

Manifest expects Node `>=22.12.0` and npm `10.9.9`; this machine has Node `22.16.0` and npm `11.19.0`. All root top-level dependencies resolve locally (`npm ls --depth=0 --offline`, exit 0). The MCP package's declared `@modelcontextprotocol/sdk` and `zod` dependencies are separate in `mcp-server/package.json` and are not installed at the root or under `mcp-server/node_modules`.

## Baseline checks

No dependencies were installed.

| Check | Result | Notes |
|---|---|---|
| Root dependency tree | Passed | `npm ls --depth=0 --offline`, exit 0. MCP package dependencies are separate and absent. |
| TypeScript | Failed | `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` reports 15 diagnostics, all in `mcp-server/src/*`: missing `@modelcontextprotocol/sdk` modules plus consequent callback argument typing errors. Root `tsconfig.json` includes `**/*.ts`, so it includes the separate MCP package. No source was changed to suppress this. |
| ESLint | Failed | `.\node_modules\.bin\eslint.cmd .` fails before linting: `ERR_MODULE_NOT_FOUND` importing `eslint-config-next/core-web-vitals` from `eslint.config.mjs`; installed package is v15.5.29 while Next is v16.4.5. |
| Unit tests, default | Failed | `npm test`: 156/158 files and 1693/1695 tests passed; the AI usage truncation test and flow cron paging test timed out at the configured 5-second limit. |
| Unit tests, bounded workers | Failed | `vitest run --maxWorkers 4`: 157/158 files and 1694/1695 tests passed; the AI usage truncation test still exceeded 5 seconds. |
| Targeted timeout tests | Passed | `vitest run src/app/api/ai/usage/route.test.ts src/app/api/flows/cron/route.test.ts --testTimeout 30000 --maxWorkers 1`: 2 files, 7 tests passed. This confirms those cases pass with a longer timeout; it does not change the default-suite timeout finding. |
| Production build | Not run | `.next` already exists and `next.config.ts` uses the default `.next` output directory. Running a build would overwrite existing ignored workspace output. No alternate dist directory was configured. |
| Migrations/live DB | Not run | No database connection or migration was attempted. |
| Dependency advisory audit | Not run | No network-based advisory query was made. Package consistency is reported separately; vulnerability status remains unverified. |

Vitest emits a warning that `vitest.config.ts` uses CommonJS-incompatible syntax under its native config loader. The full suite spawns many isolated workers and has repeatable timeout sensitivity on this host.

## Architecture findings

- App: Next.js App Router, React, TypeScript, Tailwind, next-intl.
- Data/auth: Supabase Postgres, Auth, Storage, Realtime and RLS.
- Domain: contacts, tags/custom fields/notes, conversations/messages, WhatsApp configuration/templates, pipelines/deals, broadcasts, automations, flows, notifications/presence, AI config/knowledge/usage, API keys, and outbound webhook endpoints.
- Tenancy: account-scoped rows and RLS, with owner/admin/agent/viewer role hierarchy.
- External integrations in source: Meta WhatsApp Cloud API only. No Google Ads, Meta lead ads, GBP, GA4, telephony, or dealership-specific entity implementation was found.
- API: `/api/v1` supports contacts, conversations, messages, broadcasts, account identity and outbound webhook management. Its docs state that deals/pipelines, templates, and flows are not in the public API roadmap.
- Runtime work: automation and flow cron handlers require an externally scheduled caller. Broadcast data has a `scheduled_at` field, but no scheduled-broadcast consumer was located.

## Requirements conflict to resolve

Migration 036 enforces one conversation per `(account_id, contact_id)` and the resolver intentionally finds/reuses that one conversation. The requested model permits multiple WhatsApp conversations and enquiries per customer. Do not drop that invariant until a compatibility plan and approval cover inbound routing, send-by-contact behavior, public API behavior, deduplication, and historical conversations.

## Limitations

This is a repository/source audit, not a penetration test, privacy/legal opinion, production database inspection, or provider integration certification. See [SECURITY.md](./SECURITY.md) for risks and [TESTING.md](./TESTING.md) for exact evidence.
