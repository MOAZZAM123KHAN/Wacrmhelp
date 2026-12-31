CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

BEGIN;
SELECT extensions.plan(77);

SET LOCAL session_replication_role = replica;

INSERT INTO auth.users (
  id, aud, role, email, email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data
) VALUES
  ('10000000-0000-0000-0000-000000000101', 'authenticated', 'authenticated',
   'is-motors-owner-a@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000102', 'authenticated', 'authenticated',
   'is-motors-agent-a@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000103', 'authenticated', 'authenticated',
   'is-motors-agent-b@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000104', 'authenticated', 'authenticated',
   'is-motors-viewer-a@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000105', 'authenticated', 'authenticated',
   'is-motors-admin-a@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000106', 'authenticated', 'authenticated',
   'is-motors-restricted-admin@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000107', 'authenticated', 'authenticated',
   'is-motors-invitee-empty@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('10000000-0000-0000-0000-000000000108', 'authenticated', 'authenticated',
   'is-motors-invitee-data@example.invalid', NOW(), NOW(), NOW(), '{}', '{}'),
  ('20000000-0000-0000-0000-000000000201', 'authenticated', 'authenticated',
   'is-motors-owner-b@example.invalid', NOW(), NOW(), NOW(), '{}', '{}');

SET LOCAL session_replication_role = origin;

INSERT INTO public.accounts (id, name, owner_user_id) VALUES
  ('30000000-0000-0000-0000-000000000301', 'Test account A',
   '10000000-0000-0000-0000-000000000101'),
  ('30000000-0000-0000-0000-000000000302', 'Test account B',
   '20000000-0000-0000-0000-000000000201'),
  ('30000000-0000-0000-0000-000000000303', 'Empty starter account',
   '10000000-0000-0000-0000-000000000107'),
  ('30000000-0000-0000-0000-000000000304', 'Starter account with CRM data',
   '10000000-0000-0000-0000-000000000108');

INSERT INTO public.profiles (
  user_id, full_name, email, account_id, account_role, branch_scope_restricted
) VALUES
  ('10000000-0000-0000-0000-000000000101', 'Owner A',
   'is-motors-owner-a@example.invalid',
   '30000000-0000-0000-0000-000000000301', 'owner', FALSE),
  ('10000000-0000-0000-0000-000000000102', 'Agent A',
   'is-motors-agent-a@example.invalid',
   '30000000-0000-0000-0000-000000000301', 'agent', FALSE),
  ('10000000-0000-0000-0000-000000000103', 'Agent B',
   'is-motors-agent-b@example.invalid',
   '30000000-0000-0000-0000-000000000301', 'agent', FALSE),
  ('10000000-0000-0000-0000-000000000104', 'Viewer A',
   'is-motors-viewer-a@example.invalid',
   '30000000-0000-0000-0000-000000000301', 'viewer', FALSE),
  ('10000000-0000-0000-0000-000000000105', 'Admin A',
   'is-motors-admin-a@example.invalid',
   '30000000-0000-0000-0000-000000000301', 'admin', FALSE),
  ('10000000-0000-0000-0000-000000000106', 'Restricted Admin A',
   'is-motors-restricted-admin@example.invalid',
   '30000000-0000-0000-0000-000000000301', 'admin', TRUE),
  ('10000000-0000-0000-0000-000000000107', 'Empty Invitee',
   'is-motors-invitee-empty@example.invalid',
   '30000000-0000-0000-0000-000000000303', 'owner', FALSE),
  ('10000000-0000-0000-0000-000000000108', 'Data Invitee',
   'is-motors-invitee-data@example.invalid',
   '30000000-0000-0000-0000-000000000304', 'owner', FALSE),
  ('20000000-0000-0000-0000-000000000201', 'Owner B',
   'is-motors-owner-b@example.invalid',
   '30000000-0000-0000-0000-000000000302', 'owner', FALSE);

INSERT INTO public.branches (id, account_id, code, name, is_default) VALUES
  ('40000000-0000-0000-0000-000000000401',
   '30000000-0000-0000-0000-000000000301', 'TEST_BR_A', 'Synthetic Branch A', TRUE),
  ('40000000-0000-0000-0000-000000000402',
   '30000000-0000-0000-0000-000000000301', 'TEST_BR_B', 'Synthetic Branch B', FALSE),
  ('40000000-0000-0000-0000-000000000403',
   '30000000-0000-0000-0000-000000000302', 'TEST_BR_C', 'Synthetic Branch C', TRUE),
  ('40000000-0000-0000-0000-000000000404',
   '30000000-0000-0000-0000-000000000304', 'TEST_BR_D', 'Synthetic Branch D', TRUE);

INSERT INTO public.profile_branch_access (
  account_id, branch_id, user_id, granted_by_user_id
) VALUES
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000401',
   '10000000-0000-0000-0000-000000000102',
   '10000000-0000-0000-0000-000000000101'),
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000402',
   '10000000-0000-0000-0000-000000000103',
   '10000000-0000-0000-0000-000000000101'),
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000401',
   '10000000-0000-0000-0000-000000000104',
   '10000000-0000-0000-0000-000000000101'),
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000401',
   '10000000-0000-0000-0000-000000000106',
   '10000000-0000-0000-0000-000000000101');

INSERT INTO public.service_categories (id, account_id, slug, name) VALUES
  ('45000000-0000-0000-0000-000000000451',
   '30000000-0000-0000-0000-000000000301', 'periodic_service', 'Periodic Service');

INSERT INTO public.contacts (id, user_id, account_id, phone, name) VALUES
  ('50000000-0000-0000-0000-000000000501',
   '10000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000301', '+910000000001', 'Customer A'),
  ('50000000-0000-0000-0000-000000000502',
   '20000000-0000-0000-0000-000000000201',
   '30000000-0000-0000-0000-000000000302', '+910000000002', 'Customer B'),
  ('50000000-0000-0000-0000-000000000503',
   '10000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000301', '+910000000003', 'Customer A2');

INSERT INTO public.conversations (id, user_id, account_id, contact_id, status) VALUES
  ('55000000-0000-0000-0000-000000000551',
   '10000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000301',
   '50000000-0000-0000-0000-000000000501', 'open'),
  ('55000000-0000-0000-0000-000000000552',
   '20000000-0000-0000-0000-000000000201',
   '30000000-0000-0000-0000-000000000302',
   '50000000-0000-0000-0000-000000000502', 'open');

INSERT INTO public.vehicles (
  id, account_id, contact_id, branch_id, registration_number,
  make, model, variant, fuel_type, odometer_km,
  last_service_date, next_service_due_date, created_by_user_id
) VALUES (
  '60000000-0000-0000-0000-000000000601',
  '30000000-0000-0000-0000-000000000301',
  '50000000-0000-0000-0000-000000000501',
  '40000000-0000-0000-0000-000000000401',
  'MH 12 AB 1234', 'Test Make', 'Test Model', 'Top Variant', 'diesel', 42000,
  '2026-01-01', '2026-07-01',
  '10000000-0000-0000-0000-000000000101'
);

INSERT INTO public.leads (
  id, account_id, contact_id, vehicle_id, branch_id, assigned_user_id,
  created_by_user_id, service_category_id, title, source, channel,
  priority, lead_score, estimated_value
) VALUES
  ('70000000-0000-0000-0000-000000000701',
   '30000000-0000-0000-0000-000000000301',
   '50000000-0000-0000-0000-000000000501',
   '60000000-0000-0000-0000-000000000601',
   '40000000-0000-0000-0000-000000000401',
   '10000000-0000-0000-0000-000000000102',
   '10000000-0000-0000-0000-000000000101',
   '45000000-0000-0000-0000-000000000451',
   'Lead A', 'unknown', 'unknown', 'hot', 85, 15000),
  ('70000000-0000-0000-0000-000000000702',
   '30000000-0000-0000-0000-000000000301',
   '50000000-0000-0000-0000-000000000501',
   NULL, '40000000-0000-0000-0000-000000000402',
   '10000000-0000-0000-0000-000000000103',
   '10000000-0000-0000-0000-000000000101',
   NULL, 'Lead B', 'other', 'phone', 'warm', 50, 8000),
  ('70000000-0000-0000-0000-000000000703',
   '30000000-0000-0000-0000-000000000301',
   '50000000-0000-0000-0000-000000000501',
   NULL, NULL, NULL, '10000000-0000-0000-0000-000000000101',
   NULL, 'Unassigned lead', 'unknown', 'unknown', 'cold', 10, NULL),
  ('70000000-0000-0000-0000-000000000704',
   '30000000-0000-0000-0000-000000000302',
   '50000000-0000-0000-0000-000000000502',
   NULL, '40000000-0000-0000-0000-000000000403',
   NULL, '20000000-0000-0000-0000-000000000201',
   NULL, 'Lead C', 'direct_website', 'website_form', 'warm', 40, NULL);

INSERT INTO public.lead_attributions (
  id, account_id, lead_id, source, channel, source_provider,
  utm_source, utm_medium, gclid, external_event_id, observed_at
) VALUES
  ('80000000-0000-0000-0000-000000000802',
   '30000000-0000-0000-0000-000000000301',
   '70000000-0000-0000-0000-000000000701',
   'google_ads', 'website_form', 'google_ads', 'google', 'cpc', 'test-gclid',
   'event-last', '2026-02-01 09:00:00+00'),
  ('80000000-0000-0000-0000-000000000801',
   '30000000-0000-0000-0000-000000000301',
   '70000000-0000-0000-0000-000000000701',
   'unknown', 'unknown', 'unknown', NULL, NULL, NULL,
   'event-first', '2026-01-01 09:00:00+00');

INSERT INTO public.lead_activities (
  id, account_id, lead_id, contact_id, activity_type, summary
) VALUES
  ('90000000-0000-0000-0000-000000000901',
   '30000000-0000-0000-0000-000000000301',
   '70000000-0000-0000-0000-000000000701',
   '50000000-0000-0000-0000-000000000501', 'note', 'Branch A activity'),
  ('90000000-0000-0000-0000-000000000902',
   '30000000-0000-0000-0000-000000000301',
   '70000000-0000-0000-0000-000000000702',
   '50000000-0000-0000-0000-000000000501', 'note', 'Branch B activity');

INSERT INTO public.follow_up_tasks (
  account_id, branch_id, lead_id, title, due_at
) VALUES
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000401',
   '70000000-0000-0000-0000-000000000701', 'Follow up A', NOW()),
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000402',
   '70000000-0000-0000-0000-000000000702', 'Follow up B', NOW());

INSERT INTO public.appointments (
  account_id, branch_id, lead_id, contact_id, status
) VALUES
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000401',
   '70000000-0000-0000-0000-000000000701',
   '50000000-0000-0000-0000-000000000501', 'requested'),
  ('30000000-0000-0000-0000-000000000301',
   '40000000-0000-0000-0000-000000000402',
   '70000000-0000-0000-0000-000000000702',
   '50000000-0000-0000-0000-000000000501', 'requested');

INSERT INTO public.webhook_events (
  account_id, provider, integration_account_key, external_event_id, event_type
) VALUES (
  '30000000-0000-0000-0000-000000000301', 'meta', 'page-1', 'evt-1', 'leadgen'
);

INSERT INTO public.account_invitations (
  id, account_id, role, token_hash, created_by_user_id, expires_at
) VALUES
  ('a0000000-0000-0000-0000-000000000a01',
   '30000000-0000-0000-0000-000000000301', 'agent', 'hash-empty-invite',
   '10000000-0000-0000-0000-000000000101', NOW() + INTERVAL '1 day'),
  ('a0000000-0000-0000-0000-000000000a02',
   '30000000-0000-0000-0000-000000000301', 'agent', 'hash-data-invite',
   '10000000-0000-0000-0000-000000000101', NOW() + INTERVAL '1 day');

-- 1-4. Attribution order, activity touch & deduplication
SELECT extensions.is(
  (SELECT first_touch_attribution_id::TEXT FROM public.leads
   WHERE id = '70000000-0000-0000-0000-000000000701'),
  '80000000-0000-0000-0000-000000000801',
  'first-touch attribution keeps the earliest observed event'
);
SELECT extensions.is(
  (SELECT last_touch_attribution_id::TEXT FROM public.leads
   WHERE id = '70000000-0000-0000-0000-000000000701'),
  '80000000-0000-0000-0000-000000000802',
  'last-touch attribution follows the latest observed event'
);
SELECT extensions.ok(
  (SELECT last_activity_at IS NOT NULL FROM public.leads
   WHERE id = '70000000-0000-0000-0000-000000000701'),
  'lead_activities updates leads.last_activity_at'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.lead_attributions (
      account_id, lead_id, source_provider, external_event_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '70000000-0000-0000-0000-000000000701',
      'google_ads', 'event-last'
    )$$,
  '23505',
  NULL,
  'duplicate provider attribution events are rejected'
);

-- 5-7. Webhook event dedupe, cross-account contact FK, and branch consistency
SELECT extensions.throws_ok(
  $$INSERT INTO public.webhook_events (
      account_id, provider, integration_account_key, external_event_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301', 'meta', 'page-1', 'evt-1'
    )$$,
  '23505',
  NULL,
  'duplicate webhook_events provider event is rejected'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.leads (account_id, contact_id, branch_id, title)
    VALUES (
      '30000000-0000-0000-0000-000000000301',
      '50000000-0000-0000-0000-000000000502',
      '40000000-0000-0000-0000-000000000401',
      'Cross-account contact'
    )$$,
  '23503',
  NULL,
  'a lead cannot reference a contact from another account'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.appointments (
      account_id, branch_id, lead_id, contact_id, status
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '40000000-0000-0000-0000-000000000402',
      '70000000-0000-0000-0000-000000000701',
      '50000000-0000-0000-0000-000000000501',
      'requested'
    )$$,
  '23514',
  NULL,
  'appointment branch_id must match parent lead branch_id'
);

-- 8-9. Lead conversation links: multiple leads to one conversation allowed, cross-contact blocked
INSERT INTO public.lead_conversations (
  account_id, lead_id, contact_id, conversation_id, is_primary
) VALUES (
  '30000000-0000-0000-0000-000000000301',
  '70000000-0000-0000-0000-000000000701',
  '50000000-0000-0000-0000-000000000501',
  '55000000-0000-0000-0000-000000000551',
  TRUE
);
SELECT extensions.lives_ok(
  $$INSERT INTO public.lead_conversations (
      account_id, lead_id, contact_id, conversation_id, is_primary
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '70000000-0000-0000-0000-000000000702',
      '50000000-0000-0000-0000-000000000501',
      '55000000-0000-0000-0000-000000000551',
      TRUE
    )$$,
  'multiple leads for the same contact can link to the same WhatsApp conversation'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.lead_conversations (
      account_id, lead_id, contact_id, conversation_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '70000000-0000-0000-0000-000000000703',
      '50000000-0000-0000-0000-000000000503',
      '55000000-0000-0000-0000-000000000551'
    )$$,
  '23503',
  NULL,
  'lead_conversations rejects mismatched contact_id'
);

-- ------------------------------------------------------------
-- Agent A (Branch A only) context
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000102', TRUE);

SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.branches), 1,
  'branch agent sees only the assigned branch'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.leads), 1,
  'branch agent sees only assigned-branch leads'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.vehicles), 1,
  'branch agent sees vehicles assigned to the branch'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.lead_attributions), 2,
  'branch agent sees attribution events for visible leads'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.lead_activities), 1,
  'branch agent sees activity only for visible leads'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.follow_up_tasks), 1,
  'branch agent sees follow-ups only for visible leads and branches'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.appointments), 1,
  'branch agent sees appointments only for visible leads and branches'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.webhook_events), 0,
  'agent cannot read admin-only webhook_events'
);

-- Lead lifecycle 11 stages + reason capture + anti-stale reason + lost enforcement
SELECT extensions.throws_ok(
  $$UPDATE public.leads
    SET status = 'bogus_stage'
    WHERE id = '70000000-0000-0000-0000-000000000701'$$,
  '23514',
  NULL,
  'invalid lead status is rejected'
);
SELECT extensions.throws_ok(
  $$UPDATE public.leads
    SET status = 'vehicle_received'
    WHERE id = '70000000-0000-0000-0000-000000000701'$$,
  '22023',
  NULL,
  'disallowed jump from new directly to vehicle_received is rejected'
);
SELECT extensions.throws_ok(
  $$UPDATE public.leads
    SET status = 'converted'
    WHERE id = '70000000-0000-0000-0000-000000000701'$$,
  '42501',
  NULL,
  'ordinary UPDATE cannot bypass conversion RPC to mark lead converted'
);
SELECT extensions.throws_ok(
  $$UPDATE public.leads
    SET status = 'lost'
    WHERE id = '70000000-0000-0000-0000-000000000701'$$,
  '22023',
  NULL,
  'marking a lead lost without a reason is rejected'
);

-- Advance Lead A across lifecycle stages and verify status history + anti-stale reason
UPDATE public.leads SET status = 'contact_attempted', status_change_reason = 'First call no answer' WHERE id = '70000000-0000-0000-0000-000000000701';
UPDATE public.leads SET status = 'contacted' WHERE id = '70000000-0000-0000-0000-000000000701';
SELECT extensions.is(
  (SELECT status_change_reason FROM public.leads WHERE id = '70000000-0000-0000-0000-000000000701'),
  NULL,
  'status_change_reason is cleared after transition so it never leaks'
);
SELECT extensions.is(
  (SELECT reason FROM public.lead_status_history
   WHERE lead_id = '70000000-0000-0000-0000-000000000701' AND new_status = 'contacted'),
  NULL,
  'subsequent transition without reason stores NULL instead of stale previous reason'
);
UPDATE public.leads SET status = 'qualified' WHERE id = '70000000-0000-0000-0000-000000000701';
UPDATE public.leads SET status = 'quotation_shared' WHERE id = '70000000-0000-0000-0000-000000000701';
UPDATE public.leads SET status = 'follow_up_required' WHERE id = '70000000-0000-0000-0000-000000000701';
UPDATE public.leads SET status = 'appointment_booked' WHERE id = '70000000-0000-0000-0000-000000000701';
UPDATE public.leads SET status = 'vehicle_received' WHERE id = '70000000-0000-0000-0000-000000000701';
UPDATE public.leads SET status = 'service_completed' WHERE id = '70000000-0000-0000-0000-000000000701';

-- Lost & reopen test via a separate Branch A lead
WITH lost_lead AS (
  INSERT INTO public.leads (
    account_id, contact_id, branch_id, created_by_user_id, title
  ) VALUES (
    '30000000-0000-0000-0000-000000000301',
    '50000000-0000-0000-0000-000000000501',
    '40000000-0000-0000-0000-000000000401',
    '10000000-0000-0000-0000-000000000102',
    'Lost test lead'
  )
  RETURNING id
)
SELECT set_config('app.test_lost_lead_id', id::TEXT, TRUE) FROM lost_lead;

UPDATE public.leads
SET status = 'lost', lost_reason = 'Customer postponed'
WHERE id = current_setting('app.test_lost_lead_id')::UUID;
SELECT extensions.is(
  (SELECT reason FROM public.lead_status_history
   WHERE lead_id = current_setting('app.test_lost_lead_id')::UUID AND new_status = 'lost'),
  'Customer postponed',
  'lost transition stores lost_reason in lead_status_history'
);
SELECT extensions.throws_ok(
  $$UPDATE public.leads SET status = 'contacted' WHERE id = current_setting('app.test_lost_lead_id')::UUID$$,
  '22023',
  NULL,
  'reopening a lost lead requires an explicit reason'
);

-- Transactional conversion RPC, idempotency, and duplicate-primary protection
SELECT extensions.throws_ok(
  $$INSERT INTO public.lead_conversions (
      account_id, branch_id, lead_id, conversion_type, actual_revenue, recorded_by_user_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '40000000-0000-0000-0000-000000000401',
      '70000000-0000-0000-0000-000000000701',
      'invoice_paid', 12000, '10000000-0000-0000-0000-000000000102'
    )$$,
  '42501',
  NULL,
  'direct INSERT into lead_conversions is blocked for authenticated users'
);

SELECT set_config(
  'app.test_conv_id',
  public.record_lead_conversion(
    '70000000-0000-0000-0000-000000000701',
    'invoice_paid',
    14500.00,
    'INR',
    'INV-001',
    'Paid via UPI',
    'conv-idem-1',
    NULL,
    NOW()
  )::TEXT,
  TRUE
);
SELECT extensions.is(
  public.record_lead_conversion(
    '70000000-0000-0000-0000-000000000701',
    'invoice_paid',
    14500.00,
    'INR',
    'INV-001',
    'Paid via UPI',
    'conv-idem-1',
    NULL,
    NOW()
  )::TEXT,
  current_setting('app.test_conv_id'),
  'replaying record_lead_conversion with same idempotency_key returns existing conversion id'
);
SELECT extensions.is(
  (SELECT status FROM public.leads WHERE id = '70000000-0000-0000-0000-000000000701'),
  'converted',
  'record_lead_conversion atomically transitions lead to converted'
);
SELECT extensions.throws_ok(
  $$SELECT public.record_lead_conversion(
      '70000000-0000-0000-0000-000000000701',
      'invoice_paid',
      15000.00,
      'INR',
      'INV-002',
      'Different payload',
      'conv-idem-2'
    )$$,
  '22023',
  NULL,
  'second conversion attempt on an already-converted lead is rejected'
);
SELECT extensions.throws_ok(
  $$SELECT public.record_lead_conversion(
      '70000000-0000-0000-0000-000000000701',
      'invoice_paid',
      99999.00,
      'INR',
      'INV-001',
      'Conflicting payload',
      'conv-idem-1'
    )$$,
  '23505',
  NULL,
  'reusing conversion idempotency_key with a different amount is rejected'
);

-- Contact immutability & unauthorized writes
SELECT extensions.throws_ok(
  $$UPDATE public.leads
    SET contact_id = '50000000-0000-0000-0000-000000000503'
    WHERE id = '70000000-0000-0000-0000-000000000701'$$,
  '42501',
  NULL,
  'lead contact_id cannot be mutated directly by authenticated user'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.leads (account_id, contact_id, branch_id, title)
    VALUES (
      '30000000-0000-0000-0000-000000000301',
      '50000000-0000-0000-0000-000000000501',
      '40000000-0000-0000-0000-000000000402',
      'Unauthorized branch lead'
    )$$,
  '42501',
  NULL,
  'branch agent cannot create leads in another branch'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.leads (
      account_id, contact_id, branch_id, assigned_user_id,
      created_by_user_id, title
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '50000000-0000-0000-0000-000000000501',
      '40000000-0000-0000-0000-000000000401',
      '10000000-0000-0000-0000-000000000103',
      '10000000-0000-0000-0000-000000000102',
      'Invalid branch assignment'
    )$$,
  '42501',
  NULL,
  'branch agent cannot assign a lead to a user outside that branch'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.leads (
      account_id, contact_id, branch_id, created_by_user_id, title
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '50000000-0000-0000-0000-000000000501',
      '40000000-0000-0000-0000-000000000401',
      '10000000-0000-0000-0000-000000000101',
      'Forged creator'
    )$$,
  '42501',
  NULL,
  'branch agent cannot forge the lead creator'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.profile_branch_access (account_id, branch_id, user_id)
    VALUES (
      '30000000-0000-0000-0000-000000000301',
      '40000000-0000-0000-0000-000000000402',
      '10000000-0000-0000-0000-000000000102'
    )$$,
  '42501',
  NULL,
  'branch agent cannot grant themselves branch access'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.lead_status_history (
      account_id, lead_id, new_status
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '70000000-0000-0000-0000-000000000701',
      'lost'
    )$$,
  '42501',
  NULL,
  'status history cannot be forged directly'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.service_categories (account_id, slug, name)
    VALUES ('30000000-0000-0000-0000-000000000301', 'ac_repair', 'AC Repair')$$,
  '42501',
  NULL,
  'agent cannot insert service categories'
);

-- Customer consents: default unknown, withdrawal requires withdrawn_at, append-only
WITH consent_row AS (
  INSERT INTO public.customer_consents (
    account_id, contact_id, purpose, recorded_by_user_id
  ) VALUES (
    '30000000-0000-0000-0000-000000000301',
    '50000000-0000-0000-0000-000000000501',
    'whatsapp_marketing',
    '10000000-0000-0000-0000-000000000102'
  )
  RETURNING id
)
SELECT set_config('app.test_consent_id', id::TEXT, TRUE) FROM consent_row;

SELECT extensions.is(
  (SELECT status FROM public.customer_consents WHERE id = current_setting('app.test_consent_id')::UUID),
  'unknown',
  'customer_consents defaults status to unknown when evidence is unavailable'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.customer_consents (
      account_id, contact_id, purpose, status, recorded_by_user_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '50000000-0000-0000-0000-000000000501',
      'call_recording', 'withdrawn', '10000000-0000-0000-0000-000000000102'
    )$$,
  '23514',
  NULL,
  'withdrawn consent requires withdrawn_at timestamp'
);
SELECT extensions.throws_ok(
  $$UPDATE public.customer_consents SET status = 'granted'
    WHERE id = current_setting('app.test_consent_id')::UUID$$,
  '42501',
  NULL,
  'customer_consents is append-only (UPDATE denied)'
);
SELECT extensions.throws_ok(
  $$DELETE FROM public.lead_activities
    WHERE id = '90000000-0000-0000-0000-000000000901'$$,
  '42501',
  NULL,
  'lead_activities is append-only (DELETE denied)'
);
SELECT extensions.throws_ok(
  $$DELETE FROM public.leads
    WHERE id = '70000000-0000-0000-0000-000000000701'$$,
  '42501',
  NULL,
  'leads cannot be deleted by authenticated agents'
);

-- ------------------------------------------------------------
-- Viewer A (Branch A only, read-only)
-- ------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000104', TRUE);

SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.leads), 2,
  'viewer can read leads in their assigned branch'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.service_categories), 1,
  'viewer can read service categories'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.leads (account_id, contact_id, branch_id, title)
    VALUES (
      '30000000-0000-0000-0000-000000000301',
      '50000000-0000-0000-0000-000000000501',
      '40000000-0000-0000-0000-000000000401',
      'Viewer cannot create'
    )$$,
  '42501',
  NULL,
  'viewer cannot create leads'
);
UPDATE public.leads SET title = 'Viewer mutation'
WHERE id = '70000000-0000-0000-0000-000000000701';
SELECT extensions.is(
  (SELECT title FROM public.leads WHERE id = '70000000-0000-0000-0000-000000000701'),
  'Lead A',
  'viewer UPDATE affects 0 rows under RLS'
);

-- ------------------------------------------------------------
-- Restricted Admin A (Branch A only; cannot expand own access)
-- ------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000106', TRUE);

SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.branches), 1,
  'explicitly restricted admin sees only assigned branch'
);
SELECT extensions.throws_ok(
  $$UPDATE public.profiles SET branch_scope_restricted = FALSE
    WHERE user_id = '10000000-0000-0000-0000-000000000106'$$,
  '42501',
  NULL,
  'restricted admin cannot unset their own branch_scope_restricted flag'
);
SELECT extensions.throws_ok(
  $$INSERT INTO public.profile_branch_access (
      account_id, branch_id, user_id, granted_by_user_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '40000000-0000-0000-0000-000000000402',
      '10000000-0000-0000-0000-000000000106',
      '10000000-0000-0000-0000-000000000106'
    )$$,
  '42501',
  NULL,
  'restricted admin cannot grant themselves access to another branch'
);

-- ------------------------------------------------------------
-- Unrestricted Admin A (all branches in Account A)
-- ------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000105', TRUE);

SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.branches), 2,
  'unrestricted account admin can access every branch in the account'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.leads), 4,
  'unrestricted account admin can access assigned, unassigned and all branch leads'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.webhook_events), 1,
  'account admin can read account webhook_events'
);
SELECT extensions.lives_ok(
  $$INSERT INTO public.profile_branch_access (
      account_id, branch_id, user_id, granted_by_user_id
    ) VALUES (
      '30000000-0000-0000-0000-000000000301',
      '40000000-0000-0000-0000-000000000402',
      '10000000-0000-0000-0000-000000000102',
      '10000000-0000-0000-0000-000000000105'
    )$$,
  'unrestricted account admin can grant branch access'
);
SELECT extensions.lives_ok(
  $$SELECT public.record_lead_conversion_adjustment(
      current_setting('app.test_conv_id')::UUID,
      -500.00,
      'Goodwill discount adjustment',
      'adj-idem-1'
    )$$,
  'unrestricted admin can record an audited conversion adjustment'
);
SELECT extensions.lives_ok(
  $$SELECT public.transfer_lead_branch(
      '70000000-0000-0000-0000-000000000702',
      '40000000-0000-0000-0000-000000000401',
      'Customer requested closer branch'
    )$$,
  'audited transfer_lead_branch moves lead and child tasks/appointments atomically'
);
SELECT extensions.is(
  (SELECT branch_id::TEXT FROM public.appointments
   WHERE lead_id = '70000000-0000-0000-0000-000000000702' LIMIT 1),
  '40000000-0000-0000-0000-000000000401',
  'transfer_lead_branch syncs open appointment branch_id'
);
SELECT extensions.lives_ok(
  $$SELECT public.remove_account_member('10000000-0000-0000-0000-000000000103')$$,
  'unrestricted admin can remove an agent assigned to Phase 1A leads and branch access without FK failure'
);

-- ------------------------------------------------------------
-- Owner A & Owner B cross-account isolation
-- ------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000101', TRUE);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.leads), 4,
  'account owner sees all leads in own account'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000201', TRUE);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.leads), 1,
  'account owner cannot see another account'
);

-- ------------------------------------------------------------
-- Runtime redeem_invitation integrity checks
-- ------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000108', TRUE);
SELECT extensions.throws_ok(
  $$SELECT public.redeem_invitation('hash-data-invite')$$,
  '23505',
  NULL,
  'redeem_invitation refuses to delete starter account that holds Phase 1A branch/CRM data'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000107', TRUE);
SELECT extensions.is(
  public.redeem_invitation('hash-empty-invite')::TEXT,
  '30000000-0000-0000-0000-000000000301',
  'redeem_invitation succeeds for an empty starter account and deletes old empty account'
);

-- ------------------------------------------------------------
-- Phase 1B Visibility, Safe Credential Grants & RPC Hardening
-- ------------------------------------------------------------
RESET ROLE;

INSERT INTO public.contacts (id, user_id, account_id, phone, name) VALUES
  ('50000000-0000-0000-0000-000000000504',
   '10000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000301', '+910000000004', 'Single Branch Customer');

INSERT INTO public.conversations (id, user_id, account_id, contact_id, status) VALUES
  ('55000000-0000-0000-0000-000000000554',
   '10000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000301',
   '50000000-0000-0000-0000-000000000504', 'open');

INSERT INTO public.messages (id, conversation_id, sender_type, content_text) VALUES
  ('56000000-0000-0000-0000-000000000564',
   '55000000-0000-0000-0000-000000000554',
   'customer',
   'Synthetic Branch A message');

INSERT INTO public.leads (
  id, account_id, contact_id, branch_id, assigned_user_id,
  created_by_user_id, title, source, channel
) VALUES (
  '70000000-0000-0000-0000-000000000705',
  '30000000-0000-0000-0000-000000000301',
  '50000000-0000-0000-0000-000000000504',
  '40000000-0000-0000-0000-000000000401',
  '10000000-0000-0000-0000-000000000102',
  '10000000-0000-0000-0000-000000000101',
  'Single Branch Lead', 'google_ads', 'whatsapp'
);

INSERT INTO public.whatsapp_config (
  account_id, user_id, phone_number_id, access_token, verify_token
) VALUES (
  '30000000-0000-0000-0000-000000000301',
  '10000000-0000-0000-0000-000000000101',
  'pn-test-1',
  'enc:v1:synthetic-wa-token',
  'synthetic-verify-token'
)
ON CONFLICT DO NOTHING;

-- Viewer A (Branch A only) visibility checks
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000104', TRUE);

SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.contacts), 2,
  'branch-restricted viewer sees only contacts with enquiries in authorized branch'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.contacts
   WHERE id = '50000000-0000-0000-0000-000000000503'), 0,
  'branch-restricted viewer cannot see orphan account contacts'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.conversations), 1,
  'branch-restricted viewer sees only single-branch conversation and is denied shared multi-branch/unassigned threads'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.messages), 1,
  'branch-restricted viewer sees messages only for single-branch authorized conversation'
);
SELECT extensions.throws_ok(
  $$SELECT public.dashboard_overview(30)$$,
  '42501',
  NULL,
  'branch-restricted user is denied account-wide dashboard_overview RPC'
);

-- Agent A (GUC spoofing blocked + create_lead_bundle atomic transaction)
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000102', TRUE);

SELECT extensions.throws_ok(
  $$SELECT set_config('app.recording_lead_conversion', 'on', TRUE);
    UPDATE public.leads
    SET status = 'converted'
    WHERE id = '70000000-0000-0000-0000-000000000705'$$,
  '42501',
  NULL,
  'spoofing app.recording_lead_conversion session GUC cannot bypass crm_internal.tx_guards'
);

SELECT set_config(
  'app.test_bundle_res',
  public.create_lead_bundle(
    jsonb_build_object(
      'title', 'AC Cooling Issue - Repeat Customer',
      'phone', '+910000000001',
      'branch_id', '40000000-0000-0000-0000-000000000401',
      'service_category_id', '45000000-0000-0000-0000-000000000451',
      'vehicle_registration', 'MH 12 ZZ 9999',
      'vehicle_make', 'BMW',
      'vehicle_model', '320d',
      'source', 'google_ads',
      'channel', 'whatsapp',
      'idempotency_key', 'bundle-idem-1'
    )
  )::TEXT,
  TRUE
);

SELECT extensions.ok(
  (current_setting('app.test_bundle_res')::JSONB->>'created')::BOOLEAN = TRUE
  AND (current_setting('app.test_bundle_res')::JSONB->>'contact_id') = '50000000-0000-0000-0000-000000000501'
  AND (current_setting('app.test_bundle_res')::JSONB->>'vehicle_id') IS NOT NULL,
  'create_lead_bundle atomically reuses deduplicated contact, creates new vehicle and lead'
);

SELECT extensions.ok(
  (public.create_lead_bundle(
    jsonb_build_object(
      'title', 'AC Cooling Issue - Repeat Customer',
      'phone', '+910000000001',
      'branch_id', '40000000-0000-0000-0000-000000000401',
      'idempotency_key', 'bundle-idem-1'
    )
  )->>'lead_id') = (current_setting('app.test_bundle_res')::JSONB->>'lead_id')
  AND (public.create_lead_bundle(
    jsonb_build_object(
      'title', 'AC Cooling Issue - Repeat Customer',
      'phone', '+910000000001',
      'branch_id', '40000000-0000-0000-0000-000000000401',
      'idempotency_key', 'bundle-idem-1'
    )
  )->>'created')::BOOLEAN = FALSE,
  'replaying create_lead_bundle with matching idempotency_key returns existing lead'
);

SELECT extensions.throws_ok(
  $$SELECT public.create_lead_bundle(
      jsonb_build_object(
        'title', 'Conflicting Lead Title',
        'phone', '+910000000001',
        'branch_id', '40000000-0000-0000-0000-000000000401',
        'idempotency_key', 'bundle-idem-1'
      )
    )$$,
  '23505',
  NULL,
  'replaying create_lead_bundle idempotency_key with different payload is rejected'
);

SELECT extensions.throws_ok(
  $$SELECT public.create_lead_bundle(
      jsonb_build_object(
        'title', 'Should Rollback',
        'phone', '+910000000099',
        'branch_id', '40000000-0000-0000-0000-000000000401',
        'vehicle_registration', 'MH 12 AB 1234',
        'idempotency_key', 'bundle-idem-rollback'
      )
    )$$,
  '23505',
  NULL,
  'create_lead_bundle rejects vehicle owned by another customer and rolls back contact'
);

-- Admin transfers Single Branch Lead to Branch B -> Viewer A loses contact & conversation visibility
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000105', TRUE);
SELECT public.transfer_lead_branch(
  '70000000-0000-0000-0000-000000000705',
  '40000000-0000-0000-0000-000000000402',
  'Transferred out of Viewer A branch'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000104', TRUE);

SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.contacts
   WHERE id = '50000000-0000-0000-0000-000000000504'), 0,
  'branch transfer out of viewer scope revokes contact visibility'
);
SELECT extensions.is(
  (SELECT count(*)::INTEGER FROM public.conversations) +
  (SELECT count(*)::INTEGER FROM public.messages), 0,
  'branch transfer out of viewer scope revokes conversation and message visibility'
);

-- Owner A checks dashboard_overview and safe credential indicators
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000101', TRUE);

SELECT extensions.lives_ok(
  $$SELECT public.dashboard_overview(30)$$,
  'unrestricted owner can execute dashboard_overview RPC'
);
SELECT extensions.ok(
  (SELECT has_access_token AND has_verify_token
   FROM public.whatsapp_config
   WHERE account_id = '30000000-0000-0000-0000-000000000301'),
  'owner can read safe credential indicator columns on whatsapp_config'
);

-- Sensitive column privilege checks
RESET ROLE;
SELECT extensions.ok(
  NOT has_column_privilege('authenticated', 'public.whatsapp_config', 'access_token', 'SELECT')
  AND NOT has_column_privilege('authenticated', 'public.whatsapp_config', 'verify_token', 'SELECT')
  AND NOT has_column_privilege('authenticated', 'public.ai_configs', 'api_key', 'SELECT')
  AND NOT has_column_privilege('authenticated', 'public.ai_configs', 'embeddings_api_key', 'SELECT')
  AND NOT has_column_privilege('authenticated', 'public.webhook_endpoints', 'secret', 'SELECT')
  AND NOT has_column_privilege('authenticated', 'public.api_keys', 'key_hash', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'crm_internal.tx_guards', 'SELECT,INSERT,UPDATE,DELETE')
  AND has_column_privilege('authenticated', 'public.whatsapp_config', 'has_access_token', 'SELECT'),
  'sensitive credential columns and crm_internal.tx_guards are revoked from authenticated'
);

-- ------------------------------------------------------------
-- Function EXECUTE privileges
-- ------------------------------------------------------------
RESET ROLE;
SELECT extensions.ok(
  NOT has_function_privilege(
    'anon',
    'public.is_account_branch_member(uuid,uuid,public.account_role_enum)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'anon',
    'public.record_lead_conversion(uuid,text,numeric,character,text,text,text,text,timestamptz)',
    'EXECUTE'
  )
  AND has_function_privilege(
    'service_role',
    'public.is_account_branch_member(uuid,uuid,public.account_role_enum)',
    'EXECUTE'
  ),
  'Phase 1A security functions block anon and allow authorized callers'
);

SELECT * FROM extensions.finish();
ROLLBACK;
