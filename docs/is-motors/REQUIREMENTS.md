# Requirements Baseline

Target business behavior remains subject to IS MOTORS approval. Phase 1A database foundations are implemented locally as described below; application/API workflows remain proposed.

## Actors and access

- Owner/admin: account-wide setup, integrations, branches, membership, policy.
- Agent/advisor: leads, customer service conversations, activities, appointments, follow-ups within authorized branch scope.
- Viewer/manager: read-only views, reports as approved.
- New CRM tables have branch-level RLS: owners/admins retain account-wide access and agents/viewers require explicit branch access. Existing contacts and WhatsApp tables remain account-scoped pending compatibility review.

## Core entities and workflows

1. A contact is a person/customer identity, not a lead.
2. A vehicle belongs to a customer; one customer can own multiple vehicles.
3. A lead/service enquiry is a distinct request, linked to a customer and optionally a vehicle and branch. Repeat service requests must create separate leads.
4. An activity records interaction or business action. Reuse existing WhatsApp message/conversation data; do not copy message bodies into a second message store.
5. Acquisition source/attribution records the observed channel/campaign/click identifiers and preserves first and last touch. Use explicit `unknown`.
6. Assignment is employee + branch scoped, with history.
7. Follow-up tasks and appointments have owner, due time, timezone, status, reminders, and audit history.
8. Conversion is a CRM outcome; actual service revenue is an explicit amount/currency/date and must not be inferred from a deal value or advertising spend.
9. External webhook events, leads, and conversion uploads must be idempotent. Phase 1A provides account-scoped keys for leads, attribution touches, tasks, appointments, activities, and recorded conversions; provider webhook intake/upload is not implemented.

## Channels

The Phase 1A database channel values are `whatsapp`, `phone`, `website`, `email`, `in_person`, `social`, `google_business_profile`, and `unknown`. More specific values such as inbound/outbound/missed call and ad-specific acquisition are still proposed; keep interaction channel separate from acquisition source.

## Required behaviors

- Manual lead creation and contact reuse, without collapsing multiple enquiries into one lead.
- E.164 phone normalization and current account-scoped contact dedupe; define a human-resolution path for ambiguous shared numbers.
- Service request type, requested service, free-text symptoms/request, vehicle, branch, preferred slot, pickup/drop need, and consent capture.
- Lead status history, employee assignment, timeline, tasks, appointments, and conversion/revenue.
- WhatsApp messages remain in the current inbox and are linked to the relevant customer/lead without breaking current sends.
- Provider events are authenticated, validated, deduplicated, logged, retryable, and monitored.
- Source `unknown` is used when evidence is missing; never infer campaign, location, consent, or revenue from fabricated values.

## Non-functional requirements

- Preserve account isolation; add branch-level RLS before exposing branch-restricted data.
- Audit assignment, status, attribution, consent, appointment, and revenue changes.
- India timezone presentation (store timestamps in UTC; use `Asia/Kolkata` for business scheduling), while retaining provider event timestamps and source timezone.
- Minimize PII, set retention/deletion rules, protect recordings/transcripts, and document provider sharing.
- Handle provider rate limits, retries, token refresh, outages, duplicate and out-of-order webhooks.
- Keep current WhatsApp behavior backward compatible unless a separately approved migration changes conversation-thread cardinality.

## Phase 1A database coverage and remaining Phase 1 outcomes

Implemented locally: contacts-linked vehicles and leads; explicit `unknown` source/channel; observed first/last attribution pointers; automatic status history; append-only timeline events; branch-scoped task, appointment, and conversion records; account/branch RLS, composite tenant foreign keys, actor checks, assignment checks, and idempotency constraints. This does not yet satisfy UI/API, privacy consent, telephony, integrations, or production acceptance.

See [DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md). Phase 1A database requirements are verified locally; end-to-end Phase 1 acceptance remains unmet until route, UI, privacy, and account/branch authorization checks pass against local test data.
