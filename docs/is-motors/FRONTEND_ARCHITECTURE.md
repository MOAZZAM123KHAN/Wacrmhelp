# IS MOTORS CRM — Frontend Architecture (Phase 1C)

Updated: 2026-12-18 (Phase 1C: Lead Management Interface & CRM App Shell).

## 1. Navigation & App Shell

Wrapped by [layout.tsx](../../src/app/(dashboard)/layout.tsx) and [dashboard-shell.tsx](../../src/app/(dashboard)/dashboard-shell.tsx):

- `AuthProvider` ([use-auth.tsx](../../src/hooks/use-auth.tsx)) resolves Supabase session, account tenancy, `accountRole`, `branchScopeRestricted`, and `isUnrestrictedAdmin`.
- `CrmWorkspaceProvider` ([crm-workspace-provider.tsx](../../src/components/crm/crm-workspace-provider.tsx)) loads authorized `branches` (`GET /api/crm/branches`), active `serviceCategories` (`GET /api/crm/service-categories`), and branch-eligible `assignees` (`GET /api/crm/assignees`). State is scoped per `accountId:userId` and cleared immediately on signout or account change.
- `Sidebar` ([sidebar.tsx](../../src/components/layout/sidebar.tsx)) uses a fixed deep charcoal/navy executive rail (`#0B1220`) across light and dark workspace modes, supports desktop collapse-to-rail (`localStorage`), collapsible sections, mobile slide-out drawer, active route highlighting, role-gated menu visibility (`Team Management`, `Integrations`), and explicit non-navigable `Phase X` chips for unbuilt modules.
  - **Overview**: `Dashboard` (`/dashboard`), `Notifications` (`/notifications`), `Marketing Analytics` (`Phase 7`)
  - **Lead Management**: `All Leads` (`/leads`), `Lead Pipeline` (`/leads/pipeline`), `Customers` (`/contacts`), `Vehicles` (`Phase 1D`), `Appointments` (`Phase 1E`), `Follow-ups` (`Phase 1E`), `Deals` (`/pipelines`)
  - **Communication**: `WhatsApp Inbox` (`/inbox`), `Call Management` (`Phase 3`), `Broadcasts` (`/broadcasts`)
  - **Marketing**: `Google Ads` (`Phase 4`), `Meta Ads` (`Phase 5`), `Google Business Profile` (`Phase 6`), `Website Analytics` (`Phase 2`), `Reviews` (`Phase 6`)
  - **Automation**: `AI Assistant` (`/agents`), `Automations` (`/automations`), `Visual Flows` (`/flows`), `Knowledge Base` (`/settings?tab=ai`)
  - **Administration**: `Branches` (`/branches`), `Team Management` (`/settings?tab=members`, admin+), `Reports` (`Phase 7`), `Integrations` (`Phase 2+`, admin+), `Settings` (`/settings`)
- `Header` ([header.tsx](../../src/components/layout/header.tsx)) displays breadcrumbs, dynamic page title, authorized branch switcher (synced to `?branch_id=` on lead views), role-gated Quick Create Lead button (`agent+`), notification bell badge, theme mode toggle, and profile/settings/signout menu.

## 2. Phase 1C Routes & Screens

| Route | Component File | Purpose |
|---|---|---|
| `/dashboard` | [dashboard/page.tsx](../../src/app/(dashboard)/dashboard/page.tsx) | Adds IS MOTORS quick workspace bar; waits for `workspaceLoaded` and skips account-wide `dashboard_overview()` RPC for branch-restricted staff when branches exist (showing an honest branch-scoped workspace card instead). |
| `/leads` | [leads/page.tsx](../../src/app/(dashboard)/leads/page.tsx) | Server-backed All Leads table (`GET /api/crm/leads`) with URL-synced search/filters (branch, assignee, status, source, channel, service category, priority, date range, follow-up status), active filter chips, column visibility popover, sorting, pagination, loading skeletons, empty state, and retry error banner. |
| `/leads/pipeline` | [leads/pipeline/page.tsx](../../src/app/(dashboard)/leads/pipeline/page.tsx) | 11-stage Kanban board with horizontal scrolling, bounded stage pagination (`page_size=20` + Load more), `@dnd-kit/core` drag-and-drop, accessible keyboard/dropdown `"Move"` stage selector, optimistic move with rollback on server `422`, Lost/Reopen reason dialogs, and Conversion dialog trigger for `converted`. |
| `/leads/[id]` | [leads/[id]/page.tsx](../../src/app/(dashboard)/leads/[id]/page.tsx) | Lead Details workspace: header, copyable `ISM-XXXXXXXX` reference, manual `tel:` dial link, WhatsApp Inbox link gated by `067` conversation RLS check (`WhatsApp Restricted` indicator for shared multi-branch threads), Edit/Assign/Status/Transfer/Convert/Adjustment actions, Customer/Vehicle/Service cards, First/Last/History Attribution card, Activity + Status timeline (`Asia/Kolkata` display), and Follow-up/Appointment summaries. |
| `/branches` | [branches/page.tsx](../../src/app/(dashboard)/branches/page.tsx) | Authorized branch listing + unrestricted admin setup for branches, branch member grants/revocations, custom categories, and explicit 20-category IS MOTORS catalogue provisioning (`D-04` verification notice displayed; no auto-seeding). |

## 3. Shared CRM Components

- [create-lead-drawer.tsx](../../src/components/crm/create-lead-drawer.tsx): 5-section atomic lead creation sheet (Customer search/create, Vehicle select/create, Service requirements, Assignment & routing, collapsible Attribution evidence) with a single logical `Idempotency-Key` preserved across retries and double-submit lock.
- [lead-action-dialogs.tsx](../../src/components/crm/lead-action-dialogs.tsx): `StatusReasonDialog`, `ConversionDialog` (`INR` default, manual invoice reference notice, idempotent), `ConversionAdjustmentDialog` (admin+), `TransferBranchDialog` (with graceful loss-of-access redirect handling), and `EditLeadDialog`.
- [status-badges.tsx](../../src/components/crm/status-badges.tsx): `LeadStatusBadge`, `LeadPriorityBadge`, `SourceChannelPill`.

## 4. API Consumption, State Management & Design System

- Client fetches flow exclusively through `crmFetch` ([client.ts](../../src/lib/crm/client.ts)) calling `/api/crm/**` (zero server-only imports in client bundles, zero unrestricted client DB mutations bypassing CRM endpoints).
- Handles HTTP `401`, `403`, `404`, `409`, `422`, and `429` cleanly with structured `CrmClientError` messages and `sonner` toasts.
- Uses existing Tailwind v4 CSS variables (`--background`, `--card`, `--border`, `--primary`) and shadcn/Base UI primitives across both dark and light modes, plus `Asia/Kolkata` IST formatting (`Intl.DateTimeFormat`) and `INR` formatting (`Intl.NumberFormat('en-IN')`).
- Middleware ([middleware.ts](../../src/middleware.ts)) protects `/leads*` and `/branches*` (307 redirect to `/login` when signed out) and `/api/crm/*` (`401` JSON when signed out).

## 5. Responsive Behavior & Accessibility

- Tested and verified with zero unintentional horizontal page overflow (`scrollWidth <= window.innerWidth`) at `375px` mobile, `768px` tablet, `1024px` laptop, and `1440px` desktop.
- Tables and Kanban columns scroll cleanly inside dedicated horizontal overflow containers.
- Kanban stage transitions remain 100% operable without drag-and-drop via each card's accessible `"Move"` menu; mobile navigation operates via accessible hamburger drawer with Escape close.

## 6. Remaining Limitations

- Full standalone Customers/Vehicles UI (`Phase 1D`), Appointments/Follow-ups modules (`Phase 1E`), WhatsApp side-panel CRM creation (`Phase 1F`), and branch-level Management Analytics (`Phase 1G`) are not yet built.
- Manual `tel:` link opens the user's local dialer and does not track calls automatically until Cloud Telephony (`Phase 3`) is implemented.
- Shared multi-branch WhatsApp threads (`036` + `067`) display as `WhatsApp Restricted` to branch-restricted employees and remain visible only to owners/unrestricted admins.
