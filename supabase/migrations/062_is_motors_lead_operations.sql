-- IS MOTORS lead timeline, follow-ups, appointments and recorded revenue.
-- Existing WhatsApp conversations/messages remain the source of truth.

CREATE UNIQUE INDEX idx_conversations_account_id
  ON public.conversations(account_id, id);
CREATE UNIQUE INDEX idx_conversations_account_id_contact
  ON public.conversations(account_id, id, contact_id);
CREATE UNIQUE INDEX idx_messages_conversation_id
  ON public.messages(conversation_id, id);

CREATE TABLE public.lead_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  activity_type TEXT NOT NULL
    CHECK (activity_type IN (
      'note', 'call_inbound', 'call_outbound',
      'whatsapp_inbound', 'whatsapp_outbound',
      'email_inbound', 'email_outbound', 'system'
    )),
  summary TEXT,
  conversation_id UUID,
  message_id UUID,
  external_activity_id TEXT,
  idempotency_key TEXT,
  created_by_user_id UUID,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lead_activities_lead_contact_fkey
    FOREIGN KEY (account_id, lead_id, contact_id)
    REFERENCES public.leads(account_id, id, contact_id) ON DELETE CASCADE,
  CONSTRAINT lead_activities_conversation_contact_fkey
    FOREIGN KEY (account_id, conversation_id, contact_id)
    REFERENCES public.conversations(account_id, id, contact_id)
    ON DELETE CASCADE,
  CONSTRAINT lead_activities_message_conversation_fkey
    FOREIGN KEY (conversation_id, message_id)
    REFERENCES public.messages(conversation_id, id) ON DELETE SET NULL (message_id),
  CONSTRAINT lead_activities_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL
);

CREATE INDEX idx_lead_activities_timeline
  ON public.lead_activities(account_id, lead_id, occurred_at DESC, created_at DESC);
CREATE UNIQUE INDEX idx_lead_activities_external_identity
  ON public.lead_activities(account_id, external_activity_id)
  WHERE external_activity_id IS NOT NULL;
CREATE UNIQUE INDEX idx_lead_activities_idempotency
  ON public.lead_activities(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE public.follow_up_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  lead_id UUID NOT NULL,
  assigned_user_id UUID,
  created_by_user_id UUID,
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  notes TEXT,
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'cancelled')),
  completed_at TIMESTAMPTZ,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT follow_up_tasks_branch_account_fkey
    FOREIGN KEY (account_id, branch_id)
    REFERENCES public.branches(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT follow_up_tasks_lead_account_fkey
    FOREIGN KEY (account_id, lead_id)
    REFERENCES public.leads(account_id, id) ON DELETE CASCADE,
  CONSTRAINT follow_up_tasks_assignee_account_fkey
    FOREIGN KEY (account_id, assigned_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL,
  CONSTRAINT follow_up_tasks_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL
);

CREATE INDEX idx_follow_up_tasks_branch_status_due
  ON public.follow_up_tasks(account_id, branch_id, status, due_at);
CREATE INDEX idx_follow_up_tasks_assignee_status_due
  ON public.follow_up_tasks(account_id, assigned_user_id, status, due_at);
CREATE UNIQUE INDEX idx_follow_up_tasks_idempotency
  ON public.follow_up_tasks(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_operations_assignee_branch_access()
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
  IF NEW.assigned_user_id IS NOT NULL
     AND TG_TABLE_NAME IN ('follow_up_tasks', 'appointments')
     AND NOT public.user_has_account_branch_access(
       NEW.assigned_user_id,
       NEW.account_id,
       (
         SELECT l.branch_id
         FROM public.leads l
         WHERE l.account_id = NEW.account_id
           AND l.id = NEW.lead_id
       )
     )
  THEN
    RAISE EXCEPTION 'Assigned user does not have access to the lead branch'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_operations_assignee_branch_access() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.validate_operations_assignee_branch_access()
  FROM PUBLIC, anon, authenticated;

CREATE TABLE public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  lead_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  vehicle_id UUID,
  assigned_user_id UUID,
  created_by_user_id UUID,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scheduled_start_at TIMESTAMPTZ,
  scheduled_end_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN (
      'requested', 'confirmed', 'rescheduled', 'cancelled',
      'completed', 'no_show'
    )),
  pickup_drop_requested BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT appointments_schedule_range_check
    CHECK (
      (scheduled_start_at IS NULL AND scheduled_end_at IS NULL)
      OR (
        scheduled_start_at IS NOT NULL
        AND scheduled_end_at IS NOT NULL
        AND scheduled_end_at > scheduled_start_at
      )
    ),
  CONSTRAINT appointments_branch_account_fkey
    FOREIGN KEY (account_id, branch_id)
    REFERENCES public.branches(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT appointments_lead_contact_fkey
    FOREIGN KEY (account_id, lead_id, contact_id)
    REFERENCES public.leads(account_id, id, contact_id) ON DELETE CASCADE,
  CONSTRAINT appointments_contact_account_fkey
    FOREIGN KEY (account_id, contact_id)
    REFERENCES public.contacts(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT appointments_vehicle_contact_fkey
    FOREIGN KEY (account_id, vehicle_id, contact_id)
    REFERENCES public.vehicles(account_id, id, contact_id) ON DELETE RESTRICT,
  CONSTRAINT appointments_assignee_account_fkey
    FOREIGN KEY (account_id, assigned_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL,
  CONSTRAINT appointments_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL
);

CREATE INDEX idx_appointments_branch_start
  ON public.appointments(account_id, branch_id, scheduled_start_at);
CREATE INDEX idx_appointments_lead_created
  ON public.appointments(account_id, lead_id, created_at DESC);
CREATE INDEX idx_appointments_assignee_start
  ON public.appointments(account_id, assigned_user_id, scheduled_start_at);
CREATE UNIQUE INDEX idx_appointments_idempotency
  ON public.appointments(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE public.lead_conversions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  lead_id UUID NOT NULL,
  conversion_type TEXT NOT NULL
    CHECK (conversion_type IN ('service_completed', 'invoice_paid', 'other')),
  actual_revenue NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (actual_revenue >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR'
    CHECK (currency ~ '^[A-Z]{3}$'),
  external_conversion_id TEXT,
  idempotency_key TEXT,
  converted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recorded_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lead_conversions_branch_account_fkey
    FOREIGN KEY (account_id, branch_id)
    REFERENCES public.branches(account_id, id) ON DELETE RESTRICT,
  CONSTRAINT lead_conversions_lead_account_fkey
    FOREIGN KEY (account_id, lead_id)
    REFERENCES public.leads(account_id, id) ON DELETE CASCADE,
  CONSTRAINT lead_conversions_recorder_account_fkey
    FOREIGN KEY (account_id, recorded_by_user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE SET NULL
);

CREATE INDEX idx_lead_conversions_branch_time
  ON public.lead_conversions(account_id, branch_id, converted_at DESC);
CREATE INDEX idx_lead_conversions_lead_time
  ON public.lead_conversions(account_id, lead_id, converted_at DESC);
CREATE UNIQUE INDEX idx_lead_conversions_external_identity
  ON public.lead_conversions(account_id, external_conversion_id)
  WHERE external_conversion_id IS NOT NULL;
CREATE UNIQUE INDEX idx_lead_conversions_idempotency
  ON public.lead_conversions(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TRIGGER follow_up_tasks_validate_assignee_branch
  BEFORE INSERT OR UPDATE OF account_id, branch_id, assigned_user_id
  ON public.follow_up_tasks
  FOR EACH ROW EXECUTE FUNCTION public.validate_operations_assignee_branch_access();
CREATE TRIGGER appointments_validate_assignee_branch
  BEFORE INSERT OR UPDATE OF account_id, branch_id, assigned_user_id
  ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.validate_operations_assignee_branch_access();

ALTER TABLE public.lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_up_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_conversions ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_activities_select ON public.lead_activities
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_activities.account_id
        AND l.id = lead_activities.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );
CREATE POLICY lead_activities_insert ON public.lead_activities
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by_user_id = auth.uid()
    AND
    EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_activities.account_id
        AND l.id = lead_activities.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );

CREATE POLICY follow_up_tasks_select ON public.follow_up_tasks
  FOR SELECT TO authenticated
  USING (
    public.is_account_branch_member(account_id, branch_id, 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = follow_up_tasks.account_id
        AND l.id = follow_up_tasks.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );
CREATE POLICY follow_up_tasks_insert ON public.follow_up_tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND created_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = follow_up_tasks.account_id
        AND l.id = follow_up_tasks.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );
CREATE POLICY follow_up_tasks_update ON public.follow_up_tasks
  FOR UPDATE TO authenticated
  USING (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = follow_up_tasks.account_id
        AND l.id = follow_up_tasks.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  )
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = follow_up_tasks.account_id
        AND l.id = follow_up_tasks.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );

CREATE POLICY appointments_select ON public.appointments
  FOR SELECT TO authenticated
  USING (
    public.is_account_branch_member(account_id, branch_id, 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = appointments.account_id
        AND l.id = appointments.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );
CREATE POLICY appointments_insert ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND created_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = appointments.account_id
        AND l.id = appointments.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );
CREATE POLICY appointments_update ON public.appointments
  FOR UPDATE TO authenticated
  USING (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = appointments.account_id
        AND l.id = appointments.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  )
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = appointments.account_id
        AND l.id = appointments.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );

CREATE POLICY lead_conversions_select ON public.lead_conversions
  FOR SELECT TO authenticated
  USING (
    public.is_account_branch_member(account_id, branch_id, 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversions.account_id
        AND l.id = lead_conversions.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'viewer')
    )
  );
CREATE POLICY lead_conversions_insert ON public.lead_conversions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_branch_member(account_id, branch_id, 'agent')
    AND recorded_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.account_id = lead_conversions.account_id
        AND l.id = lead_conversions.lead_id
        AND public.is_account_branch_member(l.account_id, l.branch_id, 'agent')
    )
  );

REVOKE ALL ON TABLE public.lead_activities, public.follow_up_tasks,
  public.appointments, public.lead_conversions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.lead_activities TO authenticated;
GRANT SELECT, INSERT ON TABLE public.follow_up_tasks, public.appointments
  TO authenticated;
GRANT UPDATE (
  assigned_user_id, title, notes, due_at, status, completed_at
) ON TABLE public.follow_up_tasks TO authenticated;
GRANT UPDATE (
  assigned_user_id, requested_at, scheduled_start_at, scheduled_end_at,
  status, pickup_drop_requested, notes
) ON TABLE public.appointments TO authenticated;
GRANT SELECT, INSERT ON TABLE public.lead_conversions TO authenticated;
GRANT ALL ON TABLE public.lead_activities, public.follow_up_tasks,
  public.appointments, public.lead_conversions TO service_role;

CREATE TRIGGER follow_up_tasks_set_updated_at
  BEFORE UPDATE ON public.follow_up_tasks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER appointments_set_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
