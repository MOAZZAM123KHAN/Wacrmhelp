# IS MOTORS CRM - Project Overview

Status: Phase 1A database and security foundation implemented and replayed locally. No Phase 1B application routes, UI, or external integrations have been implemented.

## Purpose and scope

The target is a dedicated customer, service-enquiry, marketing-attribution, and follow-up CRM for Ideal Sports Motor Private Limited (IS MOTORS), Pune. It is not intended to become a dealer inventory/retail system or a complete workshop ERP. It must preserve the existing WhatsApp CRM while adding service-business workflows.

The public website describes an independent multi-brand car service and repair workshop with three Pune facilities: Mohammedwadi, Handewadi, and Wanwadi. It offers service booking, pickup/drop, WhatsApp contact, periodic service, brakes, body shop, detailing, AC, and related work. Website: [ismotors.in](https://www.ismotors.in/). The live site's current branch and service information should be confirmed by IS MOTORS before it is treated as CRM master data.

## Verified current product

The repository describes itself as a self-hostable WhatsApp CRM template. Implemented areas include:

- Shared WhatsApp inbox, contacts, tags, custom fields, CSV import, deduplication, and notes.
- Generic deal pipelines, template broadcasts, automation rules, and conversational flows.
- Account membership and owner/admin/agent/viewer roles.
- AI reply drafting, optional bounded auto-replies, and a knowledge base.
- A scoped `/api/v1` REST API and an MCP wrapper.

Repository evidence: [README.md](../../README.md#L1), [initial schema](../../supabase/migrations/001_initial_schema.sql#L36), [account-sharing migration](../../supabase/migrations/017_account_sharing.sql#L60), and [public API documentation](../public-api.md#L4).

## Phase 1A database foundation

Additive migrations now define branches and explicit user-to-branch access, contact-owned vehicles, distinct service leads, append-only attribution and status history, activity references, follow-up tasks, appointments, and recorded conversions. The full migration history through 063 and 27 database/RLS tests passed against the local PostgreSQL 17.11 stack. See [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md), [TESTING.md](./TESTING.md), and [PROGRESS.md](./PROGRESS.md).

This is schema/security foundation only: no lead APIs, screens, provider adapters, live credentials, branch master data, consent workflows, or production rollout are implemented. Existing contacts and WhatsApp conversations retain their current account-scoped behavior.

## Status terminology

- **Implemented**: present in repository source/schema; not necessarily enabled in a live deployment.
- **Partial**: a related capability exists, but does not meet the full IS MOTORS requirement.
- **Proposed**: design only; not implemented.
- **Unverified**: requires access to the relevant live system, account, or credentials.
- **Missing**: not found in the inspected repository.

## Target capabilities

The target is to join advertising and website acquisition, service enquiries, customer/vehicle identity, branch and employee assignment, calls and WhatsApp, appointments, follow-ups, conversion, actual service revenue, and permitted conversion/ROI reporting. A customer may have multiple vehicles, enquiries, calls, and communication threads. "Unknown" is an explicit source value, not a null interpreted as an inferred source.

## Out of scope

- Full workshop job cards, parts inventory, procurement, technician timekeeping, accounting, or ERP.
- Replacing the existing WhatsApp inbox, contact store, pipelines, auth, or automation engines without separately approved changes.
- Claiming any external integration works until it is configured and end-to-end verified.

## Current blockers

See [REPOSITORY_AUDIT.md](./REPOSITORY_AUDIT.md), [DECISIONS.md](./DECISIONS.md), and [PROGRESS.md](./PROGRESS.md). Remaining blockers include Phase 1B API/UI implementation, approved branch data and role matrix, consent/privacy policy, sanitized upgrade rehearsal, production backup/restore validation, and external integration permissions. One conversation per account/contact remains enforced; no live integration credentials or external-account approvals were verified.
