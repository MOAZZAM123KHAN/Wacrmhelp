-- IS MOTORS Phase 1B RPC security hardening & atomic lead bundle creation:
--   1. Replace spoofable session GUCs (`app.*`) with unforgeable
--      transaction-scoped guards in private schema `crm_internal`.
--   2. Restrict `service_categories` mutations to unrestricted admins.
--   3. Provide `public.create_lead_bundle(JSONB)` for atomic single-transaction
--      contact dedupe/create + vehicle resolve/create + lead + attribution +
--      conversation link + initial note creation.

CREATE SCHEMA IF NOT EXISTS crm_internal;
REVOKE ALL ON SCHEMA crm_internal FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS crm_internal.tx_guards (
  tx_id BIGINT NOT NULL,
  guard_name TEXT NOT NULL,
  payload TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tx_id, guard_name)
);

REVOKE ALL ON TABLE crm_internal.tx_guards FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE crm_internal.tx_guards TO service_role;

-- Tighten service_categories writes to unrestricted admins / owner.
DROP POLICY IF EXISTS service_categories_insert ON public.service_categories;
DROP POLICY IF EXISTS service_categories_update ON public.service_categories;
DROP POLICY IF EXISTS service_categories_delete ON public.service_categories;
CREATE POLICY service_categories_insert ON public.service_categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY service_categories_update ON public.service_categories
  FOR UPDATE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id))
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY service_categories_delete ON public.service_categories
  FOR DELETE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));

-- ------------------------------------------------------------
-- 1. Unforgeable trigger guards backed by crm_internal.tx_guards
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_lead_contact_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.contact_id IS DISTINCT FROM OLD.contact_id
     AND NOT EXISTS (
       SELECT 1 FROM crm_internal.tx_guards g
       WHERE g.tx_id = txid_current()
         AND g.guard_name = 'allow_lead_contact_reassignment'
     )
  THEN
    RAISE EXCEPTION 'Lead contact_id is immutable after creation'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.prevent_lead_contact_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prevent_lead_contact_mutation()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_and_prepare_lead_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason TEXT;
  v_allowed BOOLEAN := FALSE;
  v_recording_conversion BOOLEAN;
  v_override_status BOOLEAN;
BEGIN
  IF NEW.status IS NULL OR NEW.status NOT IN (
    'new', 'contact_attempted', 'contacted', 'qualified',
    'quotation_shared', 'follow_up_required', 'appointment_booked',
    'vehicle_received', 'service_completed', 'converted', 'lost'
  ) THEN
    RAISE EXCEPTION 'Invalid lead status: %', COALESCE(NEW.status, 'NULL')
      USING ERRCODE = '23514';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM crm_internal.tx_guards g
    WHERE g.tx_id = txid_current() AND g.guard_name = 'recording_lead_conversion'
  ) INTO v_recording_conversion;

  SELECT EXISTS (
    SELECT 1 FROM crm_internal.tx_guards g
    WHERE g.tx_id = txid_current() AND g.guard_name = 'allow_lead_status_override'
  ) INTO v_override_status;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'converted' AND NOT v_recording_conversion THEN
      RAISE EXCEPTION 'Leads can only enter converted status via record_lead_conversion'
        USING ERRCODE = '42501';
    END IF;

    v_reason := COALESCE(
      NULLIF(btrim(NEW.status_change_reason), ''),
      CASE WHEN NEW.status = 'lost' THEN NULLIF(btrim(NEW.lost_reason), '') ELSE NULL END
    );

    IF NEW.status = 'lost' AND v_reason IS NULL THEN
      RAISE EXCEPTION 'A lost_reason or status_change_reason is required when creating a lost lead'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.status = 'lost' THEN
      NEW.lost_reason := v_reason;
    ELSE
      NEW.lost_reason := NULL;
    END IF;

    IF NEW.status IN (
      'contacted', 'qualified', 'quotation_shared',
      'appointment_booked', 'vehicle_received', 'service_completed', 'converted'
    ) THEN
      NEW.first_contacted_at := COALESCE(NEW.first_contacted_at, NOW());
    END IF;

    INSERT INTO crm_internal.tx_guards (tx_id, guard_name, payload)
    VALUES (txid_current(), 'lead_status_reason', v_reason)
    ON CONFLICT (tx_id, guard_name)
    DO UPDATE SET payload = EXCLUDED.payload;

    NEW.status_change_reason := NULL;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    NEW.status_change_reason := NULL;
    RETURN NEW;
  END IF;

  IF NOT v_override_status THEN
    IF NEW.status = 'converted' THEN
      IF NOT v_recording_conversion THEN
        RAISE EXCEPTION 'Leads can only transition to converted via record_lead_conversion'
          USING ERRCODE = '42501';
      END IF;
      v_allowed := OLD.status IN (
        'qualified', 'quotation_shared', 'appointment_booked',
        'vehicle_received', 'service_completed'
      );
    ELSE
      v_allowed := CASE OLD.status
        WHEN 'new' THEN NEW.status IN (
          'contact_attempted', 'contacted', 'qualified',
          'quotation_shared', 'follow_up_required', 'appointment_booked', 'lost'
        )
        WHEN 'contact_attempted' THEN NEW.status IN (
          'contacted', 'qualified', 'follow_up_required', 'appointment_booked', 'lost'
        )
        WHEN 'contacted' THEN NEW.status IN (
          'contact_attempted', 'qualified', 'quotation_shared',
          'follow_up_required', 'appointment_booked', 'lost'
        )
        WHEN 'qualified' THEN NEW.status IN (
          'quotation_shared', 'follow_up_required', 'appointment_booked',
          'vehicle_received', 'lost'
        )
        WHEN 'quotation_shared' THEN NEW.status IN (
          'follow_up_required', 'appointment_booked', 'vehicle_received', 'lost'
        )
        WHEN 'follow_up_required' THEN NEW.status IN (
          'contact_attempted', 'contacted', 'qualified',
          'quotation_shared', 'appointment_booked', 'lost'
        )
        WHEN 'appointment_booked' THEN NEW.status IN (
          'follow_up_required', 'vehicle_received', 'lost'
        )
        WHEN 'vehicle_received' THEN NEW.status IN (
          'service_completed', 'lost'
        )
        WHEN 'service_completed' THEN NEW.status IN (
          'lost'
        )
        WHEN 'converted' THEN FALSE
        WHEN 'lost' THEN NEW.status IN (
          'new', 'contact_attempted', 'contacted', 'follow_up_required'
        )
        ELSE FALSE
      END;
    END IF;

    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Invalid lead status transition from % to %', OLD.status, NEW.status
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_reason := NULLIF(btrim(NEW.status_change_reason), '');

  IF NEW.status = 'lost' THEN
    IF v_reason IS NULL AND NEW.lost_reason IS DISTINCT FROM OLD.lost_reason THEN
      v_reason := NULLIF(btrim(NEW.lost_reason), '');
    END IF;
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'A non-empty reason is required when marking a lead as lost'
        USING ERRCODE = '22023';
    END IF;
    NEW.lost_reason := v_reason;
  ELSIF OLD.status = 'lost' THEN
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'A non-empty status_change_reason is required when reopening a lost lead'
        USING ERRCODE = '22023';
    END IF;
    NEW.lost_reason := NULL;
  ELSE
    NEW.lost_reason := NULL;
  END IF;

  IF NEW.status IN (
    'contacted', 'qualified', 'quotation_shared',
    'appointment_booked', 'vehicle_received', 'service_completed', 'converted'
  ) THEN
    NEW.first_contacted_at := COALESCE(OLD.first_contacted_at, NOW());
  END IF;

  INSERT INTO crm_internal.tx_guards (tx_id, guard_name, payload)
  VALUES (txid_current(), 'lead_status_reason', v_reason)
  ON CONFLICT (tx_id, guard_name)
  DO UPDATE SET payload = EXCLUDED.payload;

  NEW.status_change_reason := NULL;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_and_prepare_lead_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.validate_and_prepare_lead_status()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_lead_status_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason TEXT;
BEGIN
  SELECT NULLIF(g.payload, '')
  INTO v_reason
  FROM crm_internal.tx_guards g
  WHERE g.tx_id = txid_current()
    AND g.guard_name = 'lead_status_reason';

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.lead_status_history (
      account_id, lead_id, previous_status, new_status, changed_by_user_id, reason
    ) VALUES (
      NEW.account_id, NEW.id, NULL, NEW.status, auth.uid(), v_reason
    );
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.lead_status_history (
      account_id, lead_id, previous_status, new_status, changed_by_user_id, reason
    ) VALUES (
      NEW.account_id, NEW.id, OLD.status, NEW.status, auth.uid(), v_reason
    );
  END IF;

  DELETE FROM crm_internal.tx_guards
  WHERE tx_id = txid_current()
    AND guard_name = 'lead_status_reason';

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.record_lead_status_history() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_lead_status_history()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_operation_lead_branch_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead_branch_id UUID;
BEGIN
  IF EXISTS (
    SELECT 1 FROM crm_internal.tx_guards g
    WHERE g.tx_id = txid_current() AND g.guard_name = 'lead_branch_transfer'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT l.branch_id
  INTO v_lead_branch_id
  FROM public.leads l
  WHERE l.account_id = NEW.account_id
    AND l.id = NEW.lead_id;

  IF v_lead_branch_id IS NULL OR NEW.branch_id IS DISTINCT FROM v_lead_branch_id THEN
    RAISE EXCEPTION 'Operation branch_id must match the parent lead branch_id'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_operation_lead_branch_match() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_operation_lead_branch_match()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_lead_branch_transfer_via_rpc()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_children BOOLEAN;
BEGIN
  IF NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM crm_internal.tx_guards g
    WHERE g.tx_id = txid_current() AND g.guard_name = 'lead_branch_transfer'
  ) THEN
    RETURN NEW;
  END IF;

  IF OLD.branch_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.follow_up_tasks t WHERE t.account_id = OLD.account_id AND t.lead_id = OLD.id
      UNION ALL
      SELECT 1 FROM public.appointments a WHERE a.account_id = OLD.account_id AND a.lead_id = OLD.id
      UNION ALL
      SELECT 1 FROM public.lead_conversions c WHERE c.account_id = OLD.account_id AND c.lead_id = OLD.id
    ) INTO v_has_children;

    IF v_has_children THEN
      RAISE EXCEPTION 'Use transfer_lead_branch to move a lead with existing tasks, appointments, or conversions'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_lead_branch_transfer_via_rpc() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_lead_branch_transfer_via_rpc()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.transfer_lead_branch(
  p_lead_id UUID,
  p_target_branch_id UUID,
  p_reason TEXT,
  p_new_assignee_user_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_lead public.leads%ROWTYPE;
  v_clean_reason TEXT := NULLIF(btrim(p_reason), '');
  v_next_assignee UUID;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required for branch transfer'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = '22023';
  END IF;

  IF NOT (
    public.is_unrestricted_account_admin(v_lead.account_id)
    OR (
      public.is_account_branch_member(v_lead.account_id, v_lead.branch_id, 'agent')
      AND public.is_account_branch_member(v_lead.account_id, p_target_branch_id, 'agent')
    )
  ) THEN
    RAISE EXCEPTION 'Insufficient permissions to transfer lead to target branch'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.account_id = v_lead.account_id
      AND b.id = p_target_branch_id
  ) THEN
    RAISE EXCEPTION 'Target branch does not belong to this account'
      USING ERRCODE = '23503';
  END IF;

  IF p_new_assignee_user_id IS NOT NULL THEN
    IF NOT public.user_has_account_branch_access(
      p_new_assignee_user_id, v_lead.account_id, p_target_branch_id
    ) THEN
      RAISE EXCEPTION 'Target assignee does not have access to target branch'
        USING ERRCODE = '42501';
    END IF;
    v_next_assignee := p_new_assignee_user_id;
  ELSIF v_lead.assigned_user_id IS NOT NULL
        AND public.user_has_account_branch_access(
          v_lead.assigned_user_id, v_lead.account_id, p_target_branch_id
        ) THEN
    v_next_assignee := v_lead.assigned_user_id;
  ELSE
    v_next_assignee := NULL;
  END IF;

  INSERT INTO crm_internal.tx_guards (tx_id, guard_name)
  VALUES (txid_current(), 'lead_branch_transfer')
  ON CONFLICT (tx_id, guard_name) DO NOTHING;

  UPDATE public.leads
  SET branch_id = p_target_branch_id,
      assigned_user_id = v_next_assignee
  WHERE id = v_lead.id;

  UPDATE public.follow_up_tasks
  SET branch_id = p_target_branch_id,
      assigned_user_id = CASE
        WHEN assigned_user_id IS NOT NULL
             AND public.user_has_account_branch_access(assigned_user_id, account_id, p_target_branch_id)
        THEN assigned_user_id
        ELSE NULL
      END
  WHERE account_id = v_lead.account_id
    AND lead_id = v_lead.id
    AND status = 'pending';

  UPDATE public.appointments
  SET branch_id = p_target_branch_id,
      assigned_user_id = CASE
        WHEN assigned_user_id IS NOT NULL
             AND public.user_has_account_branch_access(assigned_user_id, account_id, p_target_branch_id)
        THEN assigned_user_id
        ELSE NULL
      END
  WHERE account_id = v_lead.account_id
    AND lead_id = v_lead.id
    AND status IN ('requested', 'confirmed', 'rescheduled');

  DELETE FROM crm_internal.tx_guards
  WHERE tx_id = txid_current()
    AND guard_name = 'lead_branch_transfer';

  INSERT INTO public.lead_activities (
    account_id, lead_id, contact_id, activity_type, summary, created_by_user_id
  ) VALUES (
    v_lead.account_id,
    v_lead.id,
    v_lead.contact_id,
    'system',
    format(
      'Branch transferred from %s to %s: %s',
      COALESCE(v_lead.branch_id::TEXT, 'unassigned'),
      p_target_branch_id::TEXT,
      v_clean_reason
    ),
    v_caller_id
  );

  RETURN v_lead.id;
END;
$$;

ALTER FUNCTION public.transfer_lead_branch(UUID, UUID, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_lead_branch(UUID, UUID, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_lead_branch(UUID, UUID, TEXT, UUID)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.record_lead_conversion(
  p_lead_id UUID,
  p_conversion_type TEXT,
  p_actual_revenue NUMERIC(12, 2),
  p_currency CHAR(3) DEFAULT 'INR',
  p_invoice_reference TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_external_conversion_id TEXT DEFAULT NULL,
  p_converted_at TIMESTAMPTZ DEFAULT NOW()
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_lead public.leads%ROWTYPE;
  v_existing public.lead_conversions%ROWTYPE;
  v_conversion_id UUID;
  v_clean_idem TEXT := NULLIF(btrim(p_idempotency_key), '');
  v_clean_ext TEXT := NULLIF(btrim(p_external_conversion_id), '');
  v_clean_notes TEXT := NULLIF(btrim(p_notes), '');
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_actual_revenue IS NULL OR p_actual_revenue < 0 THEN
    RAISE EXCEPTION 'actual_revenue must be non-negative' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = '22023';
  END IF;

  IF v_lead.branch_id IS NULL THEN
    RAISE EXCEPTION 'Lead must be assigned to a branch before recording conversion'
      USING ERRCODE = '23514';
  END IF;

  IF NOT public.is_account_branch_member(v_lead.account_id, v_lead.branch_id, 'agent') THEN
    RAISE EXCEPTION 'Insufficient branch permissions to record conversion'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.lead_conversions
    WHERE account_id = v_lead.account_id
      AND idempotency_key = v_clean_idem;
    IF FOUND THEN
      IF v_existing.lead_id = v_lead.id
         AND v_existing.entry_kind = 'primary'
         AND v_existing.conversion_type = p_conversion_type
         AND v_existing.actual_revenue = p_actual_revenue
         AND v_existing.currency = p_currency
      THEN
        RETURN v_existing.id;
      END IF;
      RAISE EXCEPTION 'Idempotency key already used for a different conversion payload'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  IF v_clean_ext IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.lead_conversions
    WHERE account_id = v_lead.account_id
      AND external_conversion_id = v_clean_ext;
    IF FOUND THEN
      IF v_existing.lead_id = v_lead.id
         AND v_existing.entry_kind = 'primary'
         AND v_existing.conversion_type = p_conversion_type
         AND v_existing.actual_revenue = p_actual_revenue
         AND v_existing.currency = p_currency
      THEN
        RETURN v_existing.id;
      END IF;
      RAISE EXCEPTION 'external_conversion_id already used for a different conversion payload'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  IF v_lead.status NOT IN (
    'qualified', 'quotation_shared', 'appointment_booked',
    'vehicle_received', 'service_completed'
  ) THEN
    RAISE EXCEPTION 'Lead status % cannot be converted directly', v_lead.status
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.lead_conversions (
    account_id, branch_id, lead_id, entry_kind, conversion_type,
    actual_revenue, currency, invoice_reference, notes,
    external_conversion_id, idempotency_key, converted_at, recorded_by_user_id
  ) VALUES (
    v_lead.account_id, v_lead.branch_id, v_lead.id, 'primary', p_conversion_type,
    p_actual_revenue, p_currency, NULLIF(btrim(p_invoice_reference), ''), v_clean_notes,
    v_clean_ext, v_clean_idem, COALESCE(p_converted_at, NOW()), v_caller_id
  )
  RETURNING id INTO v_conversion_id;

  INSERT INTO crm_internal.tx_guards (tx_id, guard_name)
  VALUES (txid_current(), 'recording_lead_conversion')
  ON CONFLICT (tx_id, guard_name) DO NOTHING;

  UPDATE public.leads
  SET status = 'converted',
      status_change_reason = COALESCE(v_clean_notes, 'Conversion recorded')
  WHERE id = v_lead.id;

  DELETE FROM crm_internal.tx_guards
  WHERE tx_id = txid_current()
    AND guard_name = 'recording_lead_conversion';

  INSERT INTO public.lead_activities (
    account_id, lead_id, contact_id, activity_type, summary, created_by_user_id
  ) VALUES (
    v_lead.account_id,
    v_lead.id,
    v_lead.contact_id,
    'system',
    format('Conversion recorded (%s): %s %s', p_conversion_type, p_currency, p_actual_revenue::TEXT),
    v_caller_id
  );

  RETURN v_conversion_id;
END;
$$;

ALTER FUNCTION public.record_lead_conversion(
  UUID, TEXT, NUMERIC, CHAR, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_lead_conversion(
  UUID, TEXT, NUMERIC, CHAR, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_lead_conversion(
  UUID, TEXT, NUMERIC, CHAR, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ
) TO authenticated;

-- ------------------------------------------------------------
-- 2. Atomic lead bundle creation RPC (contact + vehicle + lead + attribution)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_lead_bundle(
  p_payload JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_account_id UUID;
  v_role public.account_role_enum;
  v_restricted BOOLEAN;
  v_idempotency_key TEXT := NULLIF(btrim(p_payload->>'idempotency_key'), '');
  v_existing_lead public.leads%ROWTYPE;
  v_branch_id UUID := NULLIF(btrim(p_payload->>'branch_id'), '')::UUID;
  v_assigned_user_id UUID := NULLIF(btrim(p_payload->>'assigned_user_id'), '')::UUID;
  v_service_category_id UUID := NULLIF(btrim(p_payload->>'service_category_id'), '')::UUID;
  v_service_category_slug TEXT := COALESCE(NULLIF(btrim(p_payload->>'service_category'), ''), 'general');
  v_contact_id UUID := NULLIF(btrim(p_payload->>'contact_id'), '')::UUID;
  v_phone TEXT := NULLIF(btrim(p_payload->>'phone'), '');
  v_phone_norm TEXT := regexp_replace(COALESCE(v_phone, ''), '\D', '', 'g');
  v_contact_name TEXT := NULLIF(btrim(p_payload->>'contact_name'), '');
  v_contact_email TEXT := NULLIF(btrim(p_payload->>'email'), '');
  v_vehicle_id UUID := NULLIF(btrim(p_payload->>'vehicle_id'), '')::UUID;
  v_reg_raw TEXT := NULLIF(btrim(p_payload->>'vehicle_registration'), '');
  v_reg_norm TEXT := upper(regexp_replace(COALESCE(v_reg_raw, ''), '[^A-Za-z0-9]', '', 'g'));
  v_vin_raw TEXT := NULLIF(btrim(p_payload->>'vehicle_vin'), '');
  v_vin_norm TEXT := upper(regexp_replace(COALESCE(v_vin_raw, ''), '[^A-Za-z0-9]', '', 'g'));
  v_existing_vehicle_contact UUID;
  v_title TEXT := NULLIF(btrim(p_payload->>'title'), '');
  v_lead_id UUID;
  v_attribution_id UUID;
  v_conversation_id UUID;
  v_source TEXT := COALESCE(NULLIF(btrim(p_payload->>'source'), ''), 'unknown');
  v_channel TEXT := COALESCE(NULLIF(btrim(p_payload->>'channel'), ''), 'unknown');
  v_notes TEXT := NULLIF(btrim(p_payload->>'internal_notes'), '');
  v_attr JSONB := p_payload->'attribution';
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT p.account_id, p.account_role, p.branch_scope_restricted
  INTO v_account_id, v_role, v_restricted
  FROM public.profiles p
  WHERE p.user_id = v_caller_id;

  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller profile is not linked to an account' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('owner', 'admin', 'agent') THEN
    RAISE EXCEPTION 'Agent role or higher required to create leads' USING ERRCODE = '42501';
  END IF;

  IF v_title IS NULL THEN
    RAISE EXCEPTION 'Lead title is required' USING ERRCODE = '22023';
  END IF;

  IF v_branch_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.account_id = v_account_id AND b.id = v_branch_id
    ) THEN
      RAISE EXCEPTION 'Branch does not belong to this account' USING ERRCODE = '23503';
    END IF;
    IF NOT public.user_has_account_branch_access(v_caller_id, v_account_id, v_branch_id) THEN
      RAISE EXCEPTION 'Caller does not have access to the selected branch' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT public.is_unrestricted_account_admin(v_account_id) THEN
    RAISE EXCEPTION 'Branch selection is required for branch-scoped staff' USING ERRCODE = '42501';
  END IF;

  -- Idempotency check (must reject conflicting payload or unauthorized branch).
  IF v_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing_lead
    FROM public.leads l
    WHERE l.account_id = v_account_id
      AND l.idempotency_key = v_idempotency_key;
    IF FOUND THEN
      IF NOT public.is_account_branch_member(v_account_id, v_existing_lead.branch_id, 'agent') THEN
        RAISE EXCEPTION 'Unauthorized to access existing idempotent lead' USING ERRCODE = '42501';
      END IF;
      IF v_existing_lead.title IS DISTINCT FROM v_title
         OR v_existing_lead.branch_id IS DISTINCT FROM v_branch_id
      THEN
        RAISE EXCEPTION 'Idempotency-Key already used with a different payload'
          USING ERRCODE = '23505';
      END IF;
      RETURN jsonb_build_object(
        'lead_id', v_existing_lead.id,
        'contact_id', v_existing_lead.contact_id,
        'vehicle_id', v_existing_lead.vehicle_id,
        'created', FALSE
      );
    END IF;
  END IF;

  -- 1. Resolve or create customer contact (preserving account-scoped phone dedup).
  IF v_contact_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.account_id = v_account_id AND c.id = v_contact_id
    ) THEN
      RAISE EXCEPTION 'Contact does not belong to this account' USING ERRCODE = '23503';
    END IF;
  ELSE
    IF v_phone_norm = '' THEN
      RAISE EXCEPTION 'Either contact_id or a valid phone number is required' USING ERRCODE = '22023';
    END IF;
    SELECT c.id INTO v_contact_id
    FROM public.contacts c
    WHERE c.account_id = v_account_id
      AND c.phone_normalized = v_phone_norm
    LIMIT 1;

    IF v_contact_id IS NULL THEN
      BEGIN
        INSERT INTO public.contacts (
          user_id, account_id, phone, name, email
        ) VALUES (
          v_caller_id, v_account_id, v_phone, v_contact_name, v_contact_email
        )
        RETURNING id INTO v_contact_id;
      EXCEPTION WHEN unique_violation THEN
        SELECT c.id INTO v_contact_id
        FROM public.contacts c
        WHERE c.account_id = v_account_id
          AND c.phone_normalized = v_phone_norm
        LIMIT 1;
      END;
    ELSE
      UPDATE public.contacts
      SET name = COALESCE(NULLIF(name, ''), v_contact_name),
          email = COALESCE(NULLIF(email, ''), v_contact_email)
      WHERE id = v_contact_id
        AND account_id = v_account_id;
    END IF;
  END IF;

  -- 2. Resolve or create vehicle if provided.
  IF v_vehicle_id IS NOT NULL THEN
    SELECT v.contact_id INTO v_existing_vehicle_contact
    FROM public.vehicles v
    WHERE v.account_id = v_account_id AND v.id = v_vehicle_id;
    IF NOT FOUND OR v_existing_vehicle_contact IS DISTINCT FROM v_contact_id THEN
      RAISE EXCEPTION 'Vehicle does not belong to the selected customer in this account'
        USING ERRCODE = '23503';
    END IF;
  ELSIF v_reg_norm <> '' OR v_vin_norm <> ''
        OR NULLIF(btrim(p_payload->>'vehicle_make'), '') IS NOT NULL
        OR NULLIF(btrim(p_payload->>'vehicle_model'), '') IS NOT NULL
  THEN
    IF v_reg_norm <> '' THEN
      SELECT v.id, v.contact_id INTO v_vehicle_id, v_existing_vehicle_contact
      FROM public.vehicles v
      WHERE v.account_id = v_account_id AND v.registration_normalized = v_reg_norm
      LIMIT 1;
      IF v_vehicle_id IS NOT NULL AND v_existing_vehicle_contact IS DISTINCT FROM v_contact_id THEN
        RAISE EXCEPTION 'Vehicle registration number is already linked to another customer'
          USING ERRCODE = '23505';
      END IF;
    END IF;

    IF v_vehicle_id IS NULL AND v_vin_norm <> '' THEN
      SELECT v.id, v.contact_id INTO v_vehicle_id, v_existing_vehicle_contact
      FROM public.vehicles v
      WHERE v.account_id = v_account_id AND v.vin_normalized = v_vin_norm
      LIMIT 1;
      IF v_vehicle_id IS NOT NULL AND v_existing_vehicle_contact IS DISTINCT FROM v_contact_id THEN
        RAISE EXCEPTION 'Vehicle VIN is already linked to another customer'
          USING ERRCODE = '23505';
      END IF;
    END IF;

    IF v_vehicle_id IS NULL THEN
      INSERT INTO public.vehicles (
        account_id, contact_id, branch_id, registration_number, vin,
        make, model, variant, model_year, fuel_type, odometer_km,
        notes, created_by_user_id
      ) VALUES (
        v_account_id,
        v_contact_id,
        v_branch_id,
        v_reg_raw,
        v_vin_raw,
        NULLIF(btrim(p_payload->>'vehicle_make'), ''),
        NULLIF(btrim(p_payload->>'vehicle_model'), ''),
        NULLIF(btrim(p_payload->>'vehicle_variant'), ''),
        NULLIF(btrim(p_payload->>'vehicle_model_year'), '')::SMALLINT,
        NULLIF(btrim(p_payload->>'vehicle_fuel_type'), ''),
        NULLIF(btrim(p_payload->>'vehicle_odometer_km'), '')::INTEGER,
        NULLIF(btrim(p_payload->>'vehicle_notes'), ''),
        v_caller_id
      )
      RETURNING id INTO v_vehicle_id;
    END IF;
  END IF;

  -- 3. Validate service category if provided.
  IF v_service_category_id IS NOT NULL THEN
    SELECT sc.slug INTO v_service_category_slug
    FROM public.service_categories sc
    WHERE sc.account_id = v_account_id AND sc.id = v_service_category_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Service category does not belong to this account'
        USING ERRCODE = '23503';
    END IF;
  END IF;

  -- 4. Create the distinct service lead.
  INSERT INTO public.leads (
    account_id, contact_id, vehicle_id, branch_id, assigned_user_id,
    created_by_user_id, service_category_id, service_category, title,
    description, customer_complaint, requested_service,
    priority, lead_score, estimated_value, estimated_currency,
    preferred_appointment_at, pickup_drop_requested,
    source, channel, source_provider, idempotency_key
  ) VALUES (
    v_account_id,
    v_contact_id,
    v_vehicle_id,
    v_branch_id,
    v_assigned_user_id,
    v_caller_id,
    v_service_category_id,
    v_service_category_slug,
    v_title,
    NULLIF(btrim(p_payload->>'description'), ''),
    NULLIF(btrim(p_payload->>'customer_complaint'), ''),
    NULLIF(btrim(p_payload->>'requested_service'), ''),
    COALESCE(NULLIF(btrim(p_payload->>'priority'), ''), 'warm'),
    COALESCE(NULLIF(btrim(p_payload->>'lead_score'), '')::SMALLINT, 0),
    NULLIF(btrim(p_payload->>'estimated_value'), '')::NUMERIC(12, 2),
    COALESCE(NULLIF(btrim(p_payload->>'estimated_currency'), ''), 'INR'),
    NULLIF(btrim(p_payload->>'preferred_appointment_at'), '')::TIMESTAMPTZ,
    COALESCE((p_payload->>'pickup_drop_requested')::BOOLEAN, FALSE),
    v_source,
    v_channel,
    NULLIF(btrim(p_payload->>'source_provider'), ''),
    v_idempotency_key
  )
  RETURNING id INTO v_lead_id;

  -- 5. Initial attribution touch (explicit unknown if no evidence supplied).
  IF v_attr IS NOT NULL AND jsonb_typeof(v_attr) = 'object' THEN
    INSERT INTO public.lead_attributions (
      account_id, lead_id, source, channel, source_provider,
      medium, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      keyword, campaign_id, campaign_name, ad_group_id, ad_set_id, ad_id, form_id,
      gclid, wbraid, gbraid, fbclid, ctwa_clid,
      landing_page, referrer, external_event_id, idempotency_key, observed_at
    ) VALUES (
      v_account_id,
      v_lead_id,
      COALESCE(NULLIF(btrim(v_attr->>'source'), ''), v_source),
      COALESCE(NULLIF(btrim(v_attr->>'channel'), ''), v_channel),
      COALESCE(NULLIF(btrim(v_attr->>'source_provider'), ''), 'manual'),
      NULLIF(btrim(v_attr->>'medium'), ''),
      NULLIF(btrim(v_attr->>'utm_source'), ''),
      NULLIF(btrim(v_attr->>'utm_medium'), ''),
      NULLIF(btrim(v_attr->>'utm_campaign'), ''),
      NULLIF(btrim(v_attr->>'utm_term'), ''),
      NULLIF(btrim(v_attr->>'utm_content'), ''),
      NULLIF(btrim(v_attr->>'keyword'), ''),
      NULLIF(btrim(v_attr->>'campaign_id'), ''),
      NULLIF(btrim(v_attr->>'campaign_name'), ''),
      NULLIF(btrim(v_attr->>'ad_group_id'), ''),
      NULLIF(btrim(v_attr->>'ad_set_id'), ''),
      NULLIF(btrim(v_attr->>'ad_id'), ''),
      NULLIF(btrim(v_attr->>'form_id'), ''),
      NULLIF(btrim(v_attr->>'gclid'), ''),
      NULLIF(btrim(v_attr->>'wbraid'), ''),
      NULLIF(btrim(v_attr->>'gbraid'), ''),
      NULLIF(btrim(v_attr->>'fbclid'), ''),
      NULLIF(btrim(v_attr->>'ctwa_clid'), ''),
      NULLIF(btrim(v_attr->>'landing_page'), ''),
      NULLIF(btrim(v_attr->>'referrer'), ''),
      NULLIF(btrim(v_attr->>'external_event_id'), ''),
      NULLIF(btrim(v_attr->>'idempotency_key'), ''),
      COALESCE(NULLIF(btrim(v_attr->>'observed_at'), '')::TIMESTAMPTZ, NOW())
    )
    RETURNING id INTO v_attribution_id;
  ELSE
    INSERT INTO public.lead_attributions (
      account_id, lead_id, source, channel, source_provider
    ) VALUES (
      v_account_id, v_lead_id, v_source, v_channel, 'manual'
    )
    RETURNING id INTO v_attribution_id;
  END IF;

  -- 6. Link existing WhatsApp conversation for this contact if present.
  SELECT c.id INTO v_conversation_id
  FROM public.conversations c
  WHERE c.account_id = v_account_id
    AND c.contact_id = v_contact_id
  ORDER BY c.created_at ASC
  LIMIT 1;

  IF v_conversation_id IS NOT NULL THEN
    INSERT INTO public.lead_conversations (
      account_id, lead_id, contact_id, conversation_id, is_primary, linked_by_user_id
    ) VALUES (
      v_account_id, v_lead_id, v_contact_id, v_conversation_id, TRUE, v_caller_id
    )
    ON CONFLICT (account_id, lead_id, conversation_id) DO NOTHING;
  END IF;

  -- 7. Initial internal note if provided.
  IF v_notes IS NOT NULL THEN
    INSERT INTO public.lead_activities (
      account_id, lead_id, contact_id, activity_type, summary, created_by_user_id
    ) VALUES (
      v_account_id, v_lead_id, v_contact_id, 'note', v_notes, v_caller_id
    );
  END IF;

  RETURN jsonb_build_object(
    'lead_id', v_lead_id,
    'contact_id', v_contact_id,
    'vehicle_id', v_vehicle_id,
    'attribution_id', v_attribution_id,
    'conversation_id', v_conversation_id,
    'created', TRUE
  );
END;
$$;

ALTER FUNCTION public.create_lead_bundle(JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_lead_bundle(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_lead_bundle(JSONB) TO authenticated;
