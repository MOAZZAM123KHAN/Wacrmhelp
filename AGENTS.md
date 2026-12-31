# Repository Guidance — IS MOTORS CRM

## Project context

This repository (`wacrm`) is an existing WhatsApp CRM being transformed into a single-business marketing and lead management CRM for **Ideal Sports Motor Private Limited (IS MOTORS)**, Pune. Preserve the existing WhatsApp inbox, contacts, conversations, pipelines/deals, authentication, account tenancy, automations, AI, and public API unless a task explicitly authorizes a compatible change.

## Safety and data handling

- Never read or print secret values from `.env*`, local settings, logs, database dumps, or credentials. Refer only to variable names and report missing configuration, not values.
- Never run production or remote (`wccrm-test`) migrations, resets, or writes, or trigger real WhatsApp/customer communications, advertising conversion uploads, calls, or review actions during tests.
- Preserve user changes, dependency edits, and existing documentation.
- Do not install or upgrade dependencies, change authentication/tenant architecture, or modify existing application behavior unless authorized by the task owner.
- Keep account-scoped and branch-scoped authorization and RLS intact. Never trust a client-supplied account or branch ID as authority.
- Clearly distinguish implemented, proposed, and unverified functionality. Never fabricate business metrics or use placeholder data as production data.

## Engineering practices

- Consult `node_modules/next/dist/docs/` for the installed Next.js 16 version before changing Next.js code.
- Reuse existing contacts, conversations/messages, profiles, deals/pipelines, and automation services; avoid duplicate identity or message stores.
- Treat customer, vehicle, service enquiry, communication, acquisition source, campaign, appointment, conversion, and verified actual revenue as distinct concepts.
- Isolate external providers behind authenticated adapters with schema validation, idempotency, bounded retries, observable failures, and server-side credentials.
- Keep changes surgical, follow repository patterns, handle errors explicitly, and avoid broad catches or success-shaped fallbacks.
- Add focused tests for introduced behavior. Do not weaken existing assertions to make a suite pass.

## Project boundaries and validation

- Root application TypeScript checks use `tsconfig.json`; the separate `mcp-server` package has its own `tsconfig.json` and must be checked independently with `npm --prefix mcp-server run typecheck`. Keep `mcp-server` excluded from production deployment until its dependency advisories are resolved.
- Run `npm run typecheck` for the root typecheck, `npm run lint` for ESLint, and `npx vitest run --maxWorkers=4` for the unit suite.
- Do not overwrite an existing `.next` directory to validate a build; use an isolated temporary copy with non-production placeholders and without `.env.local`.
- Verify target database (`local` vs `remote`) before executing any SQL. Never reset a local database without verifying its contents and approval.

## IS MOTORS phase gate

Phase 1A database and security foundations (`060`–`065`) are scoped to schema, RLS, triggers, and RPCs. Consult `docs/is-motors/DECISIONS.md` and `docs/is-motors/DEVELOPMENT_ROADMAP.md` before starting Phase 1B APIs, UI, navigation, or external integrations.
