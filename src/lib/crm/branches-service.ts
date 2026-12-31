import {
  assertUnrestrictedAdmin,
  type BranchAccountContext,
} from '@/lib/auth/branch-access';
import { logCrmAudit } from './audit';
import { CrmApiError, mapPostgresError } from './errors';
import type { Branch, BranchMemberGrant } from './types';
import {
  assertUuid,
  BRANCH_CODE_RE,
  optionalBoolean,
  optionalEmail,
  optionalString,
  requireNonEmptyString,
} from './validation';

export async function listBranches(
  ctx: BranchAccountContext,
  opts: { includeInactive?: boolean } = {},
): Promise<Branch[]> {
  let query = ctx.supabase
    .from('branches')
    .select('*')
    .eq('account_id', ctx.accountId)
    .order('is_default', { ascending: false })
    .order('name', { ascending: true });

  if (!opts.includeInactive) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;
  if (error) throw mapPostgresError(error, 'Failed to list branches');
  return (data ?? []) as Branch[];
}

export async function getBranch(
  ctx: BranchAccountContext,
  branchId: string,
): Promise<Branch> {
  const id = assertUuid(branchId, 'branch_id');
  const { data, error } = await ctx.supabase
    .from('branches')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgresError(error, 'Failed to load branch');
  if (!data) throw new CrmApiError('not_found', 'Branch not found', 404);
  return data as Branch;
}

export async function createBranch(
  ctx: BranchAccountContext,
  body: Record<string, unknown>,
): Promise<Branch> {
  assertUnrestrictedAdmin(ctx);

  const rawCode = requireNonEmptyString(body.code, 'code', 32).toUpperCase();
  if (!BRANCH_CODE_RE.test(rawCode)) {
    throw new CrmApiError(
      'bad_request',
      'code must be 2–32 characters using A-Z, 0-9, _ or -',
      400,
    );
  }

  const name = requireNonEmptyString(body.name, 'name', 120);
  const city = optionalString(body.city, 'city', 80) ?? 'Pune';
  const address = optionalString(body.address, 'address', 500) ?? null;
  const phone = optionalString(body.phone, 'phone', 40) ?? null;
  const email = optionalEmail(body.email, 'email') ?? null;
  const timezone = optionalString(body.timezone, 'timezone', 64) ?? 'Asia/Kolkata';
  const isActive = optionalBoolean(body.is_active, 'is_active') ?? true;
  const isDefault = optionalBoolean(body.is_default, 'is_default') ?? false;
  const operatingHours =
    body.operating_hours &&
    typeof body.operating_hours === 'object' &&
    !Array.isArray(body.operating_hours)
      ? (body.operating_hours as Record<string, unknown>)
      : null;

  if (isDefault) {
    const { error: clearErr } = await ctx.supabase
      .from('branches')
      .update({ is_default: false })
      .eq('account_id', ctx.accountId)
      .eq('is_default', true);
    if (clearErr) throw mapPostgresError(clearErr, 'Failed to update default branch');
  }

  const { data, error } = await ctx.supabase
    .from('branches')
    .insert({
      account_id: ctx.accountId,
      code: rawCode,
      name,
      city,
      address,
      phone,
      email,
      operating_hours: operatingHours,
      timezone,
      is_active: isActive,
      is_default: isDefault,
    })
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to create branch');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    branchId: (data as Branch).id,
    entityType: 'branch',
    entityId: (data as Branch).id,
    action: 'branch.created',
    metadata: { code: rawCode, is_default: isDefault },
  });

  return data as Branch;
}

export async function updateBranch(
  ctx: BranchAccountContext,
  branchId: string,
  body: Record<string, unknown>,
): Promise<Branch> {
  assertUnrestrictedAdmin(ctx);
  const id = assertUuid(branchId, 'branch_id');
  const existing = await getBranch(ctx, id);

  const patch: Record<string, unknown> = {};
  if ('code' in body) {
    const code = requireNonEmptyString(body.code, 'code', 32).toUpperCase();
    if (!BRANCH_CODE_RE.test(code)) {
      throw new CrmApiError(
        'bad_request',
        'code must be 2–32 characters using A-Z, 0-9, _ or -',
        400,
      );
    }
    patch.code = code;
  }
  if ('name' in body) patch.name = requireNonEmptyString(body.name, 'name', 120);
  if ('city' in body) patch.city = requireNonEmptyString(body.city, 'city', 80);
  if ('address' in body) patch.address = optionalString(body.address, 'address', 500) ?? null;
  if ('phone' in body) patch.phone = optionalString(body.phone, 'phone', 40) ?? null;
  if ('email' in body) patch.email = optionalEmail(body.email, 'email') ?? null;
  if ('timezone' in body) patch.timezone = requireNonEmptyString(body.timezone, 'timezone', 64);
  if ('is_active' in body) {
    const active = optionalBoolean(body.is_active, 'is_active');
    if (active === false && existing.is_default && body.is_default !== false) {
      throw new CrmApiError(
        'bad_request',
        'Deactivating the default branch requires assigning another default branch first',
        400,
      );
    }
    patch.is_active = active;
  }
  if ('operating_hours' in body) {
    if (body.operating_hours === null) {
      patch.operating_hours = null;
    } else if (
      typeof body.operating_hours === 'object' &&
      !Array.isArray(body.operating_hours)
    ) {
      patch.operating_hours = body.operating_hours;
    } else {
      throw new CrmApiError('bad_request', 'operating_hours must be an object or null', 400);
    }
  }
  if ('is_default' in body) {
    const nextDefault = optionalBoolean(body.is_default, 'is_default');
    if (nextDefault === true) {
      const { error: clearErr } = await ctx.supabase
        .from('branches')
        .update({ is_default: false })
        .eq('account_id', ctx.accountId)
        .eq('is_default', true)
        .neq('id', id);
      if (clearErr) throw mapPostgresError(clearErr, 'Failed to clear previous default branch');
    }
    patch.is_default = nextDefault;
  }

  if (Object.keys(patch).length === 0) {
    throw new CrmApiError('bad_request', 'No updatable branch fields supplied', 400);
  }

  const { data, error } = await ctx.supabase
    .from('branches')
    .update(patch)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to update branch');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    branchId: id,
    entityType: 'branch',
    entityId: id,
    action: 'branch.updated',
  });

  return data as Branch;
}

export async function listBranchMembers(
  ctx: BranchAccountContext,
  branchId: string,
): Promise<BranchMemberGrant[]> {
  assertUnrestrictedAdmin(ctx);
  const id = assertUuid(branchId, 'branch_id');
  await getBranch(ctx, id);

  const { data, error } = await ctx.supabase
    .from('profile_branch_access')
    .select('account_id, branch_id, user_id, granted_by_user_id, created_at')
    .eq('account_id', ctx.accountId)
    .eq('branch_id', id)
    .order('created_at', { ascending: true });

  if (error) throw mapPostgresError(error, 'Failed to list branch members');

  const rows = (data ?? []) as BranchMemberGrant[];
  if (rows.length === 0) return [];

  const userIds = rows.map((r) => r.user_id);
  const { data: profiles } = await ctx.supabase
    .from('profiles')
    .select('user_id, full_name, email, account_role, branch_scope_restricted')
    .eq('account_id', ctx.accountId)
    .in('user_id', userIds);

  const byUser = new Map<string, Record<string, unknown>>();
  for (const p of profiles ?? []) {
    byUser.set(p.user_id as string, p as Record<string, unknown>);
  }

  return rows.map((r) => {
    const p = byUser.get(r.user_id);
    return {
      ...r,
      full_name: (p?.full_name as string | null) ?? null,
      email: (p?.email as string | null) ?? null,
      account_role: (p?.account_role as string | null) ?? null,
      branch_scope_restricted: p?.branch_scope_restricted === true,
    };
  });
}

export async function grantBranchMemberAccess(
  ctx: BranchAccountContext,
  branchId: string,
  targetUserId: string,
): Promise<BranchMemberGrant> {
  assertUnrestrictedAdmin(ctx);
  const bId = assertUuid(branchId, 'branch_id');
  const uId = assertUuid(targetUserId, 'user_id');

  await getBranch(ctx, bId);

  const { data: member } = await ctx.supabase
    .from('profiles')
    .select('user_id')
    .eq('account_id', ctx.accountId)
    .eq('user_id', uId)
    .maybeSingle();

  if (!member) {
    throw new CrmApiError('not_found', 'Target user is not a member of this account', 404);
  }

  const { data, error } = await ctx.supabase
    .from('profile_branch_access')
    .upsert(
      {
        account_id: ctx.accountId,
        branch_id: bId,
        user_id: uId,
        granted_by_user_id: ctx.userId,
      },
      { onConflict: 'account_id,branch_id,user_id' },
    )
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to grant branch access');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    branchId: bId,
    entityType: 'branch_access',
    entityId: uId,
    action: 'branch_access.granted',
  });

  return data as BranchMemberGrant;
}

export async function revokeBranchMemberAccess(
  ctx: BranchAccountContext,
  branchId: string,
  targetUserId: string,
): Promise<void> {
  assertUnrestrictedAdmin(ctx);
  const bId = assertUuid(branchId, 'branch_id');
  const uId = assertUuid(targetUserId, 'user_id');

  const { error } = await ctx.supabase
    .from('profile_branch_access')
    .delete()
    .eq('account_id', ctx.accountId)
    .eq('branch_id', bId)
    .eq('user_id', uId);

  if (error) throw mapPostgresError(error, 'Failed to revoke branch access');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    branchId: bId,
    entityType: 'branch_access',
    entityId: uId,
    action: 'branch_access.revoked',
  });
}
