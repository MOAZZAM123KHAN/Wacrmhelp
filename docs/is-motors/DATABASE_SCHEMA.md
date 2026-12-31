# Database Schema: Phase 1A & Phase 1B Security Extensions

Updated: 2026-12-17 (Migrations `060`–`068` applied locally and verified via isolated clean replay `001`–`068`).

No remote database (`wccrm-test` or production) was contacted. Local database remains clean with zero business/test fixture rows persisted.

## 1. Migration Inventory (`060`–`068`)

| Migration | Scope | Summary |
|---|---|---|
| `060_is_motors_branches.sql` | Branches & access | `branches`, `profile_branch_access`, `user_has_account_branch_access()`, `is_account_branch_member()` |
| `061_is_motors_vehicles_leads.sql` | Vehicles & leads | `vehicles`, `leads`, `lead_attributions`, `lead_status_history`, first/last attribution triggers |
| `062_is_motors_lead_operations.sql` | Operations & conversions | `lead_activities`, `follow_up_tasks`, `appointments`, `lead_conversions`, branch & assignee guards |
| `063_is_motors_invitation_integrity.sql` | Invitation guard | Extends `redeem_invitation()` protection against deleting starter accounts owning CRM records |
| `064_is_motors_schema_alignment.sql` | Full lifecycle & entities | Branch operational fields, `service_categories`, extended `vehicles`, 11-stage `leads` + taxonomy + SLA fields, `lead_conversations`, `customer_consents`, `webhook_events` |
| `065_is_motors_phase1a_hardening.sql` | Hardening & RPCs | D-03 `branch_scope_restricted`, contact immutability, transition matrix, anti-stale `status_change_reason`, `transfer_lead_branch()`, `record_lead_conversion()`, `record_lead_conversion_adjustment()`, `remove_account_member()` |
| `066_is_motors_grant_and_trigger_fixes.sql` | Grants & strict status | Restores `INSERT (account_id)` grants and raises `23514` on invalid legacy lead statuses |
| `067_is_motors_security_visibility.sql` | **Phase 1B security** | `account_has_branches()`, `can_access_contact()`, `can_access_conversation()`; branch-aware RLS on `contacts`, `contact_notes`, `contact_tags`, `contact_custom_values`, `conversations`, `messages`, `message_reactions`; `dashboard_overview()` restriction guard; column-level secret revocation + boolean metadata columns (`has_access_token`, `has_verify_token`, `has_api_key`, `has_embeddings_api_key`, `has_secret`); `is_unrestricted_account_admin` write guards on config/webhook/API-key tables |
| `068_is_motors_rpc_and_lead_bundle.sql` | **Phase 1B RPCs** | Private `crm_internal.tx_guards` table (zero client privileges) replacing spoofable `app.*` GUCs in triggers and RPCs; `service_categories` restricted-admin write tightening; atomic `public.create_lead_bundle(p_payload JSONB)` RPC (`SECURITY DEFINER`, `SET search_path = ''`, granted to `authenticated`) |

## 2. Phase 1B New Schema & RPC Details

### Private Schema: `crm_internal.tx_guards` (`068`)

- Columns: `(tx_id BIGINT, guard_name TEXT, payload TEXT, PRIMARY KEY (tx_id, guard_name))`
- Privileges: `REVOKE ALL ON SCHEMA crm_internal FROM PUBLIC, anon, authenticated;` and `REVOKE ALL ON TABLE crm_internal.tx_guards FROM PUBLIC, anon, authenticated;`
- Purpose: Only `SECURITY DEFINER` database functions (`record_lead_conversion`, `transfer_lead_branch`, `validate_and_prepare_lead_status`) write a transaction-local guard keyed by `txid_current()` and delete/consume it before returning. Authenticated clients calling `set_config('app.*', ...)` can no longer bypass contact immutability, status conversion gates, or branch transfer protections.

### `public.create_lead_bundle(p_payload JSONB)` (`068`)

Executes in one atomic PostgreSQL transaction under caller's authenticated role:

1. Verifies `auth.uid()`, caller `profiles.account_id`, `account_role IN ('owner', 'admin', 'agent')`, non-empty `title`, account ownership & caller branch access for `branch_id` (required for branch-restricted callers).
2. Checks `leads.idempotency_key` if supplied; enforces branch access on existing row, rejects conflicting `title`/`branch_id` with `23505`, otherwise returns `{ lead_id, contact_id, vehicle_id, created: false }`.
3. Resolves existing `contacts` by `contact_id` or account-scoped `phone_normalized` (creating contact if absent and updating blank `name`/`email`).
4. Resolves or registers `vehicles` (`vehicle_id`, `registration_normalized`, `vin_normalized`); rejects vehicles already owned by a different contact (`23505`), rolling back the transaction.
5. Validates `service_category_id` within `account_id`, inserts the distinct `leads` row, inserts the initial `lead_attributions` row, links existing `conversations` for the contact into `lead_conversations` if present (`036` preserved), and optionally records an initial internal note in `lead_activities`.

### Safe Credential Columns (`067`)

- `whatsapp_config`: added generated `has_access_token` (`boolean`), `has_verify_token` (`boolean`). Revoked table-level `SELECT`, granted column-level `SELECT` excluding `access_token` and `verify_token`.
- `ai_configs`: added generated `has_api_key` (`boolean`), `has_embeddings_api_key` (`boolean`). Revoked table-level `SELECT`, granted column-level `SELECT` excluding `api_key` and `embeddings_api_key`.
- `webhook_endpoints`: added generated `has_secret` (`boolean`). Revoked table-level `SELECT`, granted column-level `SELECT` excluding `secret`.
- `api_keys`: revoked table-level `SELECT`, granted column-level `SELECT` excluding `key_hash`.

## 3. Deferred Tables (Phase 2–6)

`call_logs`, `call_recordings`, `call_transcripts`, `integration_accounts`, `ad_accounts`, `ad_campaigns`, `ad_performance_daily`, `gbp_performance`, and outbound `conversion_events` remain unimplemented until their respective integration phases.
