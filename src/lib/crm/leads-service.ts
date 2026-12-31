import {
  assertCanAccessBranch,
  type BranchAccountContext,
  verifyBranchInAccount,
} from '@/lib/auth/branch-access';
import { getSecretsAdminClient } from '@/lib/supabase/secrets-client';
import { logCrmAudit } from './audit';
import { CrmApiError, mapPostgresError } from './errors';
import type {
  Branch,
  CustomerSummary,
  Lead,
  LeadActivity,
  LeadAttribution,
  LeadChannel,
  LeadConversion,
  LeadConversationLink,
  LeadPriority,
  LeadSource,
  LeadStatus,
  LeadStatusHistoryEntry,
  PaginatedResult,
  ServiceCategory,
  Vehicle,
} from './types';
import {
  LEAD_CHANNELS,
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  LEAD_STATUSES,
} from './types';
import {
  assertConversionType,
  assertFuelType,
  assertLeadActivityType,
  assertLeadPriority,
  assertLeadStatus,
  assertUuid,
  CURRENCY_RE,
  normalizeCrmPhone,
  optionalBoolean,
  optionalEmail,
  optionalEnum,
  optionalIsoTimestamp,
  optionalNumber,
  optionalString,
  optionalUuid,
  parsePagination,
  requireNonEmptyString,
  validateAttributionInput,
} from './validation';

const SORT_COLUMNS = ['created_at', 'last_activity_at', 'priority'] as const;
const FOLLOW_UP_FILTER_MODES = ['pending', 'overdue', 'none'] as const;

export interface HydratedLead extends Lead {
  contact: CustomerSummary | null;
  vehicle: Pick<
    Vehicle,
    | 'id'
    | 'registration_number'
    | 'registration_normalized'
    | 'make'
    | 'model'
    | 'variant'
    | 'model_year'
    | 'fuel_type'
  > | null;
  branch: Pick<Branch, 'id' | 'code' | 'name' | 'city'> | null;
  service_category_ref: Pick<ServiceCategory, 'id' | 'slug' | 'name'> | null;
  assigned_user_name: string | null;
  next_follow_up_at: string | null;
}

export interface LeadDetailResponse {
  lead: HydratedLead;
  first_touch_attribution: LeadAttribution | null;
  last_touch_attribution: LeadAttribution | null;
  conversations: LeadConversationLink[];
  conversions: LeadConversion[];
  follow_up_summary: {
    pending_count: number;
    overdue_count: number;
    next_due_at: string | null;
  };
}

function sanitizePostgrestPattern(input: string): string {
  return input.replace(/[,()%_*\\]/g, ' ').trim();
}

async function fetchAccessibleLead(
  ctx: BranchAccountContext,
  leadId: string,
): Promise<Lead> {
  const id = assertUuid(leadId, 'lead_id');
  const { data, error } = await ctx.supabase
    .from('leads')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgresError(error, 'Failed to load lead');
  if (!data) throw new CrmApiError('not_found', 'Lead not found', 404);
  const lead = data as Lead;
  assertCanAccessBranch(ctx, lead.branch_id);
  return lead;
}

async function verifyAssigneeInAccountAndBranch(
  ctx: BranchAccountContext,
  userId: string,
  branchId: string | null,
): Promise<void> {
  const { data: profile, error } = await ctx.supabase
    .from('profiles')
    .select('user_id, account_role, branch_scope_restricted')
    .eq('account_id', ctx.accountId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw mapPostgresError(error, 'Failed to verify assignee');
  if (!profile) {
    throw new CrmApiError(
      'bad_request',
      'assigned_user_id is not a member of this account',
      400,
    );
  }
  if (profile.account_role === 'viewer') {
    throw new CrmApiError(
      'bad_request',
      'Viewers cannot be assigned leads',
      400,
    );
  }
  const unrestricted =
    profile.account_role === 'owner' ||
    (profile.account_role === 'admin' && profile.branch_scope_restricted !== true);
  if (unrestricted) return;

  if (!branchId) {
    throw new CrmApiError(
      'bad_request',
      'Branch-restricted assignees require the lead to have a branch_id',
      400,
    );
  }

  const adminDb = getSecretsAdminClient(ctx.supabase);
  const { data: access, error: accessErr } = await adminDb
    .from('profile_branch_access')
    .select('branch_id')
    .eq('account_id', ctx.accountId)
    .eq('user_id', userId)
    .eq('branch_id', branchId)
    .maybeSingle();

  if (accessErr) throw mapPostgresError(accessErr, 'Failed to verify assignee branch access');
  if (!access) {
    throw new CrmApiError(
      'forbidden',
      'Target assignee does not have access to the lead branch',
      403,
    );
  }
}

export interface EligibleAssignee {
  user_id: string;
  full_name: string | null;
  account_role: 'owner' | 'admin' | 'agent';
  is_unrestricted: boolean;
}

export async function listBranchAssignees(
  ctx: BranchAccountContext,
  rawBranchId?: string | null,
): Promise<EligibleAssignee[]> {
  const branchId = optionalUuid(rawBranchId ?? undefined, 'branch_id') ?? null;
  if (branchId) {
    assertCanAccessBranch(ctx, branchId);
  }

  const adminDb = getSecretsAdminClient(ctx.supabase);
  const [{ data: profiles, error: profErr }, { data: grants, error: grantErr }] =
    await Promise.all([
      adminDb
        .from('profiles')
        .select('user_id, full_name, account_role, branch_scope_restricted')
        .eq('account_id', ctx.accountId)
        .in('account_role', ['owner', 'admin', 'agent'])
        .order('full_name', { ascending: true }),
      adminDb
        .from('profile_branch_access')
        .select('user_id, branch_id')
        .eq('account_id', ctx.accountId),
    ]);

  if (profErr) throw mapPostgresError(profErr, 'Failed to list employees');
  if (grantErr) throw mapPostgresError(grantErr, 'Failed to load branch grants');

  const branchByUser = new Map<string, Set<string>>();
  for (const g of (grants ?? []) as { user_id: string; branch_id: string }[]) {
    let set = branchByUser.get(g.user_id);
    if (!set) {
      set = new Set();
      branchByUser.set(g.user_id, set);
    }
    set.add(g.branch_id);
  }

  const allowedScope = branchId
    ? [branchId]
    : ctx.isUnrestrictedAdmin
      ? null
      : ctx.authorizedBranchIds;

  return ((profiles ?? []) as {
    user_id: string;
    full_name: string | null;
    account_role: 'owner' | 'admin' | 'agent';
    branch_scope_restricted: boolean | null;
  }[])
    .filter((p) => {
      const unrestricted =
        p.account_role === 'owner' ||
        (p.account_role === 'admin' && p.branch_scope_restricted !== true);
      if (unrestricted) return true;
      if (allowedScope === null) return true;
      if (allowedScope.length === 0) return false;
      const userBranches = branchByUser.get(p.user_id);
      if (!userBranches) return false;
      return allowedScope.some((b) => userBranches.has(b));
    })
    .map((p) => ({
      user_id: p.user_id,
      full_name: p.full_name,
      account_role: p.account_role,
      is_unrestricted:
        p.account_role === 'owner' ||
        (p.account_role === 'admin' && p.branch_scope_restricted !== true),
    }));
}

async function hydrateLeads(
  ctx: BranchAccountContext,
  rows: Lead[],
): Promise<HydratedLead[]> {
  if (rows.length === 0) return [];

  const contactIds = Array.from(new Set(rows.map((r) => r.contact_id)));
  const vehicleIds = Array.from(
    new Set(rows.map((r) => r.vehicle_id).filter((v): v is string => Boolean(v))),
  );
  const branchIds = Array.from(
    new Set(rows.map((r) => r.branch_id).filter((v): v is string => Boolean(v))),
  );
  const categoryIds = Array.from(
    new Set(
      rows.map((r) => r.service_category_id).filter((v): v is string => Boolean(v)),
    ),
  );

  const leadIds = rows.map((r) => r.id);
  const assigneeIds = Array.from(
    new Set(
      rows.map((r) => r.assigned_user_id).filter((v): v is string => Boolean(v)),
    ),
  );

  const [contactsRes, vehiclesRes, branchesRes, categoriesRes, followUpsRes, assigneesRes] =
    await Promise.all([
      contactIds.length > 0
        ? ctx.supabase
            .from('contacts')
            .select('id, phone, phone_normalized, name, email, created_at, updated_at')
            .eq('account_id', ctx.accountId)
            .in('id', contactIds)
        : Promise.resolve({ data: [], error: null }),
      vehicleIds.length > 0
        ? ctx.supabase
            .from('vehicles')
            .select(
              'id, registration_number, registration_normalized, make, model, variant, model_year, fuel_type',
            )
            .eq('account_id', ctx.accountId)
            .in('id', vehicleIds)
        : Promise.resolve({ data: [], error: null }),
      branchIds.length > 0
        ? ctx.supabase
            .from('branches')
            .select('id, code, name, city')
            .eq('account_id', ctx.accountId)
            .in('id', branchIds)
        : Promise.resolve({ data: [], error: null }),
      categoryIds.length > 0
        ? ctx.supabase
            .from('service_categories')
            .select('id, slug, name')
            .eq('account_id', ctx.accountId)
            .in('id', categoryIds)
        : Promise.resolve({ data: [], error: null }),
      leadIds.length > 0
        ? ctx.supabase
            .from('follow_up_tasks')
            .select('lead_id, due_at')
            .eq('account_id', ctx.accountId)
            .eq('status', 'pending')
            .in('lead_id', leadIds)
            .order('due_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      assigneeIds.length > 0
        ? ctx.supabase
            .from('profiles')
            .select('user_id, full_name')
            .eq('account_id', ctx.accountId)
            .in('user_id', assigneeIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (contactsRes.error) throw mapPostgresError(contactsRes.error, 'Failed to load contacts');
  if (vehiclesRes.error) throw mapPostgresError(vehiclesRes.error, 'Failed to load vehicles');
  if (branchesRes.error) throw mapPostgresError(branchesRes.error, 'Failed to load branches');
  if (categoriesRes.error) {
    throw mapPostgresError(categoriesRes.error, 'Failed to load service categories');
  }
  if (followUpsRes.error) {
    throw mapPostgresError(followUpsRes.error, 'Failed to load follow-up schedule');
  }
  if (assigneesRes.error) {
    throw mapPostgresError(assigneesRes.error, 'Failed to load assignees');
  }

  const contactMap = new Map(
    ((contactsRes.data ?? []) as CustomerSummary[]).map((c) => [c.id, c]),
  );
  const vehicleMap = new Map(
    ((vehiclesRes.data ?? []) as HydratedLead['vehicle'][]).map((v) => [v!.id, v]),
  );
  const branchMap = new Map(
    ((branchesRes.data ?? []) as HydratedLead['branch'][]).map((b) => [b!.id, b]),
  );
  const categoryMap = new Map(
    ((categoriesRes.data ?? []) as HydratedLead['service_category_ref'][]).map((s) => [
      s!.id,
      s,
    ]),
  );
  const nextFollowUpMap = new Map<string, string>();
  for (const task of (followUpsRes.data ?? []) as { lead_id: string; due_at: string }[]) {
    if (!nextFollowUpMap.has(task.lead_id)) {
      nextFollowUpMap.set(task.lead_id, task.due_at);
    }
  }
  const assigneeMap = new Map(
    ((assigneesRes.data ?? []) as { user_id: string; full_name: string | null }[]).map((p) => [
      p.user_id,
      p.full_name,
    ]),
  );

  return rows.map((row) => ({
    ...row,
    contact: contactMap.get(row.contact_id) ?? null,
    vehicle: row.vehicle_id ? (vehicleMap.get(row.vehicle_id) ?? null) : null,
    branch: row.branch_id ? (branchMap.get(row.branch_id) ?? null) : null,
    service_category_ref: row.service_category_id
      ? (categoryMap.get(row.service_category_id) ?? null)
      : null,
    assigned_user_name: row.assigned_user_id
      ? (assigneeMap.get(row.assigned_user_id) ?? null)
      : null,
    next_follow_up_at: nextFollowUpMap.get(row.id) ?? null,
  }));
}

export async function listLeads(
  ctx: BranchAccountContext,
  searchParams: URLSearchParams,
): Promise<PaginatedResult<HydratedLead>> {
  const { page, pageSize, from, to } = parsePagination(searchParams);

  const branchId = optionalUuid(searchParams.get('branch_id') ?? undefined, 'branch_id');
  if (branchId) {
    assertCanAccessBranch(ctx, branchId);
  }

  const assignedRaw = searchParams.get('assigned_user_id');
  const unassignedOnly = assignedRaw === 'unassigned';
  const assignedUserId =
    assignedRaw && !unassignedOnly
      ? assertUuid(assignedRaw, 'assigned_user_id')
      : undefined;

  const status = optionalEnum(
    searchParams.get('status') ?? undefined,
    LEAD_STATUSES,
    'status',
  );
  const source = optionalEnum(
    searchParams.get('source') ?? undefined,
    LEAD_SOURCES,
    'source',
  );
  const channel = optionalEnum(
    searchParams.get('channel') ?? undefined,
    LEAD_CHANNELS,
    'channel',
  );
  const priority = optionalEnum(
    searchParams.get('priority') ?? undefined,
    LEAD_PRIORITIES,
    'priority',
  );
  const serviceCategoryId = optionalUuid(
    searchParams.get('service_category_id') ?? undefined,
    'service_category_id',
  );
  const serviceCategorySlug = optionalString(
    searchParams.get('service_category') ?? undefined,
    'service_category',
    80,
  );
  const followUpStatus = optionalEnum(
    searchParams.get('follow_up_status') ?? undefined,
    FOLLOW_UP_FILTER_MODES,
    'follow_up_status',
  );
  const dateFrom = optionalIsoTimestamp(
    searchParams.get('date_from') ?? undefined,
    'date_from',
  );
  const dateTo = optionalIsoTimestamp(
    searchParams.get('date_to') ?? undefined,
    'date_to',
  );

  const sortByRaw = searchParams.get('sort_by') ?? 'created_at';
  if (!(SORT_COLUMNS as readonly string[]).includes(sortByRaw)) {
    throw new CrmApiError(
      'bad_request',
      `sort_by must be one of: ${SORT_COLUMNS.join(', ')}`,
      400,
    );
  }
  const sortOrderRaw = searchParams.get('sort_order') ?? 'desc';
  if (sortOrderRaw !== 'asc' && sortOrderRaw !== 'desc') {
    throw new CrmApiError('bad_request', 'sort_order must be asc or desc', 400);
  }
  const ascending = sortOrderRaw === 'asc';

  const rawSearch = (searchParams.get('q') ?? searchParams.get('search') ?? '').trim();

  // Restricted users without any branch grants cannot see any leads.
  if (!ctx.isUnrestrictedAdmin && ctx.authorizedBranchIds.length === 0) {
    return {
      items: [],
      pagination: { page, page_size: pageSize, total: 0, total_pages: 0 },
    };
  }

  let matchedContactIds: string[] = [];
  let matchedVehicleIds: string[] = [];
  let sanitizedSearch = '';
  if (rawSearch) {
    sanitizedSearch = sanitizePostgrestPattern(rawSearch);
    const digits = rawSearch.replace(/\D/g, '');
    const alnum = rawSearch.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

    const contactClauses: string[] = [];
    if (sanitizedSearch) contactClauses.push(`name.ilike.%${sanitizedSearch}%`);
    if (digits.length >= 3) contactClauses.push(`phone_normalized.ilike.%${digits}%`);

    const vehicleClauses: string[] = [];
    if (alnum.length >= 2) {
      vehicleClauses.push(`registration_normalized.ilike.%${alnum}%`);
    }
    if (sanitizedSearch) {
      vehicleClauses.push(`make.ilike.%${sanitizedSearch}%`);
      vehicleClauses.push(`model.ilike.%${sanitizedSearch}%`);
    }

    const [cSearch, vSearch] = await Promise.all([
      contactClauses.length > 0
        ? ctx.supabase
            .from('contacts')
            .select('id')
            .eq('account_id', ctx.accountId)
            .or(contactClauses.join(','))
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
      vehicleClauses.length > 0
        ? ctx.supabase
            .from('vehicles')
            .select('id')
            .eq('account_id', ctx.accountId)
            .or(vehicleClauses.join(','))
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (cSearch.error) throw mapPostgresError(cSearch.error, 'Lead search failed');
    if (vSearch.error) throw mapPostgresError(vSearch.error, 'Lead search failed');

    matchedContactIds = ((cSearch.data ?? []) as { id: string }[]).map((r) => r.id);
    matchedVehicleIds = ((vSearch.data ?? []) as { id: string }[]).map((r) => r.id);
  }

  let followUpLeadIds: string[] | null = null;
  if (followUpStatus) {
    let taskQuery = ctx.supabase
      .from('follow_up_tasks')
      .select('lead_id')
      .eq('account_id', ctx.accountId)
      .eq('status', 'pending')
      .limit(1000);

    if (followUpStatus === 'overdue') {
      taskQuery = taskQuery.lt('due_at', new Date().toISOString());
    }

    const { data: taskRows, error: taskErr } = await taskQuery;
    if (taskErr) throw mapPostgresError(taskErr, 'Failed to filter by follow-up status');

    followUpLeadIds = Array.from(
      new Set(((taskRows ?? []) as { lead_id: string }[]).map((t) => t.lead_id)),
    );

    if (
      (followUpStatus === 'pending' || followUpStatus === 'overdue') &&
      followUpLeadIds.length === 0
    ) {
      return {
        items: [],
        pagination: { page, page_size: pageSize, total: 0, total_pages: 0 },
      };
    }
  }

  let query = ctx.supabase
    .from('leads')
    .select('*', { count: 'exact' })
    .eq('account_id', ctx.accountId);

  if (branchId) {
    query = query.eq('branch_id', branchId);
  } else if (!ctx.isUnrestrictedAdmin) {
    query = query.in('branch_id', ctx.authorizedBranchIds);
  }

  if (unassignedOnly) {
    query = query.is('assigned_user_id', null);
  } else if (assignedUserId) {
    query = query.eq('assigned_user_id', assignedUserId);
  }

  if (status) query = query.eq('status', status);
  if (source) query = query.eq('source', source);
  if (channel) query = query.eq('channel', channel);
  if (priority) query = query.eq('priority', priority);
  if (serviceCategoryId) query = query.eq('service_category_id', serviceCategoryId);
  if (serviceCategorySlug) query = query.eq('service_category', serviceCategorySlug);
  if (dateFrom) query = query.gte('created_at', dateFrom);
  if (dateTo) query = query.lte('created_at', dateTo);

  if (followUpLeadIds) {
    if (followUpStatus === 'none') {
      if (followUpLeadIds.length > 0) {
        query = query.not('id', 'in', `(${followUpLeadIds.join(',')})`);
      }
    } else {
      query = query.in('id', followUpLeadIds);
    }
  }

  if (rawSearch) {
    const orParts: string[] = [];
    if (sanitizedSearch) {
      orParts.push(`title.ilike.%${sanitizedSearch}%`);
    }
    if (matchedContactIds.length > 0) {
      orParts.push(`contact_id.in.(${matchedContactIds.join(',')})`);
    }
    if (matchedVehicleIds.length > 0) {
      orParts.push(`vehicle_id.in.(${matchedVehicleIds.join(',')})`);
    }
    if (orParts.length === 0) {
      return {
        items: [],
        pagination: { page, page_size: pageSize, total: 0, total_pages: 0 },
      };
    }
    query = query.or(orParts.join(','));
  }

  if (sortByRaw === 'priority') {
    query = query
      .order('priority', { ascending })
      .order('lead_score', { ascending: false })
      .order('created_at', { ascending: false });
  } else {
    query = query
      .order(sortByRaw, { ascending, nullsFirst: false })
      .order('created_at', { ascending: false });
  }

  const { data, error, count } = await query.range(from, to);
  if (error) throw mapPostgresError(error, 'Failed to list leads');

  const leads = (data ?? []) as Lead[];
  const items = await hydrateLeads(ctx, leads);
  const total = count ?? items.length;
  return {
    items,
    pagination: {
      page,
      page_size: pageSize,
      total,
      total_pages: total === 0 ? 0 : Math.ceil(total / pageSize),
    },
  };
}

export async function createLeadBundle(
  ctx: BranchAccountContext,
  body: Record<string, unknown>,
  headerIdempotencyKey: string | null,
): Promise<{
  lead: HydratedLead;
  lead_id: string;
  contact_id: string;
  vehicle_id: string | null;
  attribution_id: string | null;
  conversation_id: string | null;
  created: boolean;
}> {
  const title = requireNonEmptyString(body.title, 'title', 240);
  const contactId = optionalUuid(body.contact_id, 'contact_id');
  const rawPhone = body.phone;
  const normalizedPhone =
    rawPhone !== undefined && rawPhone !== null && String(rawPhone).trim() !== ''
      ? normalizeCrmPhone(rawPhone, 'phone')
      : undefined;

  if (!contactId && !normalizedPhone) {
    throw new CrmApiError(
      'bad_request',
      'Either contact_id or a valid phone number is required',
      400,
    );
  }

  const branchId = optionalUuid(body.branch_id, 'branch_id') ?? null;
  if (branchId) {
    assertCanAccessBranch(ctx, branchId);
    const inAccount = await verifyBranchInAccount(ctx.supabase, ctx.accountId, branchId);
    if (!inAccount) {
      throw new CrmApiError('bad_request', 'branch_id does not belong to this account', 400);
    }
  } else if (!ctx.isUnrestrictedAdmin) {
    throw new CrmApiError(
      'bad_request',
      'branch_id is required for branch-restricted staff',
      400,
    );
  }

  const assignedUserId = optionalUuid(body.assigned_user_id, 'assigned_user_id') ?? null;
  if (assignedUserId) {
    await verifyAssigneeInAccountAndBranch(ctx, assignedUserId, branchId);
  }

  const serviceCategoryId =
    optionalUuid(body.service_category_id, 'service_category_id') ?? null;
  const serviceCategory =
    optionalString(body.service_category, 'service_category', 80) ?? undefined;
  const vehicleId = optionalUuid(body.vehicle_id, 'vehicle_id') ?? null;
  const vehicleRegistration = optionalString(
    body.vehicle_registration,
    'vehicle_registration',
    40,
  );
  const vehicleVin = optionalString(body.vehicle_vin, 'vehicle_vin', 40);
  const vehicleMake = optionalString(body.vehicle_make, 'vehicle_make', 80);
  const vehicleModel = optionalString(body.vehicle_model, 'vehicle_model', 80);
  const vehicleVariant = optionalString(body.vehicle_variant, 'vehicle_variant', 80);
  const vehicleModelYear = optionalNumber(body.vehicle_model_year, 'vehicle_model_year', {
    integer: true,
    min: 1950,
    max: 2100,
  });
  const vehicleFuelType =
    body.vehicle_fuel_type !== undefined && body.vehicle_fuel_type !== null
      ? assertFuelType(body.vehicle_fuel_type, 'vehicle_fuel_type')
      : undefined;
  const vehicleOdometerKm = optionalNumber(
    body.vehicle_odometer_km,
    'vehicle_odometer_km',
    { integer: true, min: 0, max: 5_000_000 },
  );
  const vehicleNotes = optionalString(body.vehicle_notes, 'vehicle_notes', 2000);

  const contactName = optionalString(body.contact_name, 'contact_name', 160);
  const email = optionalEmail(body.email, 'email');
  const description = optionalString(body.description, 'description', 4000);
  const customerComplaint = optionalString(
    body.customer_complaint,
    'customer_complaint',
    4000,
  );
  const requestedService = optionalString(
    body.requested_service,
    'requested_service',
    1000,
  );
  const priority: LeadPriority =
    optionalEnum(body.priority, LEAD_PRIORITIES, 'priority') ?? 'warm';
  const leadScore =
    optionalNumber(body.lead_score, 'lead_score', {
      integer: true,
      min: 0,
      max: 100,
    }) ?? 0;
  const estimatedValue = optionalNumber(body.estimated_value, 'estimated_value', {
    min: 0,
    max: 100_000_000,
  });
  const estimatedCurrency = optionalString(
    body.estimated_currency,
    'estimated_currency',
    3,
  )?.toUpperCase();
  if (estimatedCurrency && !CURRENCY_RE.test(estimatedCurrency)) {
    throw new CrmApiError(
      'bad_request',
      'estimated_currency must be a 3-letter ISO currency code',
      400,
    );
  }

  const preferredAppointmentAt = optionalIsoTimestamp(
    body.preferred_appointment_at,
    'preferred_appointment_at',
  );
  const pickupDropRequested =
    optionalBoolean(body.pickup_drop_requested, 'pickup_drop_requested') ?? false;
  const source: LeadSource =
    optionalEnum(body.source, LEAD_SOURCES, 'source') ?? 'unknown';
  const channel: LeadChannel =
    optionalEnum(body.channel, LEAD_CHANNELS, 'channel') ?? 'unknown';
  const sourceProvider = optionalString(body.source_provider, 'source_provider', 80);
  const internalNotes = optionalString(body.internal_notes, 'internal_notes', 4000);
  const attribution = validateAttributionInput(body.attribution);
  const idempotencyKey =
    headerIdempotencyKey ?? optionalString(body.idempotency_key, 'idempotency_key', 160);

  const payload: Record<string, unknown> = {
    title,
    contact_id: contactId ?? null,
    phone: normalizedPhone ?? null,
    contact_name: contactName ?? null,
    email: email ?? null,
    branch_id: branchId,
    assigned_user_id: assignedUserId,
    service_category_id: serviceCategoryId,
    service_category: serviceCategory ?? 'general',
    vehicle_id: vehicleId,
    vehicle_registration: vehicleRegistration ?? null,
    vehicle_vin: vehicleVin ?? null,
    vehicle_make: vehicleMake ?? null,
    vehicle_model: vehicleModel ?? null,
    vehicle_variant: vehicleVariant ?? null,
    vehicle_model_year: vehicleModelYear ?? null,
    vehicle_fuel_type: vehicleFuelType ?? null,
    vehicle_odometer_km: vehicleOdometerKm ?? null,
    vehicle_notes: vehicleNotes ?? null,
    description: description ?? null,
    customer_complaint: customerComplaint ?? null,
    requested_service: requestedService ?? null,
    priority,
    lead_score: leadScore,
    estimated_value: estimatedValue ?? null,
    estimated_currency: estimatedCurrency ?? 'INR',
    preferred_appointment_at: preferredAppointmentAt ?? null,
    pickup_drop_requested: pickupDropRequested,
    source,
    channel,
    source_provider: sourceProvider ?? null,
    internal_notes: internalNotes ?? null,
    idempotency_key: idempotencyKey ?? null,
    attribution: attribution ?? null,
  };

  const { data: rpcResult, error } = await ctx.supabase.rpc('create_lead_bundle', {
    p_payload: payload,
  });

  if (error) throw mapPostgresError(error, 'Failed to create lead');
  const result = rpcResult as {
    lead_id: string;
    contact_id: string;
    vehicle_id: string | null;
    attribution_id?: string | null;
    conversation_id?: string | null;
    created: boolean;
  };

  const lead = await fetchAccessibleLead(ctx, result.lead_id);
  const [hydrated] = await hydrateLeads(ctx, [lead]);

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: result.created ? 'lead.create' : 'lead.create_idempotent_replay',
    entityType: 'lead',
    entityId: result.lead_id,
    branchId: lead.branch_id,
    metadata: { source, channel, has_vehicle: Boolean(result.vehicle_id) },
  });

  return {
    lead: hydrated,
    lead_id: result.lead_id,
    contact_id: result.contact_id,
    vehicle_id: result.vehicle_id,
    attribution_id: result.attribution_id ?? null,
    conversation_id: result.conversation_id ?? null,
    created: result.created,
  };
}

export async function getLeadDetail(
  ctx: BranchAccountContext,
  leadId: string,
): Promise<LeadDetailResponse> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const [hydrated] = await hydrateLeads(ctx, [lead]);

  const attrIds = [
    lead.first_touch_attribution_id,
    lead.last_touch_attribution_id,
  ].filter((v): v is string => Boolean(v));

  const [attrRes, convRes, conversionsRes, tasksRes] = await Promise.all([
    attrIds.length > 0
      ? ctx.supabase
          .from('lead_attributions')
          .select('*')
          .eq('account_id', ctx.accountId)
          .in('id', attrIds)
      : Promise.resolve({ data: [], error: null }),
    ctx.supabase
      .from('lead_conversations')
      .select('*')
      .eq('account_id', ctx.accountId)
      .eq('lead_id', lead.id)
      .order('is_primary', { ascending: false })
      .order('created_at', { ascending: true }),
    ctx.supabase
      .from('lead_conversions')
      .select('*')
      .eq('account_id', ctx.accountId)
      .eq('lead_id', lead.id)
      .order('created_at', { ascending: true }),
    ctx.supabase
      .from('follow_up_tasks')
      .select('id, status, due_at')
      .eq('account_id', ctx.accountId)
      .eq('lead_id', lead.id)
      .eq('status', 'pending')
      .order('due_at', { ascending: true }),
  ]);

  if (attrRes.error) throw mapPostgresError(attrRes.error, 'Failed to load attributions');
  if (convRes.error) throw mapPostgresError(convRes.error, 'Failed to load conversations');
  if (conversionsRes.error) {
    throw mapPostgresError(conversionsRes.error, 'Failed to load conversions');
  }
  if (tasksRes.error) throw mapPostgresError(tasksRes.error, 'Failed to load follow-up summary');

  const attrMap = new Map(
    ((attrRes.data ?? []) as LeadAttribution[]).map((a) => [a.id, a]),
  );
  const pendingTasks = (tasksRes.data ?? []) as { id: string; due_at: string }[];
  const nowMs = Date.now();
  const overdueCount = pendingTasks.filter((t) => Date.parse(t.due_at) < nowMs).length;

  return {
    lead: hydrated,
    first_touch_attribution: lead.first_touch_attribution_id
      ? (attrMap.get(lead.first_touch_attribution_id) ?? null)
      : null,
    last_touch_attribution: lead.last_touch_attribution_id
      ? (attrMap.get(lead.last_touch_attribution_id) ?? null)
      : null,
    conversations: (convRes.data ?? []) as LeadConversationLink[],
    conversions: (conversionsRes.data ?? []) as LeadConversion[],
    follow_up_summary: {
      pending_count: pendingTasks.length,
      overdue_count: overdueCount,
      next_due_at: pendingTasks[0]?.due_at ?? null,
    },
  };
}

export async function updateLead(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
): Promise<HydratedLead> {
  if ('contact_id' in body) {
    throw new CrmApiError(
      'bad_request',
      'contact_id is immutable after lead creation',
      400,
    );
  }
  if ('status' in body) {
    throw new CrmApiError(
      'bad_request',
      'Use POST /api/crm/leads/[id]/status (or /convert for converted) to change lead status',
      400,
    );
  }
  if ('branch_id' in body) {
    throw new CrmApiError(
      'bad_request',
      'Use POST /api/crm/leads/[id]/transfer to move a lead across branches',
      400,
    );
  }

  const existing = await fetchAccessibleLead(ctx, leadId);
  const updates: Record<string, unknown> = {};

  if ('title' in body) updates.title = requireNonEmptyString(body.title, 'title', 240);
  if ('description' in body) {
    updates.description = optionalString(body.description, 'description', 4000) ?? null;
  }
  if ('customer_complaint' in body) {
    updates.customer_complaint =
      optionalString(body.customer_complaint, 'customer_complaint', 4000) ?? null;
  }
  if ('requested_service' in body) {
    updates.requested_service =
      optionalString(body.requested_service, 'requested_service', 1000) ?? null;
  }
  if ('priority' in body) updates.priority = assertLeadPriority(body.priority);
  if ('lead_score' in body) {
    updates.lead_score = optionalNumber(body.lead_score, 'lead_score', {
      integer: true,
      min: 0,
      max: 100,
    });
  }
  if ('estimated_value' in body) {
    updates.estimated_value =
      optionalNumber(body.estimated_value, 'estimated_value', {
        min: 0,
        max: 100_000_000,
      }) ?? null;
  }
  if ('estimated_currency' in body) {
    const currency = requireNonEmptyString(
      body.estimated_currency,
      'estimated_currency',
      3,
    ).toUpperCase();
    if (!CURRENCY_RE.test(currency)) {
      throw new CrmApiError(
        'bad_request',
        'estimated_currency must be a 3-letter ISO code',
        400,
      );
    }
    updates.estimated_currency = currency;
  }
  if ('preferred_appointment_at' in body) {
    updates.preferred_appointment_at =
      optionalIsoTimestamp(
        body.preferred_appointment_at,
        'preferred_appointment_at',
      ) ?? null;
  }
  if ('pickup_drop_requested' in body) {
    updates.pickup_drop_requested = optionalBoolean(
      body.pickup_drop_requested,
      'pickup_drop_requested',
    );
  }
  if ('service_category_id' in body) {
    const catId = optionalUuid(body.service_category_id, 'service_category_id') ?? null;
    if (catId) {
      const { data: cat, error: catErr } = await ctx.supabase
        .from('service_categories')
        .select('id, slug')
        .eq('account_id', ctx.accountId)
        .eq('id', catId)
        .maybeSingle();
      if (catErr) throw mapPostgresError(catErr, 'Failed to verify service category');
      if (!cat) {
        throw new CrmApiError(
          'bad_request',
          'service_category_id does not belong to this account',
          400,
        );
      }
      updates.service_category_id = cat.id;
      updates.service_category = cat.slug;
    } else {
      updates.service_category_id = null;
    }
  }
  if ('service_category' in body && !('service_category_id' in body)) {
    updates.service_category =
      optionalString(body.service_category, 'service_category', 80) ?? 'general';
  }
  if ('vehicle_id' in body) {
    const vId = optionalUuid(body.vehicle_id, 'vehicle_id') ?? null;
    if (vId) {
      const { data: veh, error: vehErr } = await ctx.supabase
        .from('vehicles')
        .select('id, contact_id')
        .eq('account_id', ctx.accountId)
        .eq('id', vId)
        .maybeSingle();
      if (vehErr) throw mapPostgresError(vehErr, 'Failed to verify vehicle');
      if (!veh || veh.contact_id !== existing.contact_id) {
        throw new CrmApiError(
          'bad_request',
          'vehicle_id must belong to the lead customer in this account',
          400,
        );
      }
    }
    updates.vehicle_id = vId;
  }

  if (Object.keys(updates).length === 0) {
    throw new CrmApiError('bad_request', 'No valid updatable fields provided', 400);
  }

  const { data, error } = await ctx.supabase
    .from('leads')
    .update(updates)
    .eq('account_id', ctx.accountId)
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to update lead');
  const [hydrated] = await hydrateLeads(ctx, [data as Lead]);

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.update',
    entityType: 'lead',
    entityId: existing.id,
    branchId: existing.branch_id,
    metadata: { fields: Object.keys(updates).join(',') },
  });

  return hydrated;
}

export async function assignLead(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
): Promise<HydratedLead> {
  const existing = await fetchAccessibleLead(ctx, leadId);
  const assignedUserId = optionalUuid(body.assigned_user_id, 'assigned_user_id') ?? null;

  if (assignedUserId) {
    await verifyAssigneeInAccountAndBranch(ctx, assignedUserId, existing.branch_id);
  }

  const { data, error } = await ctx.supabase
    .from('leads')
    .update({ assigned_user_id: assignedUserId })
    .eq('account_id', ctx.accountId)
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to assign lead');

  await ctx.supabase.from('lead_activities').insert({
    account_id: ctx.accountId,
    lead_id: existing.id,
    contact_id: existing.contact_id,
    activity_type: 'system',
    summary: assignedUserId
      ? `Lead assigned to user ${assignedUserId}`
      : 'Lead unassigned',
    created_by_user_id: ctx.userId,
  });

  const [hydrated] = await hydrateLeads(ctx, [data as Lead]);

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.assign',
    entityType: 'lead',
    entityId: existing.id,
    branchId: existing.branch_id,
    metadata: { assigned_user_id: assignedUserId },
  });

  return hydrated;
}

export async function transitionLeadStatus(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
): Promise<HydratedLead> {
  const existing = await fetchAccessibleLead(ctx, leadId);
  const nextStatus: LeadStatus = assertLeadStatus(body.status, 'status');
  const reason = optionalString(body.reason, 'reason', 1000) ?? null;
  const lostReason = optionalString(body.lost_reason, 'lost_reason', 500) ?? null;

  if (nextStatus === 'converted') {
    throw new CrmApiError(
      'bad_request',
      'Use POST /api/crm/leads/[id]/convert to record a conversion',
      400,
    );
  }
  if (nextStatus === 'lost' && !lostReason && !reason) {
    throw new CrmApiError(
      'bad_request',
      'lost_reason is required when marking a lead as lost',
      400,
    );
  }
  if (existing.status === 'lost' && nextStatus !== 'lost' && !reason) {
    throw new CrmApiError(
      'bad_request',
      'reason is required when reopening a lost lead',
      400,
    );
  }

  const updatePayload: Record<string, unknown> = {
    status: nextStatus,
    status_change_reason: reason ?? lostReason ?? null,
  };
  if (nextStatus === 'lost') {
    updatePayload.lost_reason = lostReason ?? reason;
  } else if (existing.status === 'lost') {
    updatePayload.lost_reason = null;
  }

  const { data, error } = await ctx.supabase
    .from('leads')
    .update(updatePayload)
    .eq('account_id', ctx.accountId)
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to change lead status');

  const [hydrated] = await hydrateLeads(ctx, [data as Lead]);

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.status_change',
    entityType: 'lead',
    entityId: existing.id,
    branchId: existing.branch_id,
    metadata: { from: existing.status, to: nextStatus },
  });

  return hydrated;
}

export async function transferLeadBranch(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
): Promise<HydratedLead> {
  const existing = await fetchAccessibleLead(ctx, leadId);
  const targetBranchId = assertUuid(body.target_branch_id, 'target_branch_id');
  const reason = requireNonEmptyString(body.reason, 'reason', 1000);
  const newAssigneeUserId =
    optionalUuid(body.new_assignee_user_id, 'new_assignee_user_id') ?? null;

  assertCanAccessBranch(ctx, targetBranchId);

  const { error } = await ctx.supabase.rpc('transfer_lead_branch', {
    p_lead_id: existing.id,
    p_target_branch_id: targetBranchId,
    p_reason: reason,
    p_new_assignee_user_id: newAssigneeUserId,
  });

  if (error) throw mapPostgresError(error, 'Failed to transfer lead branch');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.transfer_branch',
    entityType: 'lead',
    entityId: existing.id,
    branchId: targetBranchId,
    metadata: {
      from_branch_id: existing.branch_id,
      to_branch_id: targetBranchId,
      new_assignee_user_id: newAssigneeUserId,
    },
  });

  // Reload if caller still has access to target branch; unrestricted admins always do,
  // and restricted agents must have access to targetBranchId per assertCanAccessBranch above.
  const updated = await fetchAccessibleLead(ctx, existing.id);
  const [hydrated] = await hydrateLeads(ctx, [updated]);
  return hydrated;
}

export async function listLeadActivities(
  ctx: BranchAccountContext,
  leadId: string,
  searchParams: URLSearchParams,
): Promise<PaginatedResult<LeadActivity>> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const { page, pageSize, from, to } = parsePagination(searchParams);

  const { data, error, count } = await ctx.supabase
    .from('lead_activities')
    .select('*', { count: 'exact' })
    .eq('account_id', ctx.accountId)
    .eq('lead_id', lead.id)
    .order('occurred_at', { ascending: false })
    .range(from, to);

  if (error) throw mapPostgresError(error, 'Failed to list lead activities');

  const items = (data ?? []) as LeadActivity[];
  const total = count ?? items.length;
  return {
    items,
    pagination: {
      page,
      page_size: pageSize,
      total,
      total_pages: total === 0 ? 0 : Math.ceil(total / pageSize),
    },
  };
}

export async function addLeadActivity(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
  headerIdempotencyKey: string | null,
): Promise<LeadActivity> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const activityType = assertLeadActivityType(body.activity_type, 'activity_type');
  const summary = requireNonEmptyString(body.summary, 'summary', 4000);
  const occurredAt =
    optionalIsoTimestamp(body.occurred_at, 'occurred_at') ?? new Date().toISOString();
  const idempotencyKey =
    headerIdempotencyKey ?? optionalString(body.idempotency_key, 'idempotency_key', 160);

  if (idempotencyKey) {
    const { data: existing, error: exErr } = await ctx.supabase
      .from('lead_activities')
      .select('*')
      .eq('account_id', ctx.accountId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    if (exErr) throw mapPostgresError(exErr, 'Failed to check activity idempotency');
    if (existing) return existing as LeadActivity;
  }

  const { data, error } = await ctx.supabase
    .from('lead_activities')
    .insert({
      account_id: ctx.accountId,
      lead_id: lead.id,
      contact_id: lead.contact_id,
      activity_type: activityType,
      summary,
      occurred_at: occurredAt,
      idempotency_key: idempotencyKey ?? null,
      created_by_user_id: ctx.userId,
    })
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to create lead activity');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.activity_add',
    entityType: 'lead_activity',
    entityId: (data as LeadActivity).id,
    branchId: lead.branch_id,
    metadata: { lead_id: lead.id, activity_type: activityType },
  });

  return data as LeadActivity;
}

export async function listLeadAttributions(
  ctx: BranchAccountContext,
  leadId: string,
): Promise<LeadAttribution[]> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const { data, error } = await ctx.supabase
    .from('lead_attributions')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('lead_id', lead.id)
    .order('observed_at', { ascending: true });

  if (error) throw mapPostgresError(error, 'Failed to list lead attributions');
  return (data ?? []) as LeadAttribution[];
}

export async function listLeadHistory(
  ctx: BranchAccountContext,
  leadId: string,
): Promise<LeadStatusHistoryEntry[]> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const { data, error } = await ctx.supabase
    .from('lead_status_history')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('lead_id', lead.id)
    .order('changed_at', { ascending: true });

  if (error) throw mapPostgresError(error, 'Failed to list lead status history');
  return (data ?? []) as LeadStatusHistoryEntry[];
}

export async function listLeadConversations(
  ctx: BranchAccountContext,
  leadId: string,
): Promise<LeadConversationLink[]> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const { data, error } = await ctx.supabase
    .from('lead_conversations')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('lead_id', lead.id)
    .order('is_primary', { ascending: false })
    .order('created_at', { ascending: true });

  if (error) throw mapPostgresError(error, 'Failed to list lead conversations');
  return (data ?? []) as LeadConversationLink[];
}

export async function linkLeadConversation(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
): Promise<LeadConversationLink> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const conversationId = assertUuid(body.conversation_id, 'conversation_id');
  const isPrimary = optionalBoolean(body.is_primary, 'is_primary') ?? false;

  const { data: conv, error: convErr } = await ctx.supabase
    .from('conversations')
    .select('id, contact_id')
    .eq('account_id', ctx.accountId)
    .eq('id', conversationId)
    .maybeSingle();

  if (convErr) throw mapPostgresError(convErr, 'Failed to verify conversation');
  if (!conv) {
    throw new CrmApiError('not_found', 'Conversation not found or inaccessible', 404);
  }
  if (conv.contact_id !== lead.contact_id) {
    throw new CrmApiError(
      'bad_request',
      'Conversation contact does not match lead customer',
      400,
    );
  }

  const { data, error } = await ctx.supabase
    .from('lead_conversations')
    .upsert(
      {
        account_id: ctx.accountId,
        lead_id: lead.id,
        contact_id: lead.contact_id,
        conversation_id: conversationId,
        is_primary: isPrimary,
        linked_by_user_id: ctx.userId,
      },
      { onConflict: 'account_id,lead_id,conversation_id' },
    )
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to link conversation to lead');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.conversation_link',
    entityType: 'lead_conversation',
    entityId: (data as LeadConversationLink).id,
    branchId: lead.branch_id,
    metadata: { lead_id: lead.id, conversation_id: conversationId, is_primary: isPrimary },
  });

  return data as LeadConversationLink;
}

export async function recordLeadConversion(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
  headerIdempotencyKey: string | null,
): Promise<LeadConversion> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  if (!lead.branch_id) {
    throw new CrmApiError(
      'bad_request',
      'Lead must have a branch_id before recording a conversion',
      400,
    );
  }

  const conversionType = assertConversionType(body.conversion_type, 'conversion_type');
  const actualRevenue = optionalNumber(body.actual_revenue, 'actual_revenue', {
    min: 0,
    max: 1_000_000_000,
  });
  if (actualRevenue === undefined || actualRevenue === null) {
    throw new CrmApiError('bad_request', 'actual_revenue is required', 400);
  }

  const currency = (
    optionalString(body.currency, 'currency', 3) ?? 'INR'
  ).toUpperCase();
  if (!CURRENCY_RE.test(currency)) {
    throw new CrmApiError('bad_request', 'currency must be a 3-letter ISO code', 400);
  }

  const invoiceReference =
    optionalString(body.invoice_reference, 'invoice_reference', 160) ?? null;
  const notes = optionalString(body.notes, 'notes', 2000) ?? null;
  const externalConversionId =
    optionalString(body.external_conversion_id, 'external_conversion_id', 200) ?? null;
  const convertedAt =
    optionalIsoTimestamp(body.converted_at, 'converted_at') ?? new Date().toISOString();
  const idempotencyKey =
    headerIdempotencyKey ??
    optionalString(body.idempotency_key, 'idempotency_key', 160) ??
    null;

  const { data: conversionId, error } = await ctx.supabase.rpc(
    'record_lead_conversion',
    {
      p_lead_id: lead.id,
      p_conversion_type: conversionType,
      p_actual_revenue: actualRevenue,
      p_currency: currency,
      p_invoice_reference: invoiceReference,
      p_notes: notes,
      p_idempotency_key: idempotencyKey,
      p_external_conversion_id: externalConversionId,
      p_converted_at: convertedAt,
    },
  );

  if (error) throw mapPostgresError(error, 'Failed to record conversion');

  const { data: conversion, error: loadErr } = await ctx.supabase
    .from('lead_conversions')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', conversionId as string)
    .single();

  if (loadErr) throw mapPostgresError(loadErr, 'Failed to load recorded conversion');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.conversion_record',
    entityType: 'lead_conversion',
    entityId: (conversion as LeadConversion).id,
    branchId: lead.branch_id,
    metadata: { lead_id: lead.id, conversion_type: conversionType, currency },
  });

  return conversion as LeadConversion;
}

export async function recordLeadConversionAdjustment(
  ctx: BranchAccountContext,
  leadId: string,
  body: Record<string, unknown>,
  headerIdempotencyKey: string | null,
): Promise<LeadConversion> {
  const lead = await fetchAccessibleLead(ctx, leadId);
  const parentConversionId = assertUuid(
    body.parent_conversion_id,
    'parent_conversion_id',
  );

  const adjustmentAmount = optionalNumber(body.adjustment_amount, 'adjustment_amount', {
    min: -1_000_000_000,
    max: 1_000_000_000,
  });
  if (adjustmentAmount === undefined || adjustmentAmount === null || adjustmentAmount === 0) {
    throw new CrmApiError(
      'bad_request',
      'adjustment_amount must be a non-zero number',
      400,
    );
  }

  const notes = requireNonEmptyString(body.notes, 'notes', 2000);
  const idempotencyKey =
    headerIdempotencyKey ??
    optionalString(body.idempotency_key, 'idempotency_key', 160) ??
    null;

  // Ensure parent conversion belongs to this lead before calling the RPC.
  const { data: parent, error: parentErr } = await ctx.supabase
    .from('lead_conversions')
    .select('id, lead_id')
    .eq('account_id', ctx.accountId)
    .eq('id', parentConversionId)
    .maybeSingle();

  if (parentErr) throw mapPostgresError(parentErr, 'Failed to verify parent conversion');
  if (!parent || parent.lead_id !== lead.id) {
    throw new CrmApiError(
      'not_found',
      'Parent conversion not found for this lead',
      404,
    );
  }

  const { data: adjustmentId, error } = await ctx.supabase.rpc(
    'record_lead_conversion_adjustment',
    {
      p_parent_conversion_id: parentConversionId,
      p_adjustment_amount: adjustmentAmount,
      p_notes: notes,
      p_idempotency_key: idempotencyKey,
    },
  );

  if (error) throw mapPostgresError(error, 'Failed to record conversion adjustment');

  const { data: adjustment, error: loadErr } = await ctx.supabase
    .from('lead_conversions')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', adjustmentId as string)
    .single();

  if (loadErr) throw mapPostgresError(loadErr, 'Failed to load conversion adjustment');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'lead.conversion_adjustment',
    entityType: 'lead_conversion',
    entityId: (adjustment as LeadConversion).id,
    branchId: lead.branch_id,
    metadata: { lead_id: lead.id, parent_conversion_id: parentConversionId },
  });

  return adjustment as LeadConversion;
}
