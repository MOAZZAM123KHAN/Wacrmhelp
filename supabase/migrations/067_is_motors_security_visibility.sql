-- IS MOTORS Phase 1B pre-exposure security hardening:
--   1. Branch-aware visibility for contacts, conversations, messages,
--      contact_notes, contact_tags, contact_custom_values, message_reactions,
--      and dashboard_overview() when an account has branches configured.
--   2. Sensitive configuration column lockdown on whatsapp_config,
--      webhook_endpoints, ai_configs, and api_keys, with safe boolean
--      metadata columns for UI consumers.

-- ------------------------------------------------------------
-- 1. Branch-aware visibility helper functions
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.account_has_branches(
  target_account_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.branches b
    WHERE b.account_id = target_account_id
  );
$$;

ALTER FUNCTION public.account_has_branches(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.account_has_branches(UUID)
  FROM PUBLIC, anon, authenticated;

-- Contact visibility:
--   * Owner & unrestricted admin: full account access.
--   * Legacy branchless account (0 rows in branches): account-scoped.
--   * Branch-restricted employee in a branch-enabled account: visible iff
--     the contact has at least one lead, vehicle, or appointment in an
--     authorized branch. Unassigned (branch_id IS NULL) leads never grant
--     visibility to restricted employees.
CREATE OR REPLACE FUNCTION public.can_access_contact(
  target_account_id UUID,
  target_contact_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_account_member(target_account_id, 'viewer')
     AND (
       public.is_unrestricted_account_admin(target_account_id)
       OR NOT public.account_has_branches(target_account_id)
       OR EXISTS (
         SELECT 1
         FROM public.leads l
         WHERE l.account_id = target_account_id
           AND l.contact_id = target_contact_id
           AND l.branch_id IS NOT NULL
           AND public.user_has_account_branch_access(auth.uid(), target_account_id, l.branch_id)
       )
       OR EXISTS (
         SELECT 1
         FROM public.vehicles v
         WHERE v.account_id = target_account_id
           AND v.contact_id = target_contact_id
           AND v.branch_id IS NOT NULL
           AND public.user_has_account_branch_access(auth.uid(), target_account_id, v.branch_id)
       )
       OR EXISTS (
         SELECT 1
         FROM public.appointments a
         WHERE a.account_id = target_account_id
           AND a.contact_id = target_contact_id
           AND public.user_has_account_branch_access(auth.uid(), target_account_id, a.branch_id)
       )
     );
$$;

ALTER FUNCTION public.can_access_contact(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_access_contact(UUID, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_contact(UUID, UUID)
  TO authenticated, service_role;

-- Conversation visibility (preserving 036 one-conversation-per-contact):
--   * Owner & unrestricted admin: full account access.
--   * Legacy branchless account: account-scoped.
--   * Branch-restricted employee: ONLY visible when the contact belongs
--     to at least one authorized branch AND has NO unassigned leads or
--     leads/vehicles/appointments in any unauthorized branch. Shared
--     multi-branch WhatsApp threads are denied to restricted employees
--     so unauthorized branch messages cannot leak.
CREATE OR REPLACE FUNCTION public.can_access_conversation(
  target_account_id UUID,
  target_contact_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.can_access_contact(target_account_id, target_contact_id)
     AND (
       public.is_unrestricted_account_admin(target_account_id)
       OR NOT public.account_has_branches(target_account_id)
       OR (
         NOT EXISTS (
           SELECT 1
           FROM public.leads l
           WHERE l.account_id = target_account_id
             AND l.contact_id = target_contact_id
             AND (
               l.branch_id IS NULL
               OR NOT public.user_has_account_branch_access(auth.uid(), target_account_id, l.branch_id)
             )
         )
         AND NOT EXISTS (
           SELECT 1
           FROM public.vehicles v
           WHERE v.account_id = target_account_id
             AND v.contact_id = target_contact_id
             AND v.branch_id IS NOT NULL
             AND NOT public.user_has_account_branch_access(auth.uid(), target_account_id, v.branch_id)
         )
         AND NOT EXISTS (
           SELECT 1
           FROM public.appointments a
           WHERE a.account_id = target_account_id
             AND a.contact_id = target_contact_id
             AND NOT public.user_has_account_branch_access(auth.uid(), target_account_id, a.branch_id)
         )
       )
     );
$$;

ALTER FUNCTION public.can_access_conversation(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_access_conversation(UUID, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_conversation(UUID, UUID)
  TO authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Branch-aware RLS on contacts, conversations, messages, notes, tags
-- ------------------------------------------------------------
DROP POLICY IF EXISTS contacts_select ON public.contacts;
DROP POLICY IF EXISTS contacts_insert ON public.contacts;
DROP POLICY IF EXISTS contacts_update ON public.contacts;
DROP POLICY IF EXISTS contacts_delete ON public.contacts;

CREATE POLICY contacts_select ON public.contacts
  FOR SELECT TO authenticated
  USING (public.can_access_contact(account_id, id));
CREATE POLICY contacts_insert ON public.contacts
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_unrestricted_account_admin(account_id)
    OR (
      NOT public.account_has_branches(account_id)
      AND public.is_account_member(account_id, 'agent')
    )
  );
CREATE POLICY contacts_update ON public.contacts
  FOR UPDATE TO authenticated
  USING (
    public.is_unrestricted_account_admin(account_id)
    OR (
      public.is_account_member(account_id, 'agent')
      AND public.can_access_conversation(account_id, id)
    )
  )
  WITH CHECK (
    public.is_unrestricted_account_admin(account_id)
    OR (
      public.is_account_member(account_id, 'agent')
      AND public.can_access_conversation(account_id, id)
    )
  );
CREATE POLICY contacts_delete ON public.contacts
  FOR DELETE TO authenticated
  USING (
    public.is_unrestricted_account_admin(account_id)
    OR (
      NOT public.account_has_branches(account_id)
      AND public.is_account_member(account_id, 'agent')
    )
  );

DROP POLICY IF EXISTS contact_notes_select ON public.contact_notes;
DROP POLICY IF EXISTS contact_notes_insert ON public.contact_notes;
DROP POLICY IF EXISTS contact_notes_update ON public.contact_notes;
DROP POLICY IF EXISTS contact_notes_delete ON public.contact_notes;

CREATE POLICY contact_notes_select ON public.contact_notes
  FOR SELECT TO authenticated
  USING (public.can_access_conversation(account_id, contact_id));
CREATE POLICY contact_notes_insert ON public.contact_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  );
CREATE POLICY contact_notes_update ON public.contact_notes
  FOR UPDATE TO authenticated
  USING (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  )
  WITH CHECK (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  );
CREATE POLICY contact_notes_delete ON public.contact_notes
  FOR DELETE TO authenticated
  USING (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  );

DROP POLICY IF EXISTS contact_tags_select ON public.contact_tags;
DROP POLICY IF EXISTS contact_tags_modify ON public.contact_tags;
CREATE POLICY contact_tags_select ON public.contact_tags
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.id = contact_tags.contact_id
        AND public.can_access_contact(c.account_id, c.id)
    )
  );
CREATE POLICY contact_tags_modify ON public.contact_tags
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contacts c
      JOIN public.tags t ON t.id = contact_tags.tag_id
      WHERE c.id = contact_tags.contact_id
        AND t.account_id = c.account_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.contacts c
      JOIN public.tags t ON t.id = contact_tags.tag_id
      WHERE c.id = contact_tags.contact_id
        AND t.account_id = c.account_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.id)
    )
  );

DROP POLICY IF EXISTS contact_custom_values_select ON public.contact_custom_values;
DROP POLICY IF EXISTS contact_custom_values_modify ON public.contact_custom_values;
CREATE POLICY contact_custom_values_select ON public.contact_custom_values
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.id = contact_custom_values.contact_id
        AND public.can_access_contact(c.account_id, c.id)
    )
  );
CREATE POLICY contact_custom_values_modify ON public.contact_custom_values
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contacts c
      JOIN public.custom_fields cf ON cf.id = contact_custom_values.custom_field_id
      WHERE c.id = contact_custom_values.contact_id
        AND cf.account_id = c.account_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.contacts c
      JOIN public.custom_fields cf ON cf.id = contact_custom_values.custom_field_id
      WHERE c.id = contact_custom_values.contact_id
        AND cf.account_id = c.account_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.id)
    )
  );

DROP POLICY IF EXISTS conversations_select ON public.conversations;
DROP POLICY IF EXISTS conversations_insert ON public.conversations;
DROP POLICY IF EXISTS conversations_update ON public.conversations;
DROP POLICY IF EXISTS conversations_delete ON public.conversations;

CREATE POLICY conversations_select ON public.conversations
  FOR SELECT TO authenticated
  USING (public.can_access_conversation(account_id, contact_id));
CREATE POLICY conversations_insert ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  );
CREATE POLICY conversations_update ON public.conversations
  FOR UPDATE TO authenticated
  USING (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  )
  WITH CHECK (
    public.is_account_member(account_id, 'agent')
    AND public.can_access_conversation(account_id, contact_id)
  );
CREATE POLICY conversations_delete ON public.conversations
  FOR DELETE TO authenticated
  USING (
    public.is_unrestricted_account_admin(account_id)
    OR (
      NOT public.account_has_branches(account_id)
      AND public.is_account_member(account_id, 'agent')
    )
  );

DROP POLICY IF EXISTS messages_select ON public.messages;
DROP POLICY IF EXISTS messages_modify ON public.messages;
CREATE POLICY messages_select ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND public.can_access_conversation(c.account_id, c.contact_id)
    )
  );
CREATE POLICY messages_modify ON public.messages
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.contact_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.contact_id)
    )
  );

DROP POLICY IF EXISTS "Users can view own reactions" ON public.message_reactions;
DROP POLICY IF EXISTS "Users can insert own reactions" ON public.message_reactions;
DROP POLICY IF EXISTS "Users can update own reactions" ON public.message_reactions;
DROP POLICY IF EXISTS "Users can delete own reactions" ON public.message_reactions;
DROP POLICY IF EXISTS message_reactions_select ON public.message_reactions;
DROP POLICY IF EXISTS message_reactions_modify ON public.message_reactions;

CREATE POLICY message_reactions_select ON public.message_reactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_reactions.message_id
        AND m.conversation_id = message_reactions.conversation_id
        AND public.can_access_conversation(c.account_id, c.contact_id)
    )
  );
CREATE POLICY message_reactions_modify ON public.message_reactions
  FOR ALL TO authenticated
  USING (
    actor_type = 'agent'
    AND EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_reactions.message_id
        AND m.conversation_id = message_reactions.conversation_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.contact_id)
    )
  )
  WITH CHECK (
    actor_type = 'agent'
    AND EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_reactions.message_id
        AND m.conversation_id = message_reactions.conversation_id
        AND public.is_account_member(c.account_id, 'agent')
        AND public.can_access_conversation(c.account_id, c.contact_id)
    )
  );

-- Guard account-wide dashboard_overview() RPC when branches exist and caller is restricted.
CREATE OR REPLACE FUNCTION public.dashboard_overview(
  p_days INTEGER,
  p_tz TEXT DEFAULT 'UTC'
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_tz TEXT := 'UTC';
  v_now TIMESTAMPTZ := now();
  v_start TIMESTAMPTZ;
  v_prev_start TIMESTAMPTZ;
  v_prev_end TIMESTAMPTZ;
  v_unit TEXT;
  v_step INTERVAL;
  v_target INTEGER;
  v_attention JSONB;
  v_replies JSONB;
  v_volume JSONB;
  v_kpis JSONB;
  v_pipeline JSONB;
  v_campaigns JSONB;
  v_setup JSONB;
BEGIN
  SELECT p.account_id INTO v_account
  FROM profiles p
  WHERE p.user_id = auth.uid();

  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;

  IF account_has_branches(v_account)
     AND NOT is_unrestricted_account_admin(v_account)
  THEN
    RAISE EXCEPTION 'branch-restricted users cannot call account-wide dashboard_overview'
      USING ERRCODE = '42501';
  END IF;

  IF p_days IS NULL OR p_days NOT IN (1, 7, 30, 90) THEN
    RAISE EXCEPTION 'p_days must be one of 1, 7, 30, 90' USING ERRCODE = '22023';
  END IF;

  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM v_now AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      v_tz := 'UTC';
    END;
  END IF;

  v_start := (date_trunc('day', v_now AT TIME ZONE v_tz) - make_interval(days => p_days - 1)) AT TIME ZONE v_tz;
  v_prev_start := v_start - make_interval(days => p_days);
  v_prev_end := v_now - make_interval(days => p_days);
  v_unit := CASE WHEN p_days = 1 THEN 'hour' ELSE 'day' END;
  v_step := CASE WHEN p_days = 1 THEN interval '1 hour' ELSE interval '1 day' END;

  SELECT a.reply_target_minutes INTO v_target FROM accounts a WHERE a.id = v_account;
  v_target := COALESCE(v_target, 5);

  WITH awaiting AS (
    SELECT
      c.id,
      c.contact_id,
      c.assigned_agent_id,
      c.last_message_text,
      c.last_inbound_at,
      (c.ai_autoreply_disabled AND c.ai_handoff_summary IS NOT NULL) AS handed_off,
      COALESCE((
        SELECT MAX(m.created_at)
        FROM messages m
        WHERE m.conversation_id = c.id
          AND m.sender_type <> 'customer'
          AND m.status = 'failed'
          AND m.created_at >= c.last_inbound_at
      ) IS NOT NULL, FALSE) AS reply_failed
    FROM conversations c
    WHERE c.account_id = v_account
      AND c.status <> 'closed'
      AND c.last_inbound_at IS NOT NULL
      AND (c.last_reply_at IS NULL OR c.last_reply_at < c.last_inbound_at)
  )
  SELECT jsonb_build_object(
    'count', COALESCE((SELECT COUNT(*) FROM awaiting), 0),
    'breaching', COALESCE((
      SELECT COUNT(*) FROM awaiting
      WHERE last_inbound_at < v_now - make_interval(mins => v_target)
    ), 0),
    'target_minutes', v_target,
    'items', COALESCE((
      SELECT jsonb_agg(item ORDER BY handed_off DESC, last_inbound_at ASC)
      FROM (
        SELECT
          jsonb_build_object(
            'conversation_id', a.id,
            'contact_id', a.contact_id,
            'contact_name', COALESCE(NULLIF(ct.name, ''), NULLIF(ct.wa_username, ''), ct.phone),
            'contact_phone', ct.phone,
            'last_message_text', a.last_message_text,
            'last_inbound_at', a.last_inbound_at,
            'assigned_agent_id', a.assigned_agent_id,
            'assigned_agent_name', p.full_name,
            'handed_off', a.handed_off,
            'reply_failed', a.reply_failed
          ) AS item,
          a.handed_off,
          a.last_inbound_at
        FROM awaiting a
        JOIN contacts ct ON ct.id = a.contact_id
        LEFT JOIN profiles p ON p.user_id = a.assigned_agent_id AND p.account_id = v_account
        ORDER BY a.handed_off DESC, a.last_inbound_at ASC
        LIMIT 8
      ) sub
    ), '[]'::jsonb)
  ) INTO v_replies;

  WITH failed_msgs AS (
    SELECT
      m.id AS message_id,
      m.conversation_id,
      m.created_at,
      m.error_code,
      m.error_title,
      m.error_details,
      c.contact_id,
      ct.name AS contact_name,
      ct.wa_username,
      ct.phone AS contact_phone
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    JOIN contacts ct ON ct.id = c.contact_id
    WHERE c.account_id = v_account
      AND m.sender_type <> 'customer'
      AND m.status = 'failed'
      AND m.created_at >= v_now - interval '24 hours'
    ORDER BY m.created_at DESC
  ),
  disconn_cfg AS (
    SELECT
      (wc.status = 'disconnected' OR (wc.registered_at IS NULL AND wc.last_registration_error IS NOT NULL)) AS show_banner,
      wc.last_registration_error
    FROM whatsapp_config wc
    WHERE wc.account_id = v_account
    LIMIT 1
  ),
  broken_hooks AS (
    SELECT COUNT(*) AS n
    FROM webhook_endpoints we
    WHERE we.account_id = v_account
      AND NOT we.is_active
      AND we.failure_count >= 10
  )
  SELECT jsonb_build_object(
    'failed_messages', COALESCE((SELECT COUNT(*) FROM failed_msgs), 0),
    'failed_items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'message_id', f.message_id,
        'conversation_id', f.conversation_id,
        'contact_id', f.contact_id,
        'contact_name', COALESCE(NULLIF(f.contact_name, ''), NULLIF(f.wa_username, ''), f.contact_phone),
        'contact_phone', f.contact_phone,
        'error_code', f.error_code,
        'error_title', f.error_title,
        'error_details', f.error_details,
        'created_at', f.created_at
      ))
      FROM (SELECT * FROM failed_msgs LIMIT 20) f
    ), '[]'::jsonb),
    'whatsapp_disconnected', COALESCE((SELECT show_banner FROM disconn_cfg), FALSE),
    'whatsapp_error', (SELECT last_registration_error FROM disconn_cfg),
    'disabled_webhooks', COALESCE((SELECT n FROM broken_hooks), 0)
  ) INTO v_attention;

  WITH bounds AS (
    SELECT date_trunc(v_unit, v_start AT TIME ZONE v_tz) AS first_bucket
  ),
  series AS (
    SELECT generate_series(
      (SELECT first_bucket FROM bounds),
      date_trunc(v_unit, v_now AT TIME ZONE v_tz),
      v_step
    ) AS bucket_local
  ),
  counts AS (
    SELECT
      date_trunc(v_unit, m.created_at AT TIME ZONE v_tz) AS bucket_local,
      COUNT(*) FILTER (WHERE m.sender_type = 'customer') AS inbound,
      COUNT(*) FILTER (WHERE m.sender_type <> 'customer' AND NOT m.ai_generated) AS agent_outbound,
      COUNT(*) FILTER (WHERE m.sender_type <> 'customer' AND m.ai_generated) AS ai_outbound
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.created_at >= v_start
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'unit', v_unit,
    'buckets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'bucket', s.bucket_local AT TIME ZONE v_tz,
        'inbound', COALESCE(k.inbound, 0),
        'agent', COALESCE(k.agent_outbound, 0),
        'ai', COALESCE(k.ai_outbound, 0)
      ) ORDER BY s.bucket_local)
      FROM series s
      LEFT JOIN counts k ON k.bucket_local = s.bucket_local
    ), '[]'::jsonb),
    'totals', (
      SELECT jsonb_build_object(
        'inbound', COALESCE(SUM(inbound), 0),
        'agent', COALESCE(SUM(agent_outbound), 0),
        'ai', COALESCE(SUM(ai_outbound), 0)
      )
      FROM counts
    )
  ) INTO v_volume;

  WITH conv_curr AS (
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE c.assigned_agent_id IS NULL AND c.status <> 'closed') AS unassigned
    FROM conversations c
    WHERE c.account_id = v_account
      AND c.status <> 'closed'
  ),
  conv_opened AS (
    SELECT
      COUNT(*) FILTER (WHERE c.created_at >= v_start) AS curr_opened,
      COUNT(*) FILTER (WHERE c.created_at >= v_prev_start AND c.created_at < v_prev_end) AS prev_opened,
      COUNT(*) FILTER (WHERE c.closed_at >= v_start) AS curr_closed,
      COUNT(*) FILTER (WHERE c.closed_at >= v_prev_start AND c.closed_at < v_prev_end) AS prev_closed
    FROM conversations c
    WHERE c.account_id = v_account
  ),
  inbound_windows AS (
    SELECT
      m.conversation_id,
      m.created_at AS inbound_at,
      (
        SELECT MIN(r.created_at)
        FROM messages r
        WHERE r.conversation_id = m.conversation_id
          AND r.sender_type <> 'customer'
          AND r.created_at > m.created_at
      ) AS reply_at
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.sender_type = 'customer'
      AND m.created_at >= v_prev_start
      AND NOT EXISTS (
        SELECT 1 FROM messages prev
        WHERE prev.conversation_id = m.conversation_id
          AND prev.sender_type = 'customer'
          AND prev.created_at < m.created_at
          AND prev.created_at >= m.created_at - interval '24 hours'
          AND NOT EXISTS (
            SELECT 1 FROM messages rep
            WHERE rep.conversation_id = m.conversation_id
              AND rep.sender_type <> 'customer'
              AND rep.created_at > prev.created_at
              AND rep.created_at < m.created_at
          )
      )
  ),
  rt AS (
    SELECT
      percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (reply_at - inbound_at)))
        FILTER (WHERE inbound_at >= v_start AND reply_at IS NOT NULL) AS curr_median_sec,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (reply_at - inbound_at)))
        FILTER (WHERE inbound_at < v_prev_end AND reply_at IS NOT NULL) AS prev_median_sec,
      COUNT(*) FILTER (WHERE inbound_at >= v_start AND reply_at IS NOT NULL) AS curr_samples,
      COUNT(*) FILTER (
        WHERE inbound_at >= v_start
          AND reply_at IS NOT NULL
          AND reply_at - inbound_at <= make_interval(mins => v_target)
      ) AS within_target,
      COUNT(*) FILTER (WHERE inbound_at >= v_start AND reply_at IS NULL) AS awaiting_now
    FROM inbound_windows
  ),
  deals_curr AS (
    SELECT
      COALESCE(SUM(d.value) FILTER (WHERE d.status = 'open'), 0) AS open_value,
      COUNT(*) FILTER (WHERE d.status = 'open') AS open_count,
      COALESCE(SUM(d.value) FILTER (WHERE d.status = 'won' AND d.closed_at >= v_start), 0) AS won_value,
      COUNT(*) FILTER (WHERE d.status = 'won' AND d.closed_at >= v_start) AS won_count,
      COALESCE(SUM(d.value) FILTER (WHERE d.status = 'won' AND d.closed_at >= v_prev_start AND d.closed_at < v_prev_end), 0) AS prev_won_value,
      COUNT(*) FILTER (WHERE d.status = 'won' AND d.closed_at >= v_prev_start AND d.closed_at < v_prev_end) AS prev_won_count
    FROM deals d
    WHERE d.account_id = v_account
  )
  SELECT jsonb_build_object(
    'open_conversations', (SELECT total FROM conv_curr),
    'unassigned_conversations', (SELECT unassigned FROM conv_curr),
    'opened_in_range', (SELECT curr_opened FROM conv_opened),
    'prev_opened', (SELECT prev_opened FROM conv_opened),
    'closed_in_range', (SELECT curr_closed FROM conv_opened),
    'prev_closed', (SELECT prev_closed FROM conv_opened),
    'median_response_sec', (SELECT curr_median_sec FROM rt),
    'prev_median_response_sec', (SELECT prev_median_sec FROM rt),
    'response_samples', (SELECT curr_samples FROM rt),
    'within_target', (SELECT within_target FROM rt),
    'awaiting_now', (SELECT awaiting_now FROM rt),
    'target_minutes', v_target,
    'open_pipeline_value', (SELECT open_value FROM deals_curr),
    'open_deals', (SELECT open_count FROM deals_curr),
    'won_value', (SELECT won_value FROM deals_curr),
    'won_deals', (SELECT won_count FROM deals_curr),
    'prev_won_value', (SELECT prev_won_value FROM deals_curr),
    'prev_won_deals', (SELECT prev_won_count FROM deals_curr)
  ) INTO v_kpis;

  WITH default_pipe AS (
    SELECT p.id, p.name
    FROM pipelines p
    WHERE p.account_id = v_account
    ORDER BY p.created_at ASC
    LIMIT 1
  ),
  stages AS (
    SELECT
      s.id,
      s.name,
      s.color,
      s.position,
      COUNT(d.id) FILTER (WHERE d.status = 'open') AS deal_count,
      COALESCE(SUM(d.value) FILTER (WHERE d.status = 'open'), 0) AS total_value
    FROM pipeline_stages s
    JOIN default_pipe dp ON dp.id = s.pipeline_id
    LEFT JOIN deals d ON d.stage_id = s.id AND d.account_id = v_account
    GROUP BY s.id, s.name, s.color, s.position
    ORDER BY s.position ASC
  )
  SELECT jsonb_build_object(
    'pipeline_id', (SELECT id FROM default_pipe),
    'pipeline_name', (SELECT name FROM default_pipe),
    'stages', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'color', color, 'position', position,
        'deal_count', deal_count, 'total_value', total_value
      ) ORDER BY position)
      FROM stages
    ), '[]'::jsonb)
  ) INTO v_pipeline;

  WITH recent_bcast AS (
    SELECT b.id, b.name, b.status, b.total_recipients, b.sent_count, b.delivered_count, b.read_count, b.replied_count, b.failed_count, b.created_at
    FROM broadcasts b
    WHERE b.account_id = v_account
      AND b.status IN ('sending', 'sent', 'failed')
    ORDER BY b.created_at DESC
    LIMIT 4
  ),
  active_auto AS (
    SELECT COUNT(*) AS n, COALESCE(SUM(execution_count), 0) AS runs
    FROM automations a
    WHERE a.account_id = v_account AND a.is_active
  ),
  active_flow AS (
    SELECT COUNT(*) AS n, COALESCE(SUM(execution_count), 0) AS runs
    FROM flows f
    WHERE f.account_id = v_account AND f.status = 'active'
  ),
  ai_cfg AS (
    SELECT is_active, auto_reply_enabled FROM ai_configs WHERE account_id = v_account LIMIT 1
  ),
  ai_30d AS (
    SELECT
      COUNT(*) FILTER (WHERE mode = 'auto_reply') AS auto_replies,
      COUNT(*) FILTER (WHERE mode = 'draft') AS drafts
    FROM ai_usage_log
    WHERE account_id = v_account AND created_at >= v_now - interval '30 days'
  )
  SELECT jsonb_build_object(
    'broadcasts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'status', status,
        'total_recipients', total_recipients, 'sent_count', sent_count,
        'delivered_count', delivered_count, 'read_count', read_count,
        'replied_count', replied_count, 'failed_count', failed_count,
        'created_at', created_at
      ) ORDER BY created_at DESC)
      FROM recent_bcast
    ), '[]'::jsonb),
    'active_automations', (SELECT n FROM active_auto),
    'automation_runs', (SELECT runs FROM active_auto),
    'active_flows', (SELECT n FROM active_flow),
    'flow_runs', (SELECT runs FROM active_flow),
    'ai_active', COALESCE((SELECT is_active FROM ai_cfg), FALSE),
    'ai_auto_reply', COALESCE((SELECT auto_reply_enabled FROM ai_cfg), FALSE),
    'ai_auto_replies_30d', (SELECT auto_replies FROM ai_30d),
    'ai_drafts_30d', (SELECT drafts FROM ai_30d)
  ) INTO v_campaigns;

  SELECT jsonb_build_object(
    'whatsapp_connected', EXISTS (
      SELECT 1 FROM whatsapp_config wc WHERE wc.account_id = v_account AND wc.status = 'connected'
    ),
    'has_contacts', EXISTS (
      SELECT 1 FROM contacts c WHERE c.account_id = v_account
    ),
    'has_templates', EXISTS (
      SELECT 1 FROM message_templates mt WHERE mt.account_id = v_account AND mt.status = 'APPROVED'
    ),
    'has_automation', EXISTS (
      SELECT 1 FROM automations a WHERE a.account_id = v_account AND a.is_active
    ) OR EXISTS (
      SELECT 1 FROM flows f WHERE f.account_id = v_account AND f.status = 'active'
    ) OR EXISTS (
      SELECT 1 FROM ai_configs ac WHERE ac.account_id = v_account AND ac.is_active
    )
  ) INTO v_setup;

  RETURN jsonb_build_object(
    'replies', v_replies,
    'attention', v_attention,
    'volume', v_volume,
    'kpis', v_kpis,
    'pipeline', v_pipeline,
    'campaigns', v_campaigns,
    'setup', v_setup
  );
END;
$$;

-- ------------------------------------------------------------
-- 3. Sensitive configuration column lockdown
-- ------------------------------------------------------------
ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS has_access_token BOOLEAN GENERATED ALWAYS AS (
    access_token IS NOT NULL AND access_token <> ''
  ) STORED,
  ADD COLUMN IF NOT EXISTS has_verify_token BOOLEAN GENERATED ALWAYS AS (
    verify_token IS NOT NULL AND verify_token <> ''
  ) STORED;

ALTER TABLE public.ai_configs
  ADD COLUMN IF NOT EXISTS has_api_key BOOLEAN GENERATED ALWAYS AS (
    api_key IS NOT NULL AND api_key <> ''
  ) STORED,
  ADD COLUMN IF NOT EXISTS has_embeddings_api_key BOOLEAN GENERATED ALWAYS AS (
    embeddings_api_key IS NOT NULL AND embeddings_api_key <> ''
  ) STORED;

ALTER TABLE public.webhook_endpoints
  ADD COLUMN IF NOT EXISTS has_secret BOOLEAN GENERATED ALWAYS AS (
    secret IS NOT NULL AND secret <> ''
  ) STORED;

-- Replace table-level SELECT with explicit safe-column grants so authenticated
-- PostgREST clients can never read ciphertexts or secret hashes.
REVOKE SELECT ON TABLE public.whatsapp_config FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, user_id, account_id, phone_number_id, waba_id, status,
  connected_at, created_at, updated_at, registered_at,
  subscribed_apps_at, last_registration_error, mirror_inbound_media,
  has_access_token, has_verify_token
) ON TABLE public.whatsapp_config TO authenticated;
GRANT ALL ON TABLE public.whatsapp_config TO service_role;

REVOKE SELECT ON TABLE public.ai_configs FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, account_id, created_by, provider, model, base_url,
  system_prompt, is_active, auto_reply_enabled,
  auto_reply_max_per_conversation, handoff_agent_id,
  created_at, updated_at, has_api_key, has_embeddings_api_key
) ON TABLE public.ai_configs TO authenticated;
GRANT ALL ON TABLE public.ai_configs TO service_role;

REVOKE SELECT ON TABLE public.webhook_endpoints FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, account_id, created_by, url, events, is_active,
  last_delivery_at, failure_count, created_at, has_secret
) ON TABLE public.webhook_endpoints TO authenticated;
GRANT ALL ON TABLE public.webhook_endpoints TO service_role;

REVOKE SELECT ON TABLE public.api_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, account_id, created_by, name, key_prefix, scopes,
  last_used_at, expires_at, revoked_at, created_at
) ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_keys TO service_role;

-- Tighten RLS policies on sensitive configuration tables.
DROP POLICY IF EXISTS webhook_endpoints_select ON public.webhook_endpoints;
CREATE POLICY webhook_endpoints_select ON public.webhook_endpoints
  FOR SELECT TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));

DROP POLICY IF EXISTS api_keys_select ON public.api_keys;
CREATE POLICY api_keys_select ON public.api_keys
  FOR SELECT TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));

DROP POLICY IF EXISTS whatsapp_config_insert ON public.whatsapp_config;
DROP POLICY IF EXISTS whatsapp_config_update ON public.whatsapp_config;
DROP POLICY IF EXISTS whatsapp_config_delete ON public.whatsapp_config;
CREATE POLICY whatsapp_config_insert ON public.whatsapp_config
  FOR INSERT TO authenticated
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY whatsapp_config_update ON public.whatsapp_config
  FOR UPDATE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id))
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY whatsapp_config_delete ON public.whatsapp_config
  FOR DELETE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));

DROP POLICY IF EXISTS ai_configs_insert ON public.ai_configs;
DROP POLICY IF EXISTS ai_configs_update ON public.ai_configs;
DROP POLICY IF EXISTS ai_configs_delete ON public.ai_configs;
CREATE POLICY ai_configs_insert ON public.ai_configs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY ai_configs_update ON public.ai_configs
  FOR UPDATE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id))
  WITH CHECK (public.is_unrestricted_account_admin(account_id));
CREATE POLICY ai_configs_delete ON public.ai_configs
  FOR DELETE TO authenticated
  USING (public.is_unrestricted_account_admin(account_id));
