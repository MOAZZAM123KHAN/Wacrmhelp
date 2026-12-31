import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';
import type { BranchAccountContext } from '@/lib/auth/branch-access';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

const state = vi.hoisted(() => ({
  authError: null as Error | null,
  ctx: null as BranchAccountContext | null,
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  rpcHandlers: {} as Record<string, (args: Record<string, unknown>) => { data: unknown; error: unknown }>,
  tableData: {} as Record<string, unknown[]>,
  insertResults: {} as Record<string, { data: unknown; error: unknown }>,
  updateResults: {} as Record<string, { data: unknown; error: unknown }>,
  upsertResults: {} as Record<string, { data: unknown; error: unknown }>,
  deleteError: null as unknown,
}));

function makeQueryMock(table: string) {
  let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
  let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  const filterEq: Record<string, unknown> = {};
  const filterIn: Record<string, unknown[]> = {};

  const resolveResult = () => {
    if (op === 'insert') {
      return state.insertResults[table] ?? { data: null, error: null };
    }
    if (op === 'update') {
      return state.updateResults[table] ?? { data: null, error: null };
    }
    if (op === 'upsert') {
      return state.upsertResults[table] ?? { data: null, error: null };
    }
    if (op === 'delete') {
      return { data: null, error: state.deleteError };
    }
    const rows = (state.tableData[table] ?? []) as Record<string, unknown>[];
    const filtered = rows.filter(
      (row) =>
        Object.entries(filterEq).every(([k, v]) => row[k] === v) &&
        Object.entries(filterIn).every(([k, arr]) => arr.includes(row[k])),
    );
    if (singleMode === 'single') {
      return { data: filtered[0] ?? null, error: filtered[0] ? null : { code: 'PGRST116' } };
    }
    if (singleMode === 'maybeSingle') {
      return { data: filtered[0] ?? null, error: null };
    }
    return { data: filtered, error: null, count: filtered.length };
  };

  const builder: Record<string, unknown> = {
    select: () => builder,
    insert: () => {
      op = 'insert';
      return builder;
    },
    update: () => {
      op = 'update';
      return builder;
    },
    upsert: () => {
      op = 'upsert';
      return builder;
    },
    delete: () => {
      op = 'delete';
      return builder;
    },
    eq: (k: string, v: unknown) => {
      filterEq[k] = v;
      return builder;
    },
    neq: () => builder,
    in: (k: string, arr: unknown[]) => {
      filterIn[k] = arr;
      return builder;
    },
    not: () => builder,
    is: () => builder,
    lt: () => builder,
    gte: () => builder,
    lte: () => builder,
    or: () => builder,
    order: () => builder,
    limit: () => builder,
    range: () => Promise.resolve(resolveResult()),
    single: () => {
      singleMode = 'single';
      return Promise.resolve(resolveResult());
    },
    maybeSingle: () => {
      singleMode = 'maybeSingle';
      return Promise.resolve(resolveResult());
    },
    then: (resolve: (val: unknown) => void, reject?: (err: unknown) => void) =>
      Promise.resolve(resolveResult()).then(resolve, reject),
  };

  return builder;
}

function makeSupabaseMock() {
  return {
    from: (table: string) => makeQueryMock(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args });
      const handler = state.rpcHandlers[fn];
      return handler ? handler(args) : { data: null, error: null };
    },
  } as unknown as BranchAccountContext['supabase'];
}

vi.mock('@/lib/auth/branch-access', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/branch-access')>(
    '@/lib/auth/branch-access',
  );
  return {
    ...actual,
    getBranchAccountContext: async () => {
      if (state.authError) throw state.authError;
      if (!state.ctx) throw new UnauthorizedError('Unauthenticated');
      return state.ctx;
    },
    requireBranchRole: async (minRole: Parameters<typeof actual.requireBranchRole>[0], branchId?: string | null) => {
      if (state.authError) throw state.authError;
      if (!state.ctx) throw new UnauthorizedError('Unauthenticated');
      const { hasMinRole } = await import('@/lib/auth/roles');
      if (!hasMinRole(state.ctx.role, minRole)) {
        throw new ForbiddenError(`Requires ${minRole}`);
      }
      if (branchId !== undefined) {
        actual.assertCanAccessBranch(state.ctx, branchId);
      }
      return state.ctx;
    },
    verifyBranchInAccount: async (_sb: unknown, accountId: string, branchId: string) => {
      const branches = (state.tableData.branches ?? []) as { account_id: string; id: string }[];
      return branches.some((b) => b.account_id === accountId && b.id === branchId);
    },
  };
});

import * as leadsRoute from './leads/route';
import * as leadDetailRoute from './leads/[id]/route';
import * as leadAssignRoute from './leads/[id]/assign/route';
import * as leadStatusRoute from './leads/[id]/status/route';
import * as leadTransferRoute from './leads/[id]/transfer/route';
import * as leadConvertRoute from './leads/[id]/convert/route';
import * as leadAdjustmentRoute from './leads/[id]/conversion-adjustments/route';
import * as branchesRoute from './branches/route';
import * as branchMembersRoute from './branches/[id]/members/route';
import * as categoriesRoute from './service-categories/route';
import * as provisionCategoriesRoute from './service-categories/provision/route';
import * as vehiclesRoute from './vehicles/route';
import * as followUpsRoute from './follow-ups/route';
import * as appointmentsRoute from './appointments/route';
import * as assigneesRoute from './assignees/route';

const ACC_ID = '30000000-0000-0000-0000-000000000301';
const USER_ADMIN = '10000000-0000-0000-0000-000000000105';
const USER_AGENT = '10000000-0000-0000-0000-000000000102';
const USER_VIEWER = '10000000-0000-0000-0000-000000000104';
const BRANCH_MW = '40000000-0000-0000-0000-000000000401';
const BRANCH_HW = '40000000-0000-0000-0000-000000000402';
const CONTACT_1 = '50000000-0000-0000-0000-000000000501';
const VEHICLE_1 = '60000000-0000-0000-0000-000000000601';
const LEAD_1 = '70000000-0000-0000-0000-000000000701';
const CONV_1 = '80000000-0000-0000-0000-000000000801';

function setCtx(overrides: Partial<BranchAccountContext> = {}) {
  state.ctx = {
    accountId: ACC_ID,
    account: { id: ACC_ID, name: 'Test Account' },
    userId: USER_ADMIN,
    role: 'admin',
    branchScopeRestricted: false,
    isUnrestrictedAdmin: true,
    authorizedBranchIds: [],
    supabase: makeSupabaseMock(),
    ...overrides,
  };
}

function jsonReq(url: string, method: string, body?: unknown, headers?: Record<string, string>) {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('CRM API route handlers (Phase 1B)', () => {
  beforeEach(() => {
    __resetRateLimitForTests();
    state.authError = null;
    state.rpcCalls = [];
    state.rpcHandlers = {};
    state.deleteError = null;
    state.tableData = {
      branches: [
        {
          id: BRANCH_MW,
          account_id: ACC_ID,
          code: 'ISM-MW',
          name: 'Mohammedwadi',
          city: 'Pune',
          is_active: true,
          is_default: true,
        },
        {
          id: BRANCH_HW,
          account_id: ACC_ID,
          code: 'ISM-HW',
          name: 'Handewadi',
          city: 'Pune',
          is_active: true,
          is_default: false,
        },
      ],
      contacts: [
        {
          id: CONTACT_1,
          account_id: ACC_ID,
          phone: '+919876543210',
          phone_normalized: '919876543210',
          name: 'Aarav Kulkarni',
          email: 'aarav@example.com',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ],
      vehicles: [
        {
          id: VEHICLE_1,
          account_id: ACC_ID,
          contact_id: CONTACT_1,
          branch_id: BRANCH_MW,
          registration_number: 'MH 12 AB 1234',
          registration_normalized: 'MH12AB1234',
          make: 'BMW',
          model: '320d',
        },
      ],
      service_categories: [
        {
          id: '45000000-0000-0000-0000-000000000451',
          account_id: ACC_ID,
          slug: 'periodic_car_service',
          name: 'Periodic Car Service',
          is_active: true,
          sort_order: 10,
        },
      ],
      leads: [
        {
          id: LEAD_1,
          account_id: ACC_ID,
          contact_id: CONTACT_1,
          vehicle_id: VEHICLE_1,
          branch_id: BRANCH_MW,
          assigned_user_id: USER_AGENT,
          service_category_id: '45000000-0000-0000-0000-000000000451',
          service_category: 'periodic_car_service',
          title: 'BMW Periodic Service',
          status: 'qualified',
          priority: 'hot',
          lead_score: 85,
          source: 'google_ads',
          channel: 'whatsapp',
          first_touch_attribution_id: null,
          last_touch_attribution_id: null,
          created_at: '2026-01-01T10:00:00Z',
        },
      ],
      profiles: [
        { account_id: ACC_ID, user_id: USER_AGENT, account_role: 'agent', branch_scope_restricted: true },
        { account_id: ACC_ID, user_id: USER_VIEWER, account_role: 'viewer', branch_scope_restricted: true },
      ],
      profile_branch_access: [
        { account_id: ACC_ID, user_id: USER_AGENT, branch_id: BRANCH_MW },
      ],
      lead_conversions: [
        {
          id: CONV_1,
          account_id: ACC_ID,
          branch_id: BRANCH_MW,
          lead_id: LEAD_1,
          entry_kind: 'primary',
          actual_revenue: 18500,
          currency: 'INR',
        },
      ],
      lead_conversations: [],
      lead_attributions: [],
      follow_up_tasks: [],
      appointments: [],
    };
    state.insertResults = {};
    state.updateResults = {};
    state.upsertResults = {};
    setCtx();
  });

  it('rejects unauthenticated requests with 401 and viewers on writes with 403', async () => {
    state.authError = new UnauthorizedError('Authentication required');
    const unauth = await leadsRoute.GET(new Request('http://localhost:3000/api/crm/leads'));
    expect(unauth.status).toBe(401);

    state.authError = null;
    setCtx({
      userId: USER_VIEWER,
      role: 'viewer',
      branchScopeRestricted: true,
      isUnrestrictedAdmin: false,
      authorizedBranchIds: [BRANCH_MW],
    });
    const viewerWrite = await leadsRoute.POST(
      jsonReq('http://localhost:3000/api/crm/leads', 'POST', {
        title: 'Test',
        phone: '9876543210',
        branch_id: BRANCH_MW,
      }),
    );
    expect(viewerWrite.status).toBe(403);
  });

  it('enforces branch scope on filtered lead listing and detail reads', async () => {
    setCtx({
      userId: USER_AGENT,
      role: 'agent',
      branchScopeRestricted: true,
      isUnrestrictedAdmin: false,
      authorizedBranchIds: [BRANCH_MW],
    });

    const denied = await leadsRoute.GET(
      new Request(`http://localhost:3000/api/crm/leads?branch_id=${BRANCH_HW}`),
    );
    expect(denied.status).toBe(403);

    const allowed = await leadsRoute.GET(
      new Request(`http://localhost:3000/api/crm/leads?branch_id=${BRANCH_MW}`),
    );
    expect(allowed.status).toBe(200);
    const json = await allowed.json();
    expect(json.items).toHaveLength(1);
    expect(json.items[0].contact.phone).toBe('+919876543210');
  });

  it('creates leads atomically with normalized phone and returns 200 on idempotent replay', async () => {
    state.rpcHandlers.create_lead_bundle = () => ({
      data: {
        lead_id: LEAD_1,
        contact_id: CONTACT_1,
        vehicle_id: VEHICLE_1,
        attribution_id: 'attr-1',
        conversation_id: null,
        created: true,
      },
      error: null,
    });

    const res = await leadsRoute.POST(
      jsonReq(
        'http://localhost:3000/api/crm/leads',
        'POST',
        {
          title: 'BMW Periodic Service',
          phone: '9876543210',
          branch_id: BRANCH_MW,
          source: 'google_ads',
          channel: 'whatsapp',
        },
        { 'Idempotency-Key': 'idem-lead-1' },
      ),
    );
    expect(res.status).toBe(201);
    expect(state.rpcCalls[0].fn).toBe('create_lead_bundle');
    expect((state.rpcCalls[0].args.p_payload as Record<string, unknown>).phone).toBe('+919876543210');

    state.rpcHandlers.create_lead_bundle = () => ({
      data: {
        lead_id: LEAD_1,
        contact_id: CONTACT_1,
        vehicle_id: VEHICLE_1,
        created: false,
      },
      error: null,
    });
    const replay = await leadsRoute.POST(
      jsonReq(
        'http://localhost:3000/api/crm/leads',
        'POST',
        {
          title: 'BMW Periodic Service',
          phone: '9876543210',
          branch_id: BRANCH_MW,
        },
        { 'Idempotency-Key': 'idem-lead-1' },
      ),
    );
    expect(replay.status).toBe(200);
  });

  it('blocks immutable contact_id, direct status, and direct branch_id mutations on PATCH', async () => {
    const contactMut = await leadDetailRoute.PATCH(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}`, 'PATCH', {
        contact_id: CONTACT_1,
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(contactMut.status).toBe(400);

    const statusMut = await leadDetailRoute.PATCH(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}`, 'PATCH', {
        status: 'converted',
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(statusMut.status).toBe(400);

    const branchMut = await leadDetailRoute.PATCH(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}`, 'PATCH', {
        branch_id: BRANCH_HW,
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(branchMut.status).toBe(400);
  });

  it('validates lead assignment, status transitions, transfers, and conversions', async () => {
    const viewerAssign = await leadAssignRoute.POST(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}/assign`, 'POST', {
        assigned_user_id: USER_VIEWER,
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(viewerAssign.status).toBe(400);

    state.updateResults.leads = {
      data: { ...(state.tableData.leads[0] as Record<string, unknown>), assigned_user_id: USER_AGENT },
      error: null,
    };
    const validAssign = await leadAssignRoute.POST(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}/assign`, 'POST', {
        assigned_user_id: USER_AGENT,
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(validAssign.status).toBe(200);

    const lostWithoutReason = await leadStatusRoute.POST(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}/status`, 'POST', {
        status: 'lost',
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(lostWithoutReason.status).toBe(400);

    const convertViaStatus = await leadStatusRoute.POST(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}/status`, 'POST', {
        status: 'converted',
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(convertViaStatus.status).toBe(400);

    state.rpcHandlers.transfer_lead_branch = () => ({ data: LEAD_1, error: null });
    const transferRes = await leadTransferRoute.POST(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}/transfer`, 'POST', {
        target_branch_id: BRANCH_HW,
        reason: 'Customer prefers Handewadi branch',
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(transferRes.status).toBe(200);
    expect(state.rpcCalls.some((c) => c.fn === 'transfer_lead_branch')).toBe(true);

    state.rpcHandlers.record_lead_conversion = () => ({ data: CONV_1, error: null });
    const convRes = await leadConvertRoute.POST(
      jsonReq(`http://localhost:3000/api/crm/leads/${LEAD_1}/convert`, 'POST', {
        conversion_type: 'invoice_paid',
        actual_revenue: 18500,
        currency: 'INR',
        invoice_reference: 'INV-1001',
      }),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(convRes.status).toBe(201);

    const zeroAdj = await leadAdjustmentRoute.POST(
      jsonReq(
        `http://localhost:3000/api/crm/leads/${LEAD_1}/conversion-adjustments`,
        'POST',
        {
          parent_conversion_id: CONV_1,
          adjustment_amount: 0,
          notes: 'Invalid zero adjustment',
        },
      ),
      { params: Promise.resolve({ id: LEAD_1 }) },
    );
    expect(zeroAdj.status).toBe(400);
  });

  it('restricts branch creation, member management, and catalogue provisioning to unrestricted admins', async () => {
    setCtx({
      userId: USER_ADMIN,
      role: 'admin',
      branchScopeRestricted: true,
      isUnrestrictedAdmin: false,
      authorizedBranchIds: [BRANCH_MW],
    });

    const restrictedBranchCreate = await branchesRoute.POST(
      jsonReq('http://localhost:3000/api/crm/branches', 'POST', {
        code: 'ISM-WW',
        name: 'Wanwadi',
      }),
    );
    expect(restrictedBranchCreate.status).toBe(403);

    const restrictedProvision = await provisionCategoriesRoute.POST(
      jsonReq('http://localhost:3000/api/crm/service-categories/provision', 'POST'),
    );
    expect(restrictedProvision.status).toBe(403);

    setCtx();
    state.upsertResults.service_categories = {
      data: Array.from({ length: 20 }, (_, i) => ({ id: `cat-${i}` })),
      error: null,
    };
    const provisionOk = await provisionCategoriesRoute.POST(
      jsonReq('http://localhost:3000/api/crm/service-categories/provision', 'POST'),
    );
    expect(provisionOk.status).toBe(200);
    const body = await provisionOk.json();
    expect(body.provisioned).toBe(20);

    const revokeRes = await branchMembersRoute.DELETE(
      jsonReq(
        `http://localhost:3000/api/crm/branches/${BRANCH_MW}/members?user_id=${USER_AGENT}`,
        'DELETE',
      ),
      { params: Promise.resolve({ id: BRANCH_MW }) },
    );
    expect(revokeRes.status).toBe(200);

    const listCatRes = await categoriesRoute.GET(
      new Request('http://localhost:3000/api/crm/service-categories'),
    );
    expect(listCatRes.status).toBe(200);
  });

  it('validates supporting vehicles, follow-ups, and appointments', async () => {
    state.insertResults.vehicles = {
      data: state.tableData.vehicles[0],
      error: null,
    };
    const vehRes = await vehiclesRoute.POST(
      jsonReq('http://localhost:3000/api/crm/vehicles', 'POST', {
        contact_id: CONTACT_1,
        branch_id: BRANCH_MW,
        registration_number: 'MH 12 AB 1234',
        make: 'BMW',
        model: '320d',
      }),
    );
    expect(vehRes.status).toBe(201);

    state.insertResults.follow_up_tasks = {
      data: {
        id: 'f1',
        account_id: ACC_ID,
        branch_id: BRANCH_MW,
        lead_id: LEAD_1,
        title: 'Call customer',
        due_at: '2026-02-01T10:00:00.000Z',
        status: 'pending',
      },
      error: null,
    };
    const fuRes = await followUpsRoute.POST(
      jsonReq('http://localhost:3000/api/crm/follow-ups', 'POST', {
        lead_id: LEAD_1,
        title: 'Call customer',
        due_at: '2026-02-01T10:00:00.000Z',
      }),
    );
    expect(fuRes.status).toBe(201);

    const badAppt = await appointmentsRoute.POST(
      jsonReq('http://localhost:3000/api/crm/appointments', 'POST', {
        lead_id: LEAD_1,
        requested_at: '2026-02-01T09:00:00.000Z',
        status: 'confirmed',
      }),
    );
    expect(badAppt.status).toBe(400);
  });

  it('lists only branch-eligible non-viewer assignees and enforces branch access on query', async () => {
    setCtx({
      userId: USER_AGENT,
      role: 'agent',
      branchScopeRestricted: true,
      isUnrestrictedAdmin: false,
      authorizedBranchIds: [BRANCH_MW],
    });

    const denied = await assigneesRoute.GET(
      new Request(`http://localhost:3000/api/crm/assignees?branch_id=${BRANCH_HW}`),
    );
    expect(denied.status).toBe(403);

    const allowed = await assigneesRoute.GET(
      new Request(`http://localhost:3000/api/crm/assignees?branch_id=${BRANCH_MW}`),
    );
    expect(allowed.status).toBe(200);
    const json = await allowed.json();
    expect(json.items).toHaveLength(1);
    expect(json.items[0].user_id).toBe(USER_AGENT);
  });
});
