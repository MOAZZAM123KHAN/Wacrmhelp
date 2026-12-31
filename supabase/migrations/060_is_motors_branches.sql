-- IS MOTORS branch foundation.
-- Account owners/admins retain account-wide access. Other members must
-- be explicitly assigned to each branch they can access.

CREATE UNIQUE INDEX idx_profiles_account_user
  ON public.profiles(account_id, user_id);

CREATE TABLE public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  address TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT branches_account_code_key UNIQUE (account_id, code),
  CONSTRAINT branches_account_id_id_key UNIQUE (account_id, id)
);

CREATE INDEX idx_branches_account_active
  ON public.branches(account_id, is_active, name);

CREATE TABLE public.profile_branch_access (
  account_id UUID NOT NULL,
  branch_id UUID NOT NULL,
  user_id UUID NOT NULL,
  granted_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, branch_id, user_id),
  CONSTRAINT profile_branch_access_branch_account_fkey
    FOREIGN KEY (account_id, branch_id)
    REFERENCES public.branches(account_id, id) ON DELETE CASCADE,
  CONSTRAINT profile_branch_access_profile_account_fkey
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.profiles(account_id, user_id) ON DELETE CASCADE,
  CONSTRAINT profile_branch_access_granted_by_fkey
    FOREIGN KEY (granted_by_user_id)
    REFERENCES public.profiles(user_id) ON DELETE SET NULL
);

CREATE INDEX idx_profile_branch_access_user
  ON public.profile_branch_access(account_id, user_id, branch_id);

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
      AND p.account_role IN ('owner', 'admin')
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

CREATE OR REPLACE FUNCTION public.is_account_branch_member(
  target_account_id UUID,
  target_branch_id UUID,
  min_role public.account_role_enum DEFAULT 'viewer'
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_account_member(target_account_id, min_role)
     AND public.user_has_account_branch_access(
       auth.uid(), target_account_id, target_branch_id
     );
$$;

ALTER FUNCTION public.is_account_branch_member(UUID, UUID, public.account_role_enum)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_account_branch_member(UUID, UUID, public.account_role_enum)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_account_branch_member(UUID, UUID, public.account_role_enum)
  TO authenticated, service_role;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_branch_access ENABLE ROW LEVEL SECURITY;

CREATE POLICY branches_select ON public.branches
  FOR SELECT TO authenticated
  USING (public.is_account_branch_member(account_id, id, 'viewer'));
CREATE POLICY branches_insert ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_account_member(account_id, 'admin'));
CREATE POLICY branches_update ON public.branches
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));
CREATE POLICY branches_delete ON public.branches
  FOR DELETE TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

CREATE POLICY profile_branch_access_select ON public.profile_branch_access
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_account_member(account_id, 'admin')
  );
CREATE POLICY profile_branch_access_insert ON public.profile_branch_access
  FOR INSERT TO authenticated
  WITH CHECK (public.is_account_member(account_id, 'admin'));
CREATE POLICY profile_branch_access_update ON public.profile_branch_access
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));
CREATE POLICY profile_branch_access_delete ON public.profile_branch_access
  FOR DELETE TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

REVOKE ALL ON TABLE public.branches, public.profile_branch_access
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.branches,
  public.profile_branch_access TO authenticated;
GRANT ALL ON TABLE public.branches, public.profile_branch_access TO service_role;

CREATE TRIGGER branches_set_updated_at
  BEFORE UPDATE ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
