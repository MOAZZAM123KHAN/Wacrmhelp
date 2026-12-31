import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ForbiddenError,
  getCurrentAccount,
  type AccountContext,
} from '@/lib/auth/account';
import { hasMinRole, type AccountRole } from '@/lib/auth/roles';

export interface BranchAccountContext extends AccountContext {
  branchScopeRestricted: boolean;
  isUnrestrictedAdmin: boolean;
  /** Empty for unrestricted owners/admins (meaning all branches in account). */
  authorizedBranchIds: string[];
}

/**
 * Resolve caller's account context together with D-03 branch-level scope.
 * Never trusts client-supplied `account_id`, `role`, or `branch_id`.
 */
export async function getBranchAccountContext(): Promise<BranchAccountContext> {
  const base = await getCurrentAccount();

  const { data: profileRow, error: profileErr } = await base.supabase
    .from('profiles')
    .select('branch_scope_restricted')
    .eq('user_id', base.userId)
    .eq('account_id', base.accountId)
    .maybeSingle();

  if (profileErr) {
    console.error('[branch-access] failed to load branch restriction flag:', profileErr);
    throw new ForbiddenError('Unable to verify branch authorization');
  }

  const branchScopeRestricted = profileRow?.branch_scope_restricted === true;
  const isUnrestrictedAdmin =
    base.role === 'owner' || (base.role === 'admin' && !branchScopeRestricted);

  if (isUnrestrictedAdmin) {
    return {
      ...base,
      branchScopeRestricted,
      isUnrestrictedAdmin: true,
      authorizedBranchIds: [],
    };
  }

  const { data: grants, error: grantErr } = await base.supabase
    .from('profile_branch_access')
    .select('branch_id')
    .eq('account_id', base.accountId)
    .eq('user_id', base.userId);

  if (grantErr) {
    console.error('[branch-access] failed to load branch grants:', grantErr);
    throw new ForbiddenError('Unable to verify branch authorization');
  }

  const authorizedBranchIds = (grants ?? [])
    .map((g) => g.branch_id as string)
    .filter((id) => typeof id === 'string' && id.length > 0);

  return {
    ...base,
    branchScopeRestricted,
    isUnrestrictedAdmin: false,
    authorizedBranchIds,
  };
}

export async function requireBranchRole(
  minRole: AccountRole,
  branchId?: string | null,
): Promise<BranchAccountContext> {
  const ctx = await getBranchAccountContext();
  if (!hasMinRole(ctx.role, minRole)) {
    throw new ForbiddenError(`This action requires the '${minRole}' role or higher`);
  }
  if (branchId !== undefined) {
    assertCanAccessBranch(ctx, branchId);
  }
  return ctx;
}

export function assertUnrestrictedAdmin(ctx: BranchAccountContext): void {
  if (!ctx.isUnrestrictedAdmin) {
    throw new ForbiddenError(
      'This action requires an owner or unrestricted administrator',
    );
  }
}

export function assertCanAccessBranch(
  ctx: BranchAccountContext,
  branchId: string | null | undefined,
): void {
  if (ctx.isUnrestrictedAdmin) return;
  if (!branchId) {
    throw new ForbiddenError(
      'Branch-restricted users cannot access records without a branch',
    );
  }
  if (!ctx.authorizedBranchIds.includes(branchId)) {
    throw new ForbiddenError('You do not have access to the requested branch');
  }
}

export async function verifyBranchInAccount(
  supabase: SupabaseClient,
  accountId: string,
  branchId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from('branches')
    .select('id')
    .eq('account_id', accountId)
    .eq('id', branchId)
    .maybeSingle();
  return !!data?.id;
}
