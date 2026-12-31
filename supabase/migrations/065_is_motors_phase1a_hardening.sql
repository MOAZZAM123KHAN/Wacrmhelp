-- IS MOTORS Phase 1A database security hardening.
-- Implements:
--   * D-03 admin branch restriction flag & unrestricted admin enforcement
--   * Lead contact immutability guard
--   * 11-stage lead transition state machine, lost reason requirement & anti-stale reason guard
--   * Branch consistency across leads, tasks, appointments & conversions + audited transfer RPC
--   * Transactional conversion & adjustment RPCs with concurrency locking & idempotency
--   * Updated remove_account_member & redeem_invitation integrity guards

-- ------------------------------------------------------------
-- 1. D-03 Admin branch restriction support
-- ------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS branch_scope_restricted BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.enforce_profile_privilege_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION
      'profiles are created by the signup trigger; they cannot be inserted directly'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.account_role IS DISTINCT FROM OLD.account_role
     OR NEW.account_id IS DISTINCT FROM OLD.account_id
     OR NEW.branch_scope_restricted IS DISTINCT FROM OLD.branch_scope_restricted
  THEN
    RAISE EXCEPTION
      'account_role, account_id, and branch_scope_restricted cannot be changed directly; use the account member/invitation RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_profile_privilege_columns() OWNER TO postgres;

DROP TRIGGER IF EXISTS enforce_profile_privilege_columns ON public.profiles;
CREATE TRIGGER enforce_profile_privilege_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_privilege_columns();

CREATE OR REPLACE FUNCTION public.user_has_account_branch_access(
  target_user_id UUID,
  target_account_id UUID,
  target_branch_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.user_id = target_user_id
      AND p.account_id = target_account_id
      AND (
        p.account_role = 'owner'
        OR (p.account_role = 'admin' AND NOT p.branch_scope_restricted)
      )
  )
  OR (
    target_branch_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profile_branch_access a
      WHERE a.account_id = target_account_id
        AND a.branch_id = target_branch_id
        AND a.user_id = target_user_id
    )
  );
$$;

ALTER FUNCTION public.user_has_account_branch_access(UUID, UUID, UUID)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.user_has_account_branch_access(UUID, UUID, UUID)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_unrestricted_account_admin(
  target_account_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.account_id = target_account_id
      AND (
        p.account_role = 'owner'
        OR (p.account_role = 'admin' AND NOT p.branch_scope_restricted)
      )
  );
$$;

ALTER FUNCTION public.is_unrestricted_account_admin(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_unrestricted_account_admin(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_unrestricted_account_admin(UUID)
  TO authenticated, service_role;

-- Only owner or unrestricted admin can mutate branches or grant branch access.
DROP POLICY IF EXISTS branches_insert ON public.branches;
DROP POLICY IF EXISTS branches_update ON public.branches;
DROP POLICY IF EXISTS branches_delete ON public.branches;
CREATE POLICY branches_insert ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY branches_update ON public.branches
  FOR UPDATE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id))
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY branches_delete ON public.branches
  FOR DELETE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));

DROP POLICY IF EXISTS profile_branch_access_insert ON public.profile_branch_access;
DROP POLICY IF EXISTS profile_branch_access_update ON public.profile_branch_access;
DROP POLICY IF EXISTS profile_branch_access_delete ON public.profile_branch_access;
CREATE POLICY profile_branch_access_insert ON public.profile_branch_access
  FOR INSERT TO authenticated
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY profile_branch_access_update ON public.profile_branch_access
  FOR UPDATE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id))
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY profile_branch_access_delete ON public.profile_branch_access
  FOR DELETE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));

-- ------------------------------------------------------------
-- 2. Lead contact immutability, lifecycle state machine & reason audit
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_lead_contact_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.contact_id IS DISTINCT FROM OLD.contact_id
     AND COALESCE(current_setting('app.allow_lead_contact_reassignment', true), '') <> 'on'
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

DROP TRIGGER IF EXISTS leads_prevent_contact_mutation ON public.leads;
CREATE TRIGGER leads_prevent_contact_mutation
  BEFORE UPDATE OF contact_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.prevent_lead_contact_mutation();

CREATE OR REPLACE FUNCTION public.validate_and_prepare_lead_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason TEXT;
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'converted'
       AND COALESCE(current_setting('app.recording_lead_conversion', true), '') <> 'on'
    THEN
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

    PERFORM set_config('app.lead_status_reason', COALESCE(v_reason, ''), true);
    NEW.status_change_reason := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE path
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    -- Prevent stale status_change_reason from persisting to a future transition.
    NEW.status_change_reason := NULL;
    RETURN NEW;
  END IF;

  IF COALESCE(current_setting('app.allow_lead_status_override', true), '') <> 'on' THEN
    IF NEW.status = 'converted' THEN
      IF COALESCE(current_setting('app.recording_lead_conversion', true), '') <> 'on' THEN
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

  PERFORM set_config('app.lead_status_reason', COALESCE(v_reason, ''), true);
  NEW.status_change_reason := NULL;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_and_prepare_lead_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.validate_and_prepare_lead_status()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS leads_validate_prepare_status ON public.leads;
CREATE TRIGGER leads_validate_prepare_status
  BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.validate_and_prepare_lead_status();

CREATE OR REPLACE FUNCTION public.record_lead_status_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason TEXT := NULLIF(current_setting('app.lead_status_reason', true), '');
BEGIN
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

  PERFORM set_config('app.lead_status_reason', '', true);
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.record_lead_status_history() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_lead_status_history()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.touch_lead_last_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.leads
  SET last_activity_at = GREATEST(COALESCE(last_activity_at, NEW.occurred_at), NEW.occurred_at)
  WHERE account_id = NEW.account_id
    AND id = NEW.lead_id;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.touch_lead_last_activity() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.touch_lead_last_activity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lead_activities_touch_lead ON public.lead_activities;
CREATE TRIGGER lead_activities_touch_lead
  AFTER INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.touch_lead_last_activity();

-- ------------------------------------------------------------
-- 3. Branch consistency & audited branch transfer RPC
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_operation_lead_branch_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead_branch_id UUID;
BEGIN
  IF COALESCE(current_setting('app.lead_branch_transfer', true), '') = 'on' THEN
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

DROP TRIGGER IF EXISTS follow_up_tasks_enforce_lead_branch ON public.follow_up_tasks;
CREATE TRIGGER follow_up_tasks_enforce_lead_branch
  BEFORE INSERT OR UPDATE OF account_id, branch_id, lead_id ON public.follow_up_tasks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_operation_lead_branch_match();

DROP TRIGGER IF EXISTS appointments_enforce_lead_branch ON public.appointments;
CREATE TRIGGER appointments_enforce_lead_branch
  BEFORE INSERT OR UPDATE OF account_id, branch_id, lead_id ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_operation_lead_branch_match();

DROP TRIGGER IF EXISTS lead_conversions_enforce_lead_branch ON public.lead_conversions;
CREATE TRIGGER lead_conversions_enforce_lead_branch
  BEFORE INSERT OR UPDATE OF account_id, branch_id, lead_id ON public.lead_conversions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_operation_lead_branch_match();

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

  IF COALESCE(current_setting('app.lead_branch_transfer', true), '') = 'on' THEN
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

DROP TRIGGER IF EXISTS leads_require_transfer_rpc ON public.leads;
CREATE TRIGGER leads_require_transfer_rpc
  BEFORE UPDATE OF branch_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.enforce_lead_branch_transfer_via_rpc();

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

  PERFORM set_config('app.lead_branch_transfer', 'on', true);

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

  PERFORM set_config('app.lead_branch_transfer', '', true);
  RETURN v_lead.id;
END;
$$;

ALTER FUNCTION public.transfer_lead_branch(UUID, UUID, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_lead_branch(UUID, UUID, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_lead_branch(UUID, UUID, TEXT, UUID)
  TO authenticated;

-- ------------------------------------------------------------
-- 4. Conversion accounting & concurrency-safe RPCs
-- ------------------------------------------------------------
ALTER TABLE public.lead_conversions
  ADD COLUMN IF NOT EXISTS entry_kind TEXT NOT NULL DEFAULT 'primary',
  ADD COLUMN IF NOT EXISTS parent_conversion_id UUID,
  ADD COLUMN IF NOT EXISTS invoice_reference TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE public.lead_conversions
  DROP CONSTRAINT IF EXISTS lead_conversions_actual_revenue_check,
  DROP CONSTRAINT IF EXISTS lead_conversions_entry_kind_check,
  DROP CONSTRAINT IF EXISTS lead_conversions_entry_integrity_check;

ALTER TABLE public.lead_conversions
  ADD CONSTRAINT lead_conversions_account_lead_id_key
    UNIQUE (account_id, lead_id, id),
  ADD CONSTRAINT lead_conversions_entry_kind_check
    CHECK (entry_kind IN ('primary', 'adjustment')),
  ADD CONSTRAINT lead_conversions_parent_fkey
    FOREIGN KEY (account_id, lead_id, parent_conversion_id)
    REFERENCES public.lead_conversions(account_id, lead_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT lead_conversions_entry_integrity_check
    CHECK (
      (entry_kind = 'primary' AND parent_conversion_id IS NULL AND actual_revenue >= 0)
      OR (
        entry_kind = 'adjustment'
        AND parent_conversion_id IS NOT NULL
        AND actual_revenue <> 0
        AND length(btrim(COALESCE(notes, ''))) > 0
      )
    );

CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_conversions_one_primary_per_lead
  ON public.lead_conversions(account_id, lead_id)
  WHERE entry_kind = 'primary';

-- Force all conversion creation through atomic transactional RPCs.
REVOKE INSERT ON TABLE public.lead_conversions FROM authenticated;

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

  PERFORM set_config('app.recording_lead_conversion', 'on', true);
  UPDATE public.leads
  SET status = 'converted',
      status_change_reason = COALESCE(v_clean_notes, 'Conversion recorded')
  WHERE id = v_lead.id;
  PERFORM set_config('app.recording_lead_conversion', '', true);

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

CREATE OR REPLACE FUNCTION public.record_lead_conversion_adjustment(
  p_parent_conversion_id UUID,
  p_adjustment_amount NUMERIC(12, 2),
  p_notes TEXT,
  p_idempotency_key TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_parent public.lead_conversions%ROWTYPE;
  v_existing public.lead_conversions%ROWTYPE;
  v_adjustment_id UUID;
  v_clean_notes TEXT := NULLIF(btrim(p_notes), '');
  v_clean_idem TEXT := NULLIF(btrim(p_idempotency_key), '');
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_adjustment_amount IS NULL OR p_adjustment_amount = 0 THEN
    RAISE EXCEPTION 'adjustment_amount must be non-zero' USING ERRCODE = '22023';
  END IF;

  IF v_clean_notes IS NULL THEN
    RAISE EXCEPTION 'Adjustment notes are required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_parent
  FROM public.lead_conversions
  WHERE id = p_parent_conversion_id
    AND entry_kind = 'primary'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Primary conversion not found' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_account_branch_member(v_parent.account_id, v_parent.branch_id, 'admin') THEN
    RAISE EXCEPTION 'Admin role in branch required to record conversion adjustments'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.lead_conversions
    WHERE account_id = v_parent.account_id
      AND idempotency_key = v_clean_idem;
    IF FOUND THEN
      IF v_existing.parent_conversion_id = v_parent.id
         AND v_existing.entry_kind = 'adjustment'
         AND v_existing.actual_revenue = p_adjustment_amount
      THEN
        RETURN v_existing.id;
      END IF;
      RAISE EXCEPTION 'Idempotency key already used for a different adjustment payload'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  INSERT INTO public.lead_conversions (
    account_id, branch_id, lead_id, entry_kind, parent_conversion_id,
    conversion_type, actual_revenue, currency, notes,
    idempotency_key, converted_at, recorded_by_user_id
  ) VALUES (
    v_parent.account_id, v_parent.branch_id, v_parent.lead_id, 'adjustment', v_parent.id,
    v_parent.conversion_type, p_adjustment_amount, v_parent.currency, v_clean_notes,
    v_clean_idem, NOW(), v_caller_id
  )
  RETURNING id INTO v_adjustment_id;

  INSERT INTO public.lead_activities (
    account_id, lead_id, contact_id, activity_type, summary, created_by_user_id
  )
  SELECT
    v_parent.account_id,
    l.id,
    l.contact_id,
    'system',
    format('Conversion adjustment recorded: %s %s (%s)', v_parent.currency, p_adjustment_amount::TEXT, v_clean_notes),
    v_caller_id
  FROM public.leads l
  WHERE l.account_id = v_parent.account_id
    AND l.id = v_parent.lead_id;

  RETURN v_adjustment_id;
END;
$$;

ALTER FUNCTION public.record_lead_conversion_adjustment(UUID, NUMERIC, TEXT, TEXT)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_lead_conversion_adjustment(UUID, NUMERIC, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_lead_conversion_adjustment(UUID, NUMERIC, TEXT, TEXT)
  TO authenticated;

-- ------------------------------------------------------------
-- 5. Account member removal & invitation merge integrity sync
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_account_member(
  p_user_id UUID
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_account_id UUID;
  v_caller_role account_role_enum;
  v_caller_restricted BOOLEAN;
  v_target_account_id UUID;
  v_target_role account_role_enum;
  v_target_name TEXT;
  v_target_email TEXT;
  v_new_account_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM profiles
  WHERE user_id IN (auth.uid(), p_user_id)
  ORDER BY user_id
  FOR UPDATE;

  SELECT account_id, account_role, branch_scope_restricted
  INTO v_caller_account_id, v_caller_role, v_caller_restricted
  FROM profiles
  WHERE user_id = auth.uid();

  IF v_caller_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no account' USING ERRCODE = '42501';
  END IF;

  IF v_caller_role NOT IN ('owner', 'admin') OR (v_caller_role = 'admin' AND v_caller_restricted) THEN
    RAISE EXCEPTION 'This action requires an unrestricted admin role or higher'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Cannot remove yourself; transfer ownership or leave the account instead'
      USING ERRCODE = '22023';
  END IF;

  SELECT account_id, account_role, full_name, email
  INTO v_target_account_id, v_target_role, v_target_name, v_target_email
  FROM profiles
  WHERE user_id = p_user_id;

  IF v_target_account_id IS NULL THEN
    RAISE EXCEPTION 'Target user not found' USING ERRCODE = '22023';
  END IF;

  IF v_target_account_id <> v_caller_account_id THEN
    RAISE EXCEPTION 'Target user is not a member of your account'
      USING ERRCODE = '42501';
  END IF;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Cannot remove the account owner; transfer ownership first'
      USING ERRCODE = '22023';
  END IF;

  -- Clear branch memberships and composite account-user references before
  -- moving the profile to a fresh personal account.
  DELETE FROM profile_branch_access
  WHERE account_id = v_target_account_id
    AND user_id = p_user_id;

  UPDATE profile_branch_access
  SET granted_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND granted_by_user_id = p_user_id;

  UPDATE vehicles
  SET created_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND created_by_user_id = p_user_id;

  UPDATE leads
  SET assigned_user_id = CASE WHEN assigned_user_id = p_user_id THEN NULL ELSE assigned_user_id END,
      created_by_user_id = CASE WHEN created_by_user_id = p_user_id THEN NULL ELSE created_by_user_id END
  WHERE account_id = v_target_account_id
    AND (assigned_user_id = p_user_id OR created_by_user_id = p_user_id);

  UPDATE lead_status_history
  SET changed_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND changed_by_user_id = p_user_id;

  UPDATE lead_activities
  SET created_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND created_by_user_id = p_user_id;

  UPDATE lead_conversations
  SET linked_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND linked_by_user_id = p_user_id;

  UPDATE follow_up_tasks
  SET assigned_user_id = CASE WHEN assigned_user_id = p_user_id THEN NULL ELSE assigned_user_id END,
      created_by_user_id = CASE WHEN created_by_user_id = p_user_id THEN NULL ELSE created_by_user_id END
  WHERE account_id = v_target_account_id
    AND (assigned_user_id = p_user_id OR created_by_user_id = p_user_id);

  UPDATE appointments
  SET assigned_user_id = CASE WHEN assigned_user_id = p_user_id THEN NULL ELSE assigned_user_id END,
      created_by_user_id = CASE WHEN created_by_user_id = p_user_id THEN NULL ELSE created_by_user_id END
  WHERE account_id = v_target_account_id
    AND (assigned_user_id = p_user_id OR created_by_user_id = p_user_id);

  UPDATE lead_conversions
  SET recorded_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND recorded_by_user_id = p_user_id;

  UPDATE customer_consents
  SET recorded_by_user_id = NULL
  WHERE account_id = v_target_account_id
    AND recorded_by_user_id = p_user_id;

  INSERT INTO accounts (name, owner_user_id)
  VALUES (
    COALESCE(NULLIF(v_target_name, ''), v_target_email, 'My account'),
    p_user_id
  )
  RETURNING id INTO v_new_account_id;

  UPDATE profiles
  SET account_id = v_new_account_id,
      account_role = 'owner',
      branch_scope_restricted = FALSE
  WHERE user_id = p_user_id;

  UPDATE conversations
  SET assigned_agent_id = NULL
  WHERE account_id = v_target_account_id
    AND assigned_agent_id = p_user_id;

  RETURN v_new_account_id;
END;
$$;

ALTER FUNCTION public.remove_account_member(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.remove_account_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_account_member(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv public.account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM public.account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM public.profiles p
  JOIN public.accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.profile_branch_access WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.branches WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.service_categories WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.vehicles WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.leads WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.lead_attributions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.lead_status_history WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.lead_activities WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.lead_conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.follow_up_tasks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.appointments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.lead_conversions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.customer_consents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM public.webhook_events WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role,
      branch_scope_restricted = FALSE
  WHERE user_id = v_caller_id;

  UPDATE public.account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM public.accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
