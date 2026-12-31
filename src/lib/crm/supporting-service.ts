import {
  assertCanAccessBranch,
  type BranchAccountContext,
  verifyBranchInAccount,
} from '@/lib/auth/branch-access';
import { logCrmAudit } from './audit';
import { CrmApiError, mapPostgresError } from './errors';
import type {
  Appointment,
  CustomerSummary,
  FollowUpTask,
  PaginatedResult,
  Vehicle,
} from './types';
import { APPOINTMENT_STATUSES, FOLLOW_UP_STATUSES } from './types';
import {
  assertAppointmentStatus,
  assertFollowUpStatus,
  assertFuelType,
  assertUuid,
  optionalBoolean,
  optionalEnum,
  optionalIsoDate,
  optionalIsoTimestamp,
  optionalNumber,
  optionalString,
  optionalUuid,
  parsePagination,
  requireNonEmptyString,
} from './validation';

function sanitizeSearch(input: string): string {
  return input.replace(/[,()%_*\\]/g, ' ').trim();
}

export async function listCustomers(
  ctx: BranchAccountContext,
  searchParams: URLSearchParams,
): Promise<PaginatedResult<CustomerSummary>> {
  const { page, pageSize, from, to } = parsePagination(searchParams);
  const rawSearch = (searchParams.get('q') ?? searchParams.get('search') ?? '').trim();

  let query = ctx.supabase
    .from('contacts')
    .select('id, phone, phone_normalized, name, email, created_at, updated_at', {
      count: 'exact',
    })
    .eq('account_id', ctx.accountId)
    .order('updated_at', { ascending: false });

  if (rawSearch) {
    const clean = sanitizeSearch(rawSearch);
    const digits = rawSearch.replace(/\D/g, '');
    const parts: string[] = [];
    if (clean) {
      parts.push(`name.ilike.%${clean}%`);
      parts.push(`email.ilike.%${clean}%`);
    }
    if (digits.length >= 3) {
      parts.push(`phone_normalized.ilike.%${digits}%`);
    }
    if (parts.length === 0) {
      return {
        items: [],
        pagination: { page, page_size: pageSize, total: 0, total_pages: 0 },
      };
    }
    query = query.or(parts.join(','));
  }

  const { data, error, count } = await query.range(from, to);
  if (error) throw mapPostgresError(error, 'Failed to list customers');

  const items = (data ?? []) as CustomerSummary[];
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

export async function listVehicles(
  ctx: BranchAccountContext,
  searchParams: URLSearchParams,
): Promise<PaginatedResult<Vehicle>> {
  const { page, pageSize, from, to } = parsePagination(searchParams);
  const contactId = optionalUuid(searchParams.get('contact_id') ?? undefined, 'contact_id');
  const branchId = optionalUuid(searchParams.get('branch_id') ?? undefined, 'branch_id');
  if (branchId) assertCanAccessBranch(ctx, branchId);

  const rawSearch = (searchParams.get('q') ?? searchParams.get('search') ?? '').trim();

  let query = ctx.supabase
    .from('vehicles')
    .select('*', { count: 'exact' })
    .eq('account_id', ctx.accountId)
    .order('updated_at', { ascending: false });

  if (contactId) query = query.eq('contact_id', contactId);
  if (branchId) query = query.eq('branch_id', branchId);

  if (rawSearch) {
    const clean = sanitizeSearch(rawSearch);
    const alnum = rawSearch.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const parts: string[] = [];
    if (alnum.length >= 2) {
      parts.push(`registration_normalized.ilike.%${alnum}%`);
      parts.push(`vin_normalized.ilike.%${alnum}%`);
    }
    if (clean) {
      parts.push(`make.ilike.%${clean}%`);
      parts.push(`model.ilike.%${clean}%`);
    }
    if (parts.length === 0) {
      return {
        items: [],
        pagination: { page, page_size: pageSize, total: 0, total_pages: 0 },
      };
    }
    query = query.or(parts.join(','));
  }

  const { data, error, count } = await query.range(from, to);
  if (error) throw mapPostgresError(error, 'Failed to list vehicles');

  const items = (data ?? []) as Vehicle[];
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

export async function createVehicle(
  ctx: BranchAccountContext,
  body: Record<string, unknown>,
): Promise<Vehicle> {
  const contactId = assertUuid(body.contact_id, 'contact_id');
  const branchId = optionalUuid(body.branch_id, 'branch_id') ?? null;

  if (branchId) {
    assertCanAccessBranch(ctx, branchId);
    const ok = await verifyBranchInAccount(ctx.supabase, ctx.accountId, branchId);
    if (!ok) {
      throw new CrmApiError('bad_request', 'branch_id does not belong to this account', 400);
    }
  } else if (!ctx.isUnrestrictedAdmin) {
    throw new CrmApiError(
      'bad_request',
      'branch_id is required for branch-restricted staff',
      400,
    );
  }

  const { data: contact, error: contactErr } = await ctx.supabase
    .from('contacts')
    .select('id')
    .eq('account_id', ctx.accountId)
    .eq('id', contactId)
    .maybeSingle();

  if (contactErr) throw mapPostgresError(contactErr, 'Failed to verify customer');
  if (!contact) {
    throw new CrmApiError('bad_request', 'contact_id not found in this account', 400);
  }

  const registrationNumber =
    optionalString(body.registration_number, 'registration_number', 40) ?? null;
  const vin = optionalString(body.vin, 'vin', 40) ?? null;
  const make = optionalString(body.make, 'make', 80) ?? null;
  const model = optionalString(body.model, 'model', 80) ?? null;

  if (!registrationNumber && !vin && !make && !model) {
    throw new CrmApiError(
      'bad_request',
      'Provide at least registration_number, vin, make, or model',
      400,
    );
  }

  const variant = optionalString(body.variant, 'variant', 80) ?? null;
  const modelYear =
    optionalNumber(body.model_year, 'model_year', {
      integer: true,
      min: 1950,
      max: 2100,
    }) ?? null;
  const fuelType =
    body.fuel_type !== undefined && body.fuel_type !== null
      ? assertFuelType(body.fuel_type, 'fuel_type')
      : null;
  const odometerKm =
    optionalNumber(body.odometer_km, 'odometer_km', {
      integer: true,
      min: 0,
      max: 5_000_000,
    }) ?? null;
  const lastServiceDate =
    optionalIsoDate(body.last_service_date, 'last_service_date') ?? null;
  const nextServiceDueDate =
    optionalIsoDate(body.next_service_due_date, 'next_service_due_date') ?? null;
  const serviceHistorySummary =
    optionalString(body.service_history_summary, 'service_history_summary', 4000) ?? null;
  const notes = optionalString(body.notes, 'notes', 2000) ?? null;

  const { data, error } = await ctx.supabase
    .from('vehicles')
    .insert({
      account_id: ctx.accountId,
      contact_id: contactId,
      branch_id: branchId,
      registration_number: registrationNumber,
      vin,
      make,
      model,
      variant,
      model_year: modelYear,
      fuel_type: fuelType,
      odometer_km: odometerKm,
      last_service_date: lastServiceDate,
      next_service_due_date: nextServiceDueDate,
      service_history_summary: serviceHistorySummary,
      notes,
      created_by_user_id: ctx.userId,
    })
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to create vehicle');

  const vehicle = data as Vehicle;
  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'vehicle.create',
    entityType: 'vehicle',
    entityId: vehicle.id,
    branchId: vehicle.branch_id,
    metadata: { contact_id: contactId },
  });

  return vehicle;
}

export async function updateVehicle(
  ctx: BranchAccountContext,
  vehicleId: string,
  body: Record<string, unknown>,
): Promise<Vehicle> {
  const id = assertUuid(vehicleId, 'vehicle_id');
  const { data: existing, error: loadErr } = await ctx.supabase
    .from('vehicles')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();

  if (loadErr) throw mapPostgresError(loadErr, 'Failed to load vehicle');
  if (!existing) throw new CrmApiError('not_found', 'Vehicle not found', 404);
  const current = existing as Vehicle;
  assertCanAccessBranch(ctx, current.branch_id);

  const updates: Record<string, unknown> = {};
  if ('registration_number' in body) {
    updates.registration_number =
      optionalString(body.registration_number, 'registration_number', 40) ?? null;
  }
  if ('vin' in body) updates.vin = optionalString(body.vin, 'vin', 40) ?? null;
  if ('make' in body) updates.make = optionalString(body.make, 'make', 80) ?? null;
  if ('model' in body) updates.model = optionalString(body.model, 'model', 80) ?? null;
  if ('variant' in body) {
    updates.variant = optionalString(body.variant, 'variant', 80) ?? null;
  }
  if ('model_year' in body) {
    updates.model_year =
      optionalNumber(body.model_year, 'model_year', {
        integer: true,
        min: 1950,
        max: 2100,
      }) ?? null;
  }
  if ('fuel_type' in body) {
    updates.fuel_type =
      body.fuel_type === null ? null : assertFuelType(body.fuel_type, 'fuel_type');
  }
  if ('odometer_km' in body) {
    updates.odometer_km =
      optionalNumber(body.odometer_km, 'odometer_km', {
        integer: true,
        min: 0,
        max: 5_000_000,
      }) ?? null;
  }
  if ('last_service_date' in body) {
    updates.last_service_date =
      optionalIsoDate(body.last_service_date, 'last_service_date') ?? null;
  }
  if ('next_service_due_date' in body) {
    updates.next_service_due_date =
      optionalIsoDate(body.next_service_due_date, 'next_service_due_date') ?? null;
  }
  if ('service_history_summary' in body) {
    updates.service_history_summary =
      optionalString(body.service_history_summary, 'service_history_summary', 4000) ??
      null;
  }
  if ('notes' in body) updates.notes = optionalString(body.notes, 'notes', 2000) ?? null;

  if (Object.keys(updates).length === 0) {
    throw new CrmApiError('bad_request', 'No valid vehicle fields provided', 400);
  }

  const { data, error } = await ctx.supabase
    .from('vehicles')
    .update(updates)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to update vehicle');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'vehicle.update',
    entityType: 'vehicle',
    entityId: id,
    branchId: current.branch_id,
    metadata: { fields: Object.keys(updates).join(',') },
  });

  return data as Vehicle;
}

export async function listFollowUpTasks(
  ctx: BranchAccountContext,
  searchParams: URLSearchParams,
): Promise<PaginatedResult<FollowUpTask>> {
  const { page, pageSize, from, to } = parsePagination(searchParams);
  const leadId = optionalUuid(searchParams.get('lead_id') ?? undefined, 'lead_id');
  const branchId = optionalUuid(searchParams.get('branch_id') ?? undefined, 'branch_id');
  const assignedUserId = optionalUuid(
    searchParams.get('assigned_user_id') ?? undefined,
    'assigned_user_id',
  );
  const status = optionalEnum(
    searchParams.get('status') ?? undefined,
    FOLLOW_UP_STATUSES,
    'status',
  );
  const overdueOnly = searchParams.get('overdue') === 'true';

  if (branchId) assertCanAccessBranch(ctx, branchId);

  let query = ctx.supabase
    .from('follow_up_tasks')
    .select('*', { count: 'exact' })
    .eq('account_id', ctx.accountId)
    .order('due_at', { ascending: true });

  if (leadId) query = query.eq('lead_id', leadId);
  if (branchId) query = query.eq('branch_id', branchId);
  if (assignedUserId) query = query.eq('assigned_user_id', assignedUserId);
  if (status) query = query.eq('status', status);
  if (overdueOnly) {
    query = query.eq('status', 'pending').lt('due_at', new Date().toISOString());
  }

  const { data, error, count } = await query.range(from, to);
  if (error) throw mapPostgresError(error, 'Failed to list follow-up tasks');

  const items = (data ?? []) as FollowUpTask[];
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

export async function createFollowUpTask(
  ctx: BranchAccountContext,
  body: Record<string, unknown>,
  headerIdempotencyKey: string | null,
): Promise<FollowUpTask> {
  const leadId = assertUuid(body.lead_id, 'lead_id');
  const title = requireNonEmptyString(body.title, 'title', 200);
  const dueAt = optionalIsoTimestamp(body.due_at, 'due_at');
  if (!dueAt) throw new CrmApiError('bad_request', 'due_at is required', 400);

  const notes = optionalString(body.notes, 'notes', 2000) ?? null;
  const assignedUserId = optionalUuid(body.assigned_user_id, 'assigned_user_id') ?? null;
  const idempotencyKey =
    headerIdempotencyKey ?? optionalString(body.idempotency_key, 'idempotency_key', 160);

  const { data: lead, error: leadErr } = await ctx.supabase
    .from('leads')
    .select('id, branch_id')
    .eq('account_id', ctx.accountId)
    .eq('id', leadId)
    .maybeSingle();

  if (leadErr) throw mapPostgresError(leadErr, 'Failed to load lead');
  if (!lead) throw new CrmApiError('not_found', 'Lead not found', 404);
  if (!lead.branch_id) {
    throw new CrmApiError(
      'bad_request',
      'Lead must have a branch_id before creating follow-up tasks',
      400,
    );
  }
  assertCanAccessBranch(ctx, lead.branch_id);

  if (idempotencyKey) {
    const { data: existing, error: exErr } = await ctx.supabase
      .from('follow_up_tasks')
      .select('*')
      .eq('account_id', ctx.accountId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    if (exErr) throw mapPostgresError(exErr, 'Failed to check task idempotency');
    if (existing) return existing as FollowUpTask;
  }

  const { data, error } = await ctx.supabase
    .from('follow_up_tasks')
    .insert({
      account_id: ctx.accountId,
      branch_id: lead.branch_id,
      lead_id: lead.id,
      assigned_user_id: assignedUserId,
      created_by_user_id: ctx.userId,
      title,
      notes,
      due_at: dueAt,
      idempotency_key: idempotencyKey ?? null,
    })
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to create follow-up task');

  const task = data as FollowUpTask;
  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'follow_up.create',
    entityType: 'follow_up_task',
    entityId: task.id,
    branchId: task.branch_id,
    metadata: { lead_id: task.lead_id },
  });

  return task;
}

export async function updateFollowUpTask(
  ctx: BranchAccountContext,
  taskId: string,
  body: Record<string, unknown>,
): Promise<FollowUpTask> {
  const id = assertUuid(taskId, 'task_id');
  const { data: existing, error: loadErr } = await ctx.supabase
    .from('follow_up_tasks')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();

  if (loadErr) throw mapPostgresError(loadErr, 'Failed to load follow-up task');
  if (!existing) throw new CrmApiError('not_found', 'Follow-up task not found', 404);
  const current = existing as FollowUpTask;
  assertCanAccessBranch(ctx, current.branch_id);

  const updates: Record<string, unknown> = {};
  if ('title' in body) updates.title = requireNonEmptyString(body.title, 'title', 200);
  if ('notes' in body) updates.notes = optionalString(body.notes, 'notes', 2000) ?? null;
  if ('due_at' in body) {
    const dueAt = optionalIsoTimestamp(body.due_at, 'due_at');
    if (!dueAt) throw new CrmApiError('bad_request', 'due_at must not be empty', 400);
    updates.due_at = dueAt;
  }
  if ('assigned_user_id' in body) {
    updates.assigned_user_id =
      optionalUuid(body.assigned_user_id, 'assigned_user_id') ?? null;
  }
  if ('status' in body) {
    const nextStatus = assertFollowUpStatus(body.status, 'status');
    updates.status = nextStatus;
    updates.completed_at = nextStatus === 'completed' ? new Date().toISOString() : null;
  }

  if (Object.keys(updates).length === 0) {
    throw new CrmApiError('bad_request', 'No valid follow-up task fields provided', 400);
  }

  const { data, error } = await ctx.supabase
    .from('follow_up_tasks')
    .update(updates)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to update follow-up task');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'follow_up.update',
    entityType: 'follow_up_task',
    entityId: id,
    branchId: current.branch_id,
    metadata: { fields: Object.keys(updates).join(',') },
  });

  return data as FollowUpTask;
}

export async function listAppointments(
  ctx: BranchAccountContext,
  searchParams: URLSearchParams,
): Promise<PaginatedResult<Appointment>> {
  const { page, pageSize, from, to } = parsePagination(searchParams);
  const leadId = optionalUuid(searchParams.get('lead_id') ?? undefined, 'lead_id');
  const branchId = optionalUuid(searchParams.get('branch_id') ?? undefined, 'branch_id');
  const status = optionalEnum(
    searchParams.get('status') ?? undefined,
    APPOINTMENT_STATUSES,
    'status',
  );

  if (branchId) assertCanAccessBranch(ctx, branchId);

  let query = ctx.supabase
    .from('appointments')
    .select('*', { count: 'exact' })
    .eq('account_id', ctx.accountId)
    .order('requested_at', { ascending: true });

  if (leadId) query = query.eq('lead_id', leadId);
  if (branchId) query = query.eq('branch_id', branchId);
  if (status) query = query.eq('status', status);

  const { data, error, count } = await query.range(from, to);
  if (error) throw mapPostgresError(error, 'Failed to list appointments');

  const items = (data ?? []) as Appointment[];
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

export async function createAppointment(
  ctx: BranchAccountContext,
  body: Record<string, unknown>,
  headerIdempotencyKey: string | null,
): Promise<Appointment> {
  const leadId = assertUuid(body.lead_id, 'lead_id');
  const requestedAt = optionalIsoTimestamp(body.requested_at, 'requested_at');
  if (!requestedAt) {
    throw new CrmApiError('bad_request', 'requested_at is required', 400);
  }
  const scheduledStartAt =
    optionalIsoTimestamp(body.scheduled_start_at, 'scheduled_start_at') ?? null;
  const scheduledEndAt =
    optionalIsoTimestamp(body.scheduled_end_at, 'scheduled_end_at') ?? null;
  if ((scheduledStartAt && !scheduledEndAt) || (!scheduledStartAt && scheduledEndAt)) {
    throw new CrmApiError(
      'bad_request',
      'Both scheduled_start_at and scheduled_end_at must be provided together',
      400,
    );
  }
  if (
    scheduledStartAt &&
    scheduledEndAt &&
    Date.parse(scheduledEndAt) <= Date.parse(scheduledStartAt)
  ) {
    throw new CrmApiError(
      'bad_request',
      'scheduled_end_at must be strictly after scheduled_start_at',
      400,
    );
  }

  const status =
    optionalEnum(body.status, APPOINTMENT_STATUSES, 'status') ?? 'requested';
  if (status !== 'requested' && (!scheduledStartAt || !scheduledEndAt)) {
    throw new CrmApiError(
      'bad_request',
      'scheduled_start_at and scheduled_end_at are required for confirmed/scheduled appointments',
      400,
    );
  }

  const pickupDropRequested =
    optionalBoolean(body.pickup_drop_requested, 'pickup_drop_requested') ?? false;
  const notes = optionalString(body.notes, 'notes', 2000) ?? null;
  const assignedUserId = optionalUuid(body.assigned_user_id, 'assigned_user_id') ?? null;
  const idempotencyKey =
    headerIdempotencyKey ?? optionalString(body.idempotency_key, 'idempotency_key', 160);

  const { data: lead, error: leadErr } = await ctx.supabase
    .from('leads')
    .select('id, branch_id, contact_id, vehicle_id')
    .eq('account_id', ctx.accountId)
    .eq('id', leadId)
    .maybeSingle();

  if (leadErr) throw mapPostgresError(leadErr, 'Failed to load lead');
  if (!lead) throw new CrmApiError('not_found', 'Lead not found', 404);
  if (!lead.branch_id) {
    throw new CrmApiError(
      'bad_request',
      'Lead must have a branch_id before creating appointments',
      400,
    );
  }
  assertCanAccessBranch(ctx, lead.branch_id);

  if (idempotencyKey) {
    const { data: existing, error: exErr } = await ctx.supabase
      .from('appointments')
      .select('*')
      .eq('account_id', ctx.accountId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    if (exErr) throw mapPostgresError(exErr, 'Failed to check appointment idempotency');
    if (existing) return existing as Appointment;
  }

  const vehicleId = optionalUuid(body.vehicle_id, 'vehicle_id') ?? lead.vehicle_id ?? null;

  const { data, error } = await ctx.supabase
    .from('appointments')
    .insert({
      account_id: ctx.accountId,
      branch_id: lead.branch_id,
      lead_id: lead.id,
      contact_id: lead.contact_id,
      vehicle_id: vehicleId,
      assigned_user_id: assignedUserId,
      created_by_user_id: ctx.userId,
      requested_at: requestedAt,
      scheduled_start_at: scheduledStartAt,
      scheduled_end_at: scheduledEndAt,
      status,
      pickup_drop_requested: pickupDropRequested,
      notes,
      idempotency_key: idempotencyKey ?? null,
    })
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to create appointment');

  const appointment = data as Appointment;
  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'appointment.create',
    entityType: 'appointment',
    entityId: appointment.id,
    branchId: appointment.branch_id,
    metadata: { lead_id: appointment.lead_id, status: appointment.status },
  });

  return appointment;
}

export async function updateAppointment(
  ctx: BranchAccountContext,
  appointmentId: string,
  body: Record<string, unknown>,
): Promise<Appointment> {
  const id = assertUuid(appointmentId, 'appointment_id');
  const { data: existing, error: loadErr } = await ctx.supabase
    .from('appointments')
    .select('*')
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();

  if (loadErr) throw mapPostgresError(loadErr, 'Failed to load appointment');
  if (!existing) throw new CrmApiError('not_found', 'Appointment not found', 404);
  const current = existing as Appointment;
  assertCanAccessBranch(ctx, current.branch_id);

  const updates: Record<string, unknown> = {};
  if ('requested_at' in body) {
    const reqAt = optionalIsoTimestamp(body.requested_at, 'requested_at');
    if (!reqAt) throw new CrmApiError('bad_request', 'requested_at must not be empty', 400);
    updates.requested_at = reqAt;
  }
  if ('scheduled_start_at' in body) {
    updates.scheduled_start_at =
      optionalIsoTimestamp(body.scheduled_start_at, 'scheduled_start_at') ?? null;
  }
  if ('scheduled_end_at' in body) {
    updates.scheduled_end_at =
      optionalIsoTimestamp(body.scheduled_end_at, 'scheduled_end_at') ?? null;
  }
  if ('status' in body) {
    updates.status = assertAppointmentStatus(body.status, 'status');
  }
  if ('pickup_drop_requested' in body) {
    updates.pickup_drop_requested = optionalBoolean(
      body.pickup_drop_requested,
      'pickup_drop_requested',
    );
  }
  if ('assigned_user_id' in body) {
    updates.assigned_user_id =
      optionalUuid(body.assigned_user_id, 'assigned_user_id') ?? null;
  }
  if ('notes' in body) updates.notes = optionalString(body.notes, 'notes', 2000) ?? null;

  if (Object.keys(updates).length === 0) {
    throw new CrmApiError('bad_request', 'No valid appointment fields provided', 400);
  }

  const { data, error } = await ctx.supabase
    .from('appointments')
    .update(updates)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw mapPostgresError(error, 'Failed to update appointment');

  logCrmAudit({
    accountId: ctx.accountId,
    userId: ctx.userId,
    action: 'appointment.update',
    entityType: 'appointment',
    entityId: id,
    branchId: current.branch_id,
    metadata: { fields: Object.keys(updates).join(',') },
  });

  return data as Appointment;
}
