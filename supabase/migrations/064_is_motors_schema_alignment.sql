-- IS MOTORS Phase 1A schema alignment.
-- Preserves 060-063 and completes:
--   * branch operational fields
--   * account-scoped service_categories
--   * full vehicle service attributes
--   * 11-stage lead lifecycle with safe status mapping
--   * lead qualification, complaint, SLA and attribution fields
--   * lead_conversations (preserving 036 one-conversation-per-contact)
--   * customer_consents (auditable, append-only, unknown default)
--   * webhook_events (durable provider event inbox)

-- ------------------------------------------------------------
-- 1. Branch schema completion (D-04)
-- ------------------------------------------------------------
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT 'Pune',
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS operating_hours JSONB,
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_branches_one_default_per_account
  ON public.branches(account_id)
  WHERE is_default = TRUE;

-- ------------------------------------------------------------
-- 2. Service categories catalog (account-scoped)
-- ------------------------------------------------------------
CREATE TABLE public.service_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT service_categories_account_slug_key UNIQUE (account_id, slug),
  CONSTRAINT service_categories_account_id_key UNIQUE (account_id, id)
);

CREATE INDEX idx_service_categories_account_active
  ON public.service_categories(account_id, is_active, sort_order, name);

ALTER TABLE public.service_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_categories_select ON public.service_categories
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'viewer'));
CREATE POLICY service_categories_insert ON public.service_categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_account_member(account_id, 'admin'));
CREATE POLICY service_categories_update ON public.service_categories
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));
CREATE POLICY service_categories_delete ON public.service_categories
  FOR DELETE TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

REVOKE ALL ON TABLE public.service_categories FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.service_categories TO authenticated;
GRANT ALL ON TABLE public.service_categories TO service_role;

CREATE TRIGGER service_categories_set_updated_at
  BEFORE UPDATE ON public.service_categories
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ------------------------------------------------------------
-- 3. Vehicle service schema completion
-- ------------------------------------------------------------
ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS variant TEXT,
  ADD COLUMN IF NOT EXISTS fuel_type TEXT,
  ADD COLUMN IF NOT EXISTS odometer_km INTEGER,
  ADD COLUMN IF NOT EXISTS last_service_date DATE,
  ADD COLUMN IF NOT EXISTS next_service_due_date DATE,
  ADD COLUMN IF NOT EXISTS service_history_summary TEXT;

ALTER TABLE public.vehicles
  DROP CONSTRAINT IF EXISTS vehicles_fuel_type_check,
  DROP CONSTRAINT IF EXISTS vehicles_odometer_km_check,
  DROP CONSTRAINT IF EXISTS vehicles_service_dates_check;

ALTER TABLE public.vehicles
  ADD CONSTRAINT vehicles_fuel_type_check
    CHECK (
      fuel_type IS NULL
      OR fuel_type IN ('petrol', 'diesel', 'cng', 'lpg', 'hybrid', 'electric', 'other')
    ),
  ADD CONSTRAINT vehicles_odometer_km_check
    CHECK (odometer_km IS NULL OR odometer_km >= 0),
  ADD CONSTRAINT vehicles_service_dates_check
    CHECK (
      last_service_date IS NULL
      OR next_service_due_date IS NULL
      OR next_service_due_date >= last_service_date
    );

GRANT UPDATE (
  branch_id, registration_number, vin, make, model, model_year,
  variant, fuel_type, odometer_km, last_service_date,
  next_service_due_date, service_history_summary, notes
) ON TABLE public.vehicles TO authenticated;

-- ------------------------------------------------------------
-- 4. Lead lifecycle (11 stages), safe mapping & lead fields
-- ------------------------------------------------------------
ALTER TABLE public.leads
  DROP CONSTRAINT IF EXISTS leads_status_check,
  DROP CONSTRAINT IF EXISTS leads_source_check,
  DROP CONSTRAINT IF EXISTS leads_channel_check;

ALTER TABLE public.lead_attributions
  DROP CONSTRAINT IF EXISTS lead_attributions_source_check,
  DROP CONSTRAINT IF EXISTS lead_attributions_channel_check;

-- Safe mapping of any pre-064 statuses without conflating requested
-- appointments with confirmed bookings.
UPDATE public.leads
SET status = CASE status
  WHEN 'appointment_requested' THEN 'follow_up_required'
  WHEN 'appointment_confirmed' THEN 'appointment_booked'
  WHEN 'in_service' THEN 'vehicle_received'
  ELSE status
END
WHERE status IN ('appointment_requested', 'appointment_confirmed', 'in_service');

-- Safe mapping of pre-064 sources/channels onto the canonical taxonomy.
UPDATE public.leads
SET channel = CASE
      WHEN source = 'meta_instant_form' AND channel = 'unknown' THEN 'meta_instant_form'
      WHEN source = 'click_to_whatsapp' AND channel = 'unknown' THEN 'whatsapp'
      WHEN source = 'manual' AND channel = 'unknown' THEN 'manual_entry'
      WHEN channel = 'website' THEN 'website_form'
      WHEN channel IN ('social', 'google_business_profile') THEN 'unknown'
      ELSE channel
    END,
    source = CASE source
      WHEN 'meta_instant_form' THEN 'meta_ads'
      WHEN 'click_to_whatsapp' THEN 'meta_ads'
      WHEN 'google_maps' THEN 'google_business_profile'
      WHEN 'website' THEN 'direct_website'
      WHEN 'phone' THEN 'other'
      WHEN 'manual' THEN 'other'
      ELSE source
    END
WHERE source IN (
  'meta_instant_form', 'click_to_whatsapp', 'google_maps',
  'website', 'phone', 'manual'
)
OR channel IN ('website', 'social', 'google_business_profile');

UPDATE public.lead_attributions
SET channel = CASE
      WHEN source = 'meta_instant_form' AND channel = 'unknown' THEN 'meta_instant_form'
      WHEN source = 'click_to_whatsapp' AND channel = 'unknown' THEN 'whatsapp'
      WHEN source = 'manual' AND channel = 'unknown' THEN 'manual_entry'
      WHEN channel = 'website' THEN 'website_form'
      WHEN channel IN ('social', 'google_business_profile') THEN 'unknown'
      ELSE channel
    END,
    source = CASE source
      WHEN 'meta_instant_form' THEN 'meta_ads'
      WHEN 'click_to_whatsapp' THEN 'meta_ads'
      WHEN 'google_maps' THEN 'google_business_profile'
      WHEN 'website' THEN 'direct_website'
      WHEN 'phone' THEN 'other'
      WHEN 'manual' THEN 'other'
      ELSE source
    END
WHERE source IN (
  'meta_instant_form', 'click_to_whatsapp', 'google_maps',
  'website', 'phone', 'manual'
)
OR channel IN ('website', 'social', 'google_business_profile');

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS service_category_id UUID,
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'warm',
  ADD COLUMN IF NOT EXISTS lead_score SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS estimated_value NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS estimated_currency CHAR(3) NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS customer_complaint TEXT,
  ADD COLUMN IF NOT EXISTS requested_service TEXT,
  ADD COLUMN IF NOT EXISTS preferred_appointment_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pickup_drop_requested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS lost_reason TEXT,
  ADD COLUMN IF NOT EXISTS status_change_reason TEXT,
  ADD COLUMN IF NOT EXISTS first_contacted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ;

ALTER TABLE public.leads
  ADD CONSTRAINT leads_status_check
    CHECK (status IN (
      'new', 'contact_attempted', 'contacted', 'qualified',
      'quotation_shared', 'follow_up_required', 'appointment_booked',
      'vehicle_received', 'service_completed', 'converted', 'lost'
    )),
  ADD CONSTRAINT leads_source_check
    CHECK (source IN (
      'google_ads', 'meta_ads', 'facebook_ads', 'instagram_ads',
      'google_business_profile', 'organic_search', 'organic_social',
      'direct_website', 'referral', 'walk_in', 'existing_customer',
      'other', 'unknown'
    )),
  ADD CONSTRAINT leads_channel_check
    CHECK (channel IN (
      'whatsapp', 'phone', 'website_form', 'meta_instant_form',
      'facebook_messenger', 'instagram_dm', 'email', 'in_person',
      'manual_entry', 'unknown'
    )),
  ADD CONSTRAINT leads_priority_check
    CHECK (priority IN ('hot', 'warm', 'cold')),
  ADD CONSTRAINT leads_score_check
    CHECK (lead_score BETWEEN 0 AND 100),
  ADD CONSTRAINT leads_estimated_value_check
    CHECK (estimated_value IS NULL OR estimated_value >= 0),
  ADD CONSTRAINT leads_estimated_currency_check
    CHECK (estimated_currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT leads_service_category_account_fkey
    FOREIGN KEY (account_id, service_category_id)
    REFERENCES public.service_categories(account_id, id)
    ON DELETE SET NULL (service_category_id);

CREATE INDEX IF NOT EXISTS idx_leads_account_priority_score
  ON public.leads(account_id, priority, lead_score DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_service_category
  ON public.leads(account_id, service_category_id);

-- Complete attribution evidence columns
ALTER TABLE public.lead_attributions
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS utm_term TEXT,
  ADD COLUMN IF NOT EXISTS utm_content TEXT,
  ADD COLUMN IF NOT EXISTS keyword TEXT,
  ADD COLUMN IF NOT EXISTS ad_set_id TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_clid TEXT;

ALTER TABLE public.lead_attributions
  ADD CONSTRAINT lead_attributions_source_check
    CHECK (source IN (
      'google_ads', 'meta_ads', 'facebook_ads', 'instagram_ads',
      'google_business_profile', 'organic_search', 'organic_social',
      'direct_website', 'referral', 'walk_in', 'existing_customer',
      'other', 'unknown'
    )),
  ADD CONSTRAINT lead_attributions_channel_check
    CHECK (channel IN (
      'whatsapp', 'phone', 'website_form', 'meta_instant_form',
      'facebook_messenger', 'instagram_dm', 'email', 'in_person',
      'manual_entry', 'unknown'
    ));

-- Contact identity is immutable via direct client UPDATE once a lead exists.
REVOKE UPDATE (contact_id) ON TABLE public.leads FROM authenticated;
GRANT INSERT (
  service_category_id, priority, lead_score, estimated_value,
  estimated_currency, customer_complaint, requested_service,
  preferred_appointment_at, pickup_drop_requested, lost_reason,
  status_change_reason
) ON TABLE public.leads TO authenticated;
GRANT UPDATE (
  service_category_id, priority, lead_score, estimated_value,
  estimated_currency, customer_complaint, requested_service,
  preferred_appointment_at, pickup_drop_requested, lost_reason,
  status_change_reason
) ON TABLE public.leads TO authenticated;

-- ------------------------------------------------------------
-- 5. Lead-to-WhatsApp conversation links (preserves 036)
-- ------------------------------------------------------------
CREATE TABLE public.lead_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  linked_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lead_conversations_lead_contact_fkey
    FOREIGN KEY (account_id, lead_id, contact_id)
    REFERENCES public.leads(account_id, id, contact_id) ON DELETE CASCADE,
  CONSTRAINT lead_conversations_conversation_contact_fkey
    FOREIGN KEY (account_id, conversation_id, contact_id)
    REFERENCES public.conversations(account_id, id, contact_id) ON DELETE CASCADE,
  CONSTRAINT lead_conversations_actor_account_fkey
    FOREIGN KEY (account_id, linked_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL,
  CONSTRAINT lead_conversations_account_lead_conv_key
    UNIQUE (account_id, lead_id, conversation_id)
);

CREATE UNIQUE INDEX idx_lead_conversations_one_primary_per_lead
  ON public.lead_conversations(account_id, lead_id)
  WHERE is_primary = TRUE;
CREATE INDEX idx_lead_conversations_conversation
  ON public.lead_conversations(account_id, conversation_id, created_at DESC);

ALTER TABLE public.lead_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_conversations_select ON public.lead_conversations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversations.account_id
        AND l.id = lead_conversations.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );
CREATE POLICY lead_conversations_insert ON public.lead_conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    linked_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversations.account_id
        AND l.id = lead_conversations.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );
CREATE POLICY lead_conversations_update ON public.lead_conversations
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversations.account_id
        AND l.id = lead_conversations.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversations.account_id
        AND l.id = lead_conversations.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );
CREATE POLICY lead_conversations_delete ON public.lead_conversations
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversations.account_id
        AND l.id = lead_conversations.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );

REVOKE ALL ON TABLE public.lead_conversations FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.lead_conversations TO authenticated;
GRANT INSERT (
  lead_id, contact_id, conversation_id, is_primary, linked_by_user_id
) ON TABLE public.lead_conversations TO authenticated;
GRANT UPDATE (is_primary) ON TABLE public.lead_conversations TO authenticated;
GRANT ALL ON TABLE public.lead_conversations TO service_role;

-- ------------------------------------------------------------
-- 6. Customer consent audit records (D-08)
-- ------------------------------------------------------------
CREATE TABLE public.customer_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  purpose TEXT NOT NULL
    CHECK (purpose IN (
      'whatsapp_marketing', 'whatsapp_service', 'call_recording',
      'ads_conversion_upload', 'promotional_communication'
    )),
  status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (status IN ('granted', 'withdrawn', 'unknown')),
  source TEXT NOT NULL DEFAULT 'unknown'
    CHECK (length(btrim(source)) > 0),
  evidence_reference TEXT,
  policy_version TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  withdrawn_at TIMESTAMPTZ,
  recorded_by_user_id UUID,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT customer_consents_withdrawal_check
    CHECK (
      (status = 'withdrawn' AND withdrawn_at IS NOT NULL)
      OR (status <> 'withdrawn' AND withdrawn_at IS NULL)
    ),
  CONSTRAINT customer_consents_contact_account_fkey
    FOREIGN KEY (account_id, contact_id)
    REFERENCES public.contacts(account_id, id) ON DELETE CASCADE,
  CONSTRAINT customer_consents_actor_account_fkey
    FOREIGN KEY (account_id, recorded_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL
);

CREATE INDEX idx_customer_consents_contact_purpose
  ON public.customer_consents(account_id, contact_id, purpose, captured_at DESC, created_at DESC);
CREATE UNIQUE INDEX idx_customer_consents_idempotency
  ON public.customer_consents(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.customer_consents ENABLE ROW LEVEL SECURITY;

-- Append-only consent ledger: viewer+ read, agent+ insert, no client update/delete.
CREATE POLICY customer_consents_select ON public.customer_consents
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'viewer'));
CREATE POLICY customer_consents_insert ON public.customer_consents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_member(account_id, 'agent')
    AND recorded_by_user_id = auth.uid()
  );

REVOKE ALL ON TABLE public.customer_consents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.customer_consents TO authenticated;
GRANT INSERT (
  contact_id, purpose, status, source, evidence_reference,
  policy_version, captured_at, withdrawn_at, recorded_by_user_id,
  idempotency_key
) ON TABLE public.customer_consents TO authenticated;
GRANT ALL ON TABLE public.customer_consents TO service_role;

-- ------------------------------------------------------------
-- 7. Durable provider webhook event inbox
-- ------------------------------------------------------------
CREATE TABLE public.webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (length(btrim(provider)) > 0),
  integration_account_key TEXT NOT NULL DEFAULT 'default'
    CHECK (length(btrim(integration_account_key)) > 0),
  external_event_id TEXT NOT NULL CHECK (length(btrim(external_event_id)) > 0),
  event_type TEXT,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processing', 'processed', 'failed', 'ignored')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at TIMESTAMPTZ,
  last_error TEXT,
  payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_webhook_events_provider_identity
  ON public.webhook_events(provider, integration_account_key, external_event_id);
CREATE INDEX idx_webhook_events_account_received
  ON public.webhook_events(account_id, received_at DESC)
  WHERE account_id IS NOT NULL;
CREATE INDEX idx_webhook_events_retry
  ON public.webhook_events(status, next_retry_at)
  WHERE status IN ('received', 'failed');

ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;

-- Service-role writes only; unrestricted/account admins can inspect account-scoped events.
CREATE POLICY webhook_events_select ON public.webhook_events
  FOR SELECT TO authenticated
  USING (
    account_id IS NOT NULL
    AND public.is_account_member(account_id, 'admin')
  );

REVOKE ALL ON TABLE public.webhook_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.webhook_events TO authenticated;
GRANT ALL ON TABLE public.webhook_events TO service_role;

CREATE TRIGGER webhook_events_set_updated_at
  BEFORE UPDATE ON public.webhook_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
