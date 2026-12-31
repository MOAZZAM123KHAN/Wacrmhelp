-- IS MOTORS Phase 1A follow-up fix:
--   * Grant INSERT (account_id) on leads, lead_conversations, and customer_consents
--     for authenticated callers (still guarded by RLS WITH CHECK policies).
--   * Raise SQLSTATE 23514 for unknown lead statuses before evaluating transitions.

GRANT INSERT (account_id) ON TABLE public.leads TO authenticated;
GRANT INSERT (account_id) ON TABLE public.lead_conversations TO authenticated;
GRANT INSERT (account_id) ON TABLE public.customer_consents TO authenticated;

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
  IF NEW.status IS NULL OR NEW.status NOT IN (
    'new', 'contact_attempted', 'contacted', 'qualified',
    'quotation_shared', 'follow_up_required', 'appointment_booked',
    'vehicle_received', 'service_completed', 'converted', 'lost'
  ) THEN
    RAISE EXCEPTION 'Invalid lead status: %', COALESCE(NEW.status, 'NULL')
      USING ERRCODE = '23514';
  END IF;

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

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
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
