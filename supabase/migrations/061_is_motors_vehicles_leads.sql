-- IS MOTORS customer vehicles, service leads and attribution evidence.
-- Contacts remain the customer identity; every lead is a distinct enquiry.

CREATE UNIQUE INDEX idx_contacts_account_id
  ON public.contacts(account_id, id);

CREATE TABLE public.vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  branch_id UUID,
  registration_number TEXT,
  registration_normalized TEXT GENERATED ALWAYS AS (
    upper(regexp_replace(coalesce(registration_number, ''), '[^A-Za-z0-9]', '', 'g'))
  ) STORED,
  vin TEXT,
  vin_normalized TEXT GENERATED ALWAYS AS (
    upper(regexp_replace(coalesce(vin, ''), '[^A-Za-z0-9]', '', 'g'))
  ) STORED,
  make TEXT,
  model TEXT,
  model_year SMALLINT CHECK (model_year IS NULL OR model_year BETWEEN 1886 AND 2200),
  notes TEXT,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vehicles_contact_account_fkey
    FOREIGN KEY (account_id, contact_id)
    REFERENCES public.contacts(account_id, id) ON DELETE CASCADE,
  CONSTRAINT vehicles_branch_account_fkey
    FOREIGN KEY (account_id, branch_id)
    REFERENCES public.branches(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT vehicles_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL,
  CONSTRAINT vehicles_account_id_key UNIQUE (account_id, id),
  CONSTRAINT vehicles_account_id_contact_id_key UNIQUE (account_id, id, contact_id)
);

CREATE UNIQUE INDEX idx_vehicles_account_registration
  ON public.vehicles(account_id, registration_normalized)
  WHERE registration_normalized <> '';
CREATE UNIQUE INDEX idx_vehicles_account_vin
  ON public.vehicles(account_id, vin_normalized)
  WHERE vin_normalized <> '';
CREATE INDEX idx_vehicles_contact_created
  ON public.vehicles(account_id, contact_id, created_at DESC);
CREATE INDEX idx_vehicles_branch
  ON public.vehicles(account_id, branch_id);

CREATE TABLE public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  vehicle_id UUID,
  branch_id UUID,
  assigned_user_id UUID,
  created_by_user_id UUID,
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  service_category TEXT NOT NULL DEFAULT 'general',
  description TEXT,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN (
      'new', 'contacted', 'qualified', 'appointment_requested',
      'appointment_confirmed', 'in_service', 'converted', 'lost'
    )),
  source TEXT NOT NULL DEFAULT 'unknown'
    CHECK (source IN (
      'google_ads', 'meta_ads', 'meta_instant_form', 'click_to_whatsapp',
      'google_business_profile', 'google_maps', 'website', 'organic_search',
      'phone', 'referral', 'walk_in', 'manual', 'unknown'
    )),
  channel TEXT NOT NULL DEFAULT 'unknown'
    CHECK (channel IN (
      'whatsapp', 'phone', 'website', 'email', 'in_person', 'social',
      'google_business_profile', 'unknown'
    )),
  source_provider TEXT,
  external_lead_id TEXT,
  idempotency_key TEXT,
  first_touch_attribution_id UUID,
  last_touch_attribution_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT leads_contact_account_fkey
    FOREIGN KEY (account_id, contact_id)
    REFERENCES public.contacts(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT leads_vehicle_contact_fkey
    FOREIGN KEY (account_id, vehicle_id, contact_id)
    REFERENCES public.vehicles(account_id, id, contact_id)
    ON DELETE SET NULL (vehicle_id),
  CONSTRAINT leads_branch_account_fkey
    FOREIGN KEY (account_id, branch_id)
    REFERENCES public.branches(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT leads_assignee_account_fkey
    FOREIGN KEY (account_id, assigned_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL,
  CONSTRAINT leads_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL,
  CONSTRAINT leads_account_id_key UNIQUE (account_id, id),
  CONSTRAINT leads_account_id_contact_id_key UNIQUE (account_id, id, contact_id)
);

CREATE INDEX idx_leads_account_status_created
  ON public.leads(account_id, status, created_at DESC);
CREATE INDEX idx_leads_account_branch_status
  ON public.leads(account_id, branch_id, status, created_at DESC);
CREATE INDEX idx_leads_account_assignee_status
  ON public.leads(account_id, assigned_user_id, status, created_at DESC);
CREATE INDEX idx_leads_contact_created
  ON public.leads(account_id, contact_id, created_at DESC);
CREATE UNIQUE INDEX idx_leads_external_identity
  ON public.leads(account_id, source_provider, external_lead_id)
  WHERE source_provider IS NOT NULL AND external_lead_id IS NOT NULL;
CREATE UNIQUE INDEX idx_leads_idempotency
  ON public.leads(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE public.lead_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL,
  source TEXT NOT NULL DEFAULT 'unknown'
    CHECK (source IN (
      'google_ads', 'meta_ads', 'meta_instant_form', 'click_to_whatsapp',
      'google_business_profile', 'google_maps', 'website', 'organic_search',
      'phone', 'referral', 'walk_in', 'manual', 'unknown'
    )),
  channel TEXT NOT NULL DEFAULT 'unknown'
    CHECK (channel IN (
      'whatsapp', 'phone', 'website', 'email', 'in_person', 'social',
      'google_business_profile', 'unknown'
    )),
  source_provider TEXT NOT NULL DEFAULT 'unknown'
    CHECK (length(btrim(source_provider)) > 0),
  medium TEXT,
  campaign_id TEXT,
  campaign_name TEXT,
  ad_group_id TEXT,
  ad_id TEXT,
  form_id TEXT,
  gclid TEXT,
  wbraid TEXT,
  gbraid TEXT,
  fbclid TEXT,
  landing_page TEXT,
  referrer TEXT,
  external_event_id TEXT,
  idempotency_key TEXT,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lead_attributions_lead_account_fkey
    FOREIGN KEY (account_id, lead_id)
    REFERENCES public.leads(account_id, id) ON DELETE CASCADE,
  CONSTRAINT lead_attributions_account_lead_id_key
    UNIQUE (account_id, lead_id, id)
);

CREATE INDEX idx_lead_attributions_timeline
  ON public.lead_attributions(account_id, lead_id, observed_at, created_at);
CREATE UNIQUE INDEX idx_lead_attributions_external_event
  ON public.lead_attributions(account_id, source_provider, external_event_id)
  WHERE external_event_id IS NOT NULL;
CREATE UNIQUE INDEX idx_lead_attributions_idempotency
  ON public.lead_attributions(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.leads
  ADD CONSTRAINT leads_first_attribution_fkey
    FOREIGN KEY (account_id, id, first_touch_attribution_id)
    REFERENCES public.lead_attributions(account_id, lead_id, id)
    ON DELETE SET NULL (first_touch_attribution_id),
  ADD CONSTRAINT leads_last_attribution_fkey
    FOREIGN KEY (account_id, id, last_touch_attribution_id)
    REFERENCES public.lead_attributions(account_id, lead_id, id)
    ON DELETE SET NULL (last_touch_attribution_id);

CREATE OR REPLACE FUNCTION public.set_lead_attribution_touches()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.leads l
  SET first_touch_attribution_id = CASE
        WHEN l.first_touch_attribution_id IS NULL
          OR NEW.observed_at < (
            SELECT a.observed_at
            FROM public.lead_attributions a
            WHERE a.account_id = l.account_id
              AND a.lead_id = l.id
              AND a.id = l.first_touch_attribution_id
          )
        THEN NEW.id
        ELSE l.first_touch_attribution_id
      END,
      last_touch_attribution_id = CASE
        WHEN l.last_touch_attribution_id IS NULL
          OR NEW.observed_at >= (
            SELECT a.observed_at
            FROM public.lead_attributions a
            WHERE a.account_id = l.account_id
              AND a.lead_id = l.id
              AND a.id = l.last_touch_attribution_id
          )
        THEN NEW.id
        ELSE l.last_touch_attribution_id
      END
  WHERE l.account_id = NEW.account_id
    AND l.id = NEW.lead_id;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_lead_attribution_touches() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_lead_attribution_touches() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER lead_attributions_update_touch_pointers
  AFTER INSERT ON public.lead_attributions
  FOR EACH ROW EXECUTE FUNCTION public.set_lead_attribution_touches();

CREATE TABLE public.lead_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  changed_by_user_id UUID,
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lead_status_history_lead_account_fkey
    FOREIGN KEY (account_id, lead_id)
    REFERENCES public.leads(account_id, id) ON DELETE CASCADE,
  CONSTRAINT lead_status_history_actor_account_fkey
    FOREIGN KEY (account_id, changed_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL
);

CREATE INDEX idx_lead_status_history_timeline
  ON public.lead_status_history(account_id, lead_id, changed_at DESC);

CREATE OR REPLACE FUNCTION public.record_lead_status_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.lead_status_history (
      account_id, lead_id, previous_status, new_status, changed_by_user_id
    ) VALUES (
      NEW.account_id, NEW.id, NULL, NEW.status, auth.uid()
    );
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.lead_status_history (
      account_id, lead_id, previous_status, new_status, changed_by_user_id
    ) VALUES (
      NEW.account_id, NEW.id, OLD.status, NEW.status, auth.uid()
    );
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.record_lead_status_history() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_lead_status_history() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER leads_record_status_history
  AFTER INSERT OR UPDATE OF status ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.record_lead_status_history();

CREATE OR REPLACE FUNCTION public.validate_lead_assignee_branch_access()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.assigned_user_id IS NOT NULL
     AND NOT public.user_has_account_branch_access(
       NEW.assigned_user_id, NEW.account_id, NEW.branch_id
     )
  THEN
    RAISE EXCEPTION 'Assigned user does not have access to the selected branch'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_lead_assignee_branch_access() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.validate_lead_assignee_branch_access()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER leads_validate_assignee_branch
  BEFORE INSERT OR UPDATE OF account_id, branch_id, assigned_user_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.validate_lead_assignee_branch_access();

ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_status_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY vehicles_select ON public.vehicles
  FOR SELECT TO authenticated
  USING (public.is_account_branch_member(account_id, branch_id, 'viewer'));
CREATE POLICY vehicles_insert ON public.vehicles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY vehicles_update ON public.vehicles
  FOR UPDATE TO authenticated
  USING (public.is_account_branch_member(account_id, branch_id, 'agent'))
  WITH CHECK (public.is_account_branch_member(account_id, branch_id, 'agent'));

CREATE POLICY leads_select ON public.leads
  FOR SELECT TO authenticated
  USING (public.is_account_branch_member(account_id, branch_id, 'viewer'));
CREATE POLICY leads_insert ON public.leads
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY leads_update ON public.leads
  FOR UPDATE TO authenticated
  USING (public.is_account_branch_member(account_id, branch_id, 'agent'))
  WITH CHECK (public.is_account_branch_member(account_id, branch_id, 'agent'));

CREATE POLICY lead_attributions_select ON public.lead_attributions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_attributions.account_id
        AND l.id = lead_attributions.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );
CREATE POLICY lead_attributions_insert ON public.lead_attributions
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_attributions.account_id
        AND l.id = lead_attributions.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );

CREATE POLICY lead_status_history_select ON public.lead_status_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_status_history.account_id
        AND l.id = lead_status_history.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );

REVOKE ALL ON TABLE public.vehicles, public.leads, public.lead_attributions,
  public.lead_status_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.vehicles TO authenticated;
GRANT UPDATE (
  branch_id, registration_number, vin, make, model, model_year, notes
) ON TABLE public.vehicles TO authenticated;
GRANT SELECT, INSERT ON TABLE public.lead_attributions TO authenticated;
GRANT SELECT ON TABLE public.lead_status_history TO authenticated;
GRANT SELECT ON TABLE public.leads TO authenticated;
GRANT INSERT (
  contact_id, vehicle_id, branch_id, assigned_user_id, created_by_user_id,
  title, service_category, description, status, source, channel,
  source_provider, external_lead_id, idempotency_key
) ON TABLE public.leads TO authenticated;
GRANT UPDATE (
  contact_id, vehicle_id, branch_id, assigned_user_id, title,
  service_category, description, status, source, channel
) ON TABLE public.leads TO authenticated;
GRANT ALL ON TABLE public.vehicles, public.leads, public.lead_attributions,
  public.lead_status_history TO service_role;

CREATE TRIGGER vehicles_set_updated_at
  BEFORE UPDATE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER leads_set_updated_at
  BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
