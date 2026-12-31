import {
  assertUnrestrictedAdmin,
  type BranchAccountContext,
} from '@/lib/auth/branch-access';
import { logCrmAudit } from './audit';
import { CrmApiError, mapPostgresError } from './errors';
import { IS_MOTORS_SERVICE_CATEGORIES } from './service-catalog';
import type { ServiceCategory } from './types';
import {
  assertUuid,
  CATEGORY_SLUG_RE,
  optionalBoolean,
  optionalNumber,
  optionalString,
  requireNonEmptyString,
} from './validation';

export async function listServiceCategories(
  ctx: BranchAccountContext,
  opts: { includeInactive?: boolean } = {},
): Promise<ServiceCategory[]> {
  let query = ctx.supabase
    .from('service_categories')
    .select('*')
    .eq('account_id', ctx.accountId)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (!opts.includeInactive) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;
  if (error) throw mapPostgresError(error, 'Failed to load service categories');
  return (data ?? []) as ServiceCategory[];
}

export async function createServiceCategory(
  ctx: BranchAccountContext,
  body: Record<string, unknown>,
): Promise<ServiceCategory> {
  assertUnrestrictedAdmin(ctx);

  const slug = requireNonEmptyString(body.slug, 'slug', 64).toLowerCase();
  if (!CATEGORY_SLUG_RE.test(slug)) {
    throw new CrmApiError(
      'bad_request',
      'slug must be 2–64 characters using a-z, 0-9, _ or -',
      400,
    );
  }
  const name = requireNonEmptyString(body.name, 'name', 120);
  const description = optionalString(body.description, 'description', 500) ?? null;
  const isActive = optionalBoolean(body.is_active, 'is_active') ?? true;
  const sortOrder =
    optionalNumber(body.sort_order, 'sort_order', { integer: true, min: 0, max: 10_000 }) ?? 0;

  const { data, error } = await ctx.supabase
    .from('service_categories')
    .insert({
      account_id: ctx.accountId,
      slug,
      name,
      description,
      is_active: isActive,
      sort_order: sortOrder,
    })
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to create service category');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    entityType: 'service_category',
    entityId: (data as ServiceCategory).id,
    action: 'service_category.created',
    metadata: { slug },
  });

  return data as ServiceCategory;
}

export async function updateServiceCategory(
  ctx: BranchAccountContext,
  categoryId: string,
  body: Record<string, unknown>,
): Promise<ServiceCategory> {
  assertUnrestrictedAdmin(ctx);
  const id = assertUuid(categoryId, 'service_category_id');

  const patch: Record<string, unknown> = {};
  if ('name' in body) patch.name = requireNonEmptyString(body.name, 'name', 120);
  if ('description' in body) {
    patch.description = optionalString(body.description, 'description', 500) ?? null;
  }
  if ('is_active' in body) patch.is_active = optionalBoolean(body.is_active, 'is_active');
  if ('sort_order' in body) {
    patch.sort_order = optionalNumber(body.sort_order, 'sort_order', {
      integer: true,
      min: 0,
      max: 10_000,
    });
  }

  if (Object.keys(patch).length === 0) {
    throw new CrmApiError('bad_request', 'No updatable fields provided', 400);
  }

  const { data, error } = await ctx.supabase
    .from('service_categories')
    .update(patch)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) throw mapPostgresError(error, 'Failed to update service category');
  if (!data) throw new CrmApiError('not_found', 'Service category not found', 404);

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    entityType: 'service_category',
    entityId: id,
    action: 'service_category.updated',
  });

  return data as ServiceCategory;
}

export async function reorderServiceCategories(
  ctx: BranchAccountContext,
  orderedIds: unknown,
): Promise<ServiceCategory[]> {
  assertUnrestrictedAdmin(ctx);
  if (!Array.isArray(orderedIds) || orderedIds.length === 0 || orderedIds.length > 200) {
    throw new CrmApiError(
      'bad_request',
      'ordered_ids must be a non-empty array of category UUIDs',
      400,
    );
  }
  const ids = orderedIds.map((id, i) => assertUuid(id, `ordered_ids[${i}]`));
  if (new Set(ids).size !== ids.length) {
    throw new CrmApiError('bad_request', 'ordered_ids must not contain duplicates', 400);
  }

  const { data: existing, error: fetchErr } = await ctx.supabase
    .from('service_categories')
    .select('id')
    .eq('account_id', ctx.accountId)
    .in('id', ids);

  if (fetchErr) throw mapPostgresError(fetchErr, 'Failed to verify service categories');
  if ((existing ?? []).length !== ids.length) {
    throw new CrmApiError(
      'bad_request',
      'One or more service categories do not belong to this account',
      400,
    );
  }

  await Promise.all(
    ids.map((id, index) =>
      ctx.supabase
        .from('service_categories')
        .update({ sort_order: (index + 1) * 10 })
        .eq('account_id', ctx.accountId)
        .eq('id', id),
    ),
  );

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    entityType: 'service_category',
    action: 'service_category.reordered',
    metadata: { count: ids.length },
  });

  return listServiceCategories(ctx, { includeInactive: true });
}

/**
 * Idempotently provision the canonical IS MOTORS service catalogue for ONLY
 * the authenticated caller's account. Never seeds unrelated accounts.
 */
export async function provisionDefaultServiceCategories(
  ctx: BranchAccountContext,
): Promise<{ provisioned: number; categories: ServiceCategory[] }> {
  assertUnrestrictedAdmin(ctx);

  const rows = IS_MOTORS_SERVICE_CATEGORIES.map((item) => ({
    account_id: ctx.accountId,
    slug: item.slug,
    name: item.name,
    sort_order: item.sort_order,
    is_active: true,
  }));

  const { data, error } = await ctx.supabase
    .from('service_categories')
    .upsert(rows, { onConflict: 'account_id,slug', ignoreDuplicates: true })
    .select('id');

  if (error) throw mapPostgresError(error, 'Failed to provision service categories');

  const provisioned = (data ?? []).length;
  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    entityType: 'service_category',
    action: 'service_category.provisioned',
    metadata: { provisioned },
  });

  const categories = await listServiceCategories(ctx, { includeInactive: true });
  return { provisioned, categories };
}
