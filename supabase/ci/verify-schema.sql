-- Post-migration assertions for the CI job in
-- `.github/workflows/migrations.yml`.
--
-- `supabase db reset` already fails on any statement Postgres rejects,
-- so this is not only about syntax. Assert that required schema objects
-- and security boundaries exist after replay.
--
-- Keep this focused on schema/security invariants that can otherwise
-- silently regress; detailed behavior belongs in the pgTAP suite.
DO $$
BEGIN
  -- The core tables, from 001.
  IF to_regclass('public.messages') IS NULL THEN
    RAISE EXCEPTION 'public.messages is missing — migrations did not apply';
  END IF;
  IF to_regclass('public.whatsapp_config') IS NULL THEN
    RAISE EXCEPTION 'public.whatsapp_config is missing — migrations did not apply';
  END IF;

  -- Supabase provides the storage schema; migrations 016/020/023 write
  -- to it. If it is absent the bucket migrations silently accomplish
  -- nothing, which is precisely the case a plain "no errors" run hides.
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION
      'storage.buckets is missing — the storage schema was not available when the bucket migrations ran';
  END IF;

  -- Buckets are UPSERTed, so their absence means the INSERT never ran.
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'chat-media') THEN
    RAISE EXCEPTION 'the chat-media bucket row was not created (migration 023)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'flow-media') THEN
    RAISE EXCEPTION 'the flow-media bucket row was not created (migration 016)';
  END IF;

  -- Account scoping (017) is load-bearing for every RLS policy.
  IF to_regclass('public.accounts') IS NULL THEN
    RAISE EXCEPTION 'public.accounts is missing — migration 017 did not apply';
  END IF;

  -- The BSUID index (040) is the only thing stopping a username-only
  -- WhatsApp sender from forking a new contact per inbound message. A
  -- typo in its name would apply cleanly and guarantee nothing.
  IF to_regclass('public.idx_contacts_account_wa_user_id') IS NULL THEN
    RAISE EXCEPTION
      'idx_contacts_account_wa_user_id is missing — migration 040 did not apply';
  END IF;

  -- 041 repairs create_broadcast_with_recipients, which 037/038 shipped
  -- with an ambiguous bare `RETURNING id, contact_id` (SQLSTATE 42702 on
  -- first call — plpgsql resolves names at execution, not CREATE, so a
  -- plain replay can't catch it). Assert the qualified form is what's
  -- actually installed.
  IF pg_get_functiondef(
       'public.create_broadcast_with_recipients(uuid,uuid,text,text,text,integer,uuid[],jsonb)'::regprocedure
     ) NOT LIKE '%RETURNING id, broadcast_recipients.contact_id%' THEN
    RAISE EXCEPTION
      'create_broadcast_with_recipients still has the ambiguous RETURNING — migration 041 did not apply';
  END IF;

  IF to_regprocedure(
       'public.create_broadcast_with_recipients(uuid,uuid,text,text,text,integer,uuid[],jsonb[])'
     ) IS NOT NULL THEN
    RAISE EXCEPTION
      'the JSONB[] overload of create_broadcast_with_recipients still exists — migration 049 did not apply';
  END IF;

  -- The failure-reason columns (042) are only ever written by the
  -- status webhook, which uses an untyped update — a missing column
  -- there is a runtime PostgREST error on every failed send, not a
  -- compile error.
  IF (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages'
      AND column_name IN ('error_code', 'error_title', 'error_details')
  ) <> 3 THEN
    RAISE EXCEPTION
      'messages.error_code/error_title/error_details are missing — migration 042 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd IN ('SELECT', 'ALL')
      AND (roles && ARRAY['public', 'anon']::name[])
      AND (qual LIKE '%avatars%' OR qual LIKE '%flow-media%' OR qual LIKE '%chat-media%')
  ) THEN
    RAISE EXCEPTION
      'a storage SELECT policy on avatars/flow-media/chat-media still applies to anon — migration 043 did not apply';
  END IF;
  IF (
    SELECT COUNT(*) FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd = 'SELECT'
      AND roles = ARRAY['authenticated']::name[]
      AND policyname IN (
        'Users can read their own avatar',
        'Members can read flow media',
        'Members can read chat media'
      )
  ) <> 3 THEN
    RAISE EXCEPTION
      'the scoped storage SELECT policies are missing — migration 043 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'public._bcast_bump(uuid,text,integer)',
      'public.recompute_broadcast_counts(uuid)',
      'public.claim_ai_reply_slot(uuid,integer)',
      'public.record_webhook_failure(uuid,integer)',
      'public.merge_duplicate_contacts()',
      'public.merge_duplicate_conversations()'
    ]::regprocedure[]) AS f(fn)
    WHERE has_function_privilege('anon', f.fn, 'EXECUTE')
       OR has_function_privilege('authenticated', f.fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', f.fn, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION
      'an internal SECURITY DEFINER function is still executable by anon/authenticated — migration 044 did not apply';
  END IF;

  -- 045 widens the automation_pending_executions status CHECK. It is a
  -- DROP + ADD by name, so a wrong constraint name would leave the old
  -- CHECK in place and every "wait for reply" park would be rejected at
  -- runtime, not at migration time.
  IF pg_get_constraintdef(
       (SELECT oid FROM pg_constraint
        WHERE conname = 'automation_pending_executions_status_check')
     ) NOT LIKE '%awaiting_reply%' THEN
    RAISE EXCEPTION
      'automation_pending_executions_status_check does not allow awaiting_reply — migration 045 did not apply';
  END IF;
  IF to_regclass('public.idx_automation_pending_awaiting_reply') IS NULL THEN
    RAISE EXCEPTION
      'idx_automation_pending_awaiting_reply is missing — migration 045 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_default LIKE '%uuid_generate_v%'
  ) THEN
    RAISE EXCEPTION
      'a public column default still calls uuid-ossp; use gen_random_uuid() so a fresh hosted db push does not hit 42883';
  END IF;

  IF to_regprocedure('public.dashboard_overview(integer,text)') IS NULL THEN
    RAISE EXCEPTION 'public.dashboard_overview(integer, text) is missing — migration 059 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'messages_track_conversation_times') THEN
    RAISE EXCEPTION 'messages_track_conversation_times trigger is missing — migration 059 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'conversations_stamp_closed_at')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'deals_stamp_closed_at') THEN
    RAISE EXCEPTION 'closed_at triggers are missing — migration 059 did not apply';
  END IF;
  IF has_function_privilege('anon', 'public.dashboard_overview(integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute dashboard_overview — migration 059 grants are wrong';
  END IF;

  -- IS MOTORS Phase 1A schema (060-065). Verify tables, security
  -- boundaries, lifecycle constraints and RPCs.
  IF to_regclass('public.branches') IS NULL
     OR to_regclass('public.profile_branch_access') IS NULL
     OR to_regclass('public.service_categories') IS NULL
     OR to_regclass('public.vehicles') IS NULL
     OR to_regclass('public.leads') IS NULL
     OR to_regclass('public.lead_attributions') IS NULL
     OR to_regclass('public.lead_status_history') IS NULL
     OR to_regclass('public.lead_activities') IS NULL
     OR to_regclass('public.lead_conversations') IS NULL
     OR to_regclass('public.follow_up_tasks') IS NULL
     OR to_regclass('public.appointments') IS NULL
     OR to_regclass('public.lead_conversions') IS NULL
     OR to_regclass('public.customer_consents') IS NULL
     OR to_regclass('public.webhook_events') IS NULL THEN
    RAISE EXCEPTION 'one or more IS MOTORS Phase 1A tables are missing';
  END IF;
  IF to_regprocedure(
       'public.is_account_branch_member(uuid,uuid,public.account_role_enum)'
     ) IS NULL
     OR to_regprocedure('public.is_unrestricted_account_admin(uuid)') IS NULL
     OR to_regprocedure('public.can_access_contact(uuid,uuid)') IS NULL
     OR to_regprocedure('public.can_access_conversation(uuid,uuid)') IS NULL
     OR to_regprocedure('public.create_lead_bundle(jsonb)') IS NULL
     OR to_regprocedure('public.transfer_lead_branch(uuid,uuid,text,uuid)') IS NULL
     OR to_regprocedure(
       'public.record_lead_conversion(uuid,text,numeric,character,text,text,text,text,timestamptz)'
     ) IS NULL
     OR to_regprocedure(
       'public.record_lead_conversion_adjustment(uuid,numeric,text,text)'
     ) IS NULL THEN
    RAISE EXCEPTION 'one or more IS MOTORS Phase 1A/1B functions are missing';
  END IF;
  IF to_regclass('crm_internal.tx_guards') IS NULL THEN
    RAISE EXCEPTION 'crm_internal.tx_guards is missing — migration 068 did not apply';
  END IF;
  IF has_column_privilege('authenticated', 'public.whatsapp_config', 'access_token', 'SELECT')
     OR has_column_privilege('authenticated', 'public.whatsapp_config', 'verify_token', 'SELECT')
     OR has_column_privilege('authenticated', 'public.ai_configs', 'api_key', 'SELECT')
     OR has_column_privilege('authenticated', 'public.ai_configs', 'embeddings_api_key', 'SELECT')
     OR has_column_privilege('authenticated', 'public.webhook_endpoints', 'secret', 'SELECT')
     OR has_column_privilege('authenticated', 'public.api_keys', 'key_hash', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated role can still SELECT sensitive secret/hash columns — migration 067 did not apply';
  END IF;
  IF has_function_privilege(
       'anon',
       'public.is_account_branch_member(uuid,uuid,public.account_role_enum)',
       'EXECUTE'
     )
     OR has_function_privilege(
       'anon',
       'public.record_lead_conversion(uuid,text,numeric,character,text,text,text,text,timestamptz)',
       'EXECUTE'
     )
     OR NOT has_function_privilege(
       'authenticated',
       'public.is_account_branch_member(uuid,uuid,public.account_role_enum)',
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'IS MOTORS Phase 1A EXECUTE grants are incorrect';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'public.branches',
      'public.profile_branch_access',
      'public.service_categories',
      'public.vehicles',
      'public.leads',
      'public.lead_attributions',
      'public.lead_status_history',
      'public.lead_activities',
      'public.lead_conversations',
      'public.follow_up_tasks',
      'public.appointments',
      'public.lead_conversions',
      'public.customer_consents',
      'public.webhook_events'
    ]::regclass[]) AS t(table_oid)
    WHERE NOT (
      SELECT c.relrowsecurity
      FROM pg_class c
      WHERE c.oid = t.table_oid
    )
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on every IS MOTORS Phase 1A table';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'leads'
      AND policyname = 'leads_select'
      AND qual LIKE '%is_account_branch_member%'
  ) THEN
    RAISE EXCEPTION 'branch-scoped lead SELECT policy is missing';
  END IF;
  IF pg_get_constraintdef(
       (SELECT oid FROM pg_constraint WHERE conname = 'leads_status_check')
     ) NOT LIKE '%quotation_shared%'
     OR pg_get_constraintdef(
       (SELECT oid FROM pg_constraint WHERE conname = 'leads_status_check')
     ) NOT LIKE '%vehicle_received%' THEN
    RAISE EXCEPTION 'leads_status_check does not reflect the 11-stage lifecycle — migration 064 did not apply';
  END IF;
  IF to_regclass('public.idx_leads_external_identity') IS NULL
     OR to_regclass('public.idx_lead_attributions_external_event') IS NULL
     OR to_regclass('public.idx_lead_conversions_idempotency') IS NULL
     OR to_regclass('public.idx_lead_conversions_one_primary_per_lead') IS NULL
     OR to_regclass('public.idx_webhook_events_provider_identity') IS NULL THEN
    RAISE EXCEPTION 'one or more IS MOTORS idempotency indexes are missing';
  END IF;
  IF has_table_privilege('authenticated', 'public.lead_conversions', 'INSERT')
     OR has_table_privilege('authenticated', 'public.webhook_events', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated role must not have direct INSERT on lead_conversions or webhook_events';
  END IF;
  IF pg_get_functiondef('public.redeem_invitation(text)'::regprocedure)
       NOT LIKE '%FROM public.webhook_events WHERE account_id = v_old_account_id%' THEN
    RAISE EXCEPTION
      'redeem_invitation does not protect Phase 1A CRM data — migration 065 did not apply';
  END IF;

  RAISE NOTICE 'schema verification passed';
END
$$;

-- Two things this file has already been burned by, both verified in CI
-- rather than assumed:
--
-- 1. It must contain EXACTLY ONE statement. `supabase db query --file`
--    sends the whole file as a prepared statement, and a second
--    top-level statement fails with the distinctly unhelpful "cannot
--    insert multiple commands into a prepared statement" (commit
--    f91a6c8). Add assertions INSIDE the DO block above; do not append
--    a second one.
--
-- 2. A RAISE in here really does fail the job. A deliberately false
--    assertion (commit 42c7db0, run 31579334056) surfaced as
--    `failed to execute query: error: ...` and exited 1. This is not a
--    decorative green tick.
