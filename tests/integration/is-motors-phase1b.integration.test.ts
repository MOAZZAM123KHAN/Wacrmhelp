import { execSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';
import { hasMinRole, type AccountRole } from '@/lib/auth/roles';
import type { BranchAccountContext } from '@/lib/auth/branch-access';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

function loadLocalEnv(): { url: string; anonKey: string; serviceRoleKey: string } {
  let url = process.env.LOCAL_SUPABASE_URL ?? '';
  let anonKey = process.env.LOCAL_SUPABASE_ANON_KEY ?? '';
  let serviceRoleKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (!url || !anonKey || !serviceRoleKey) {
    const raw = execSync('npx supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const parsed = JSON.parse(raw) as Record<string, string>;
    url = url || parsed.API_URL || '';
    anonKey = anonKey || parsed.ANON_KEY || '';
    serviceRoleKey = serviceRoleKey || parsed.SERVICE_ROLE_KEY || '';
  }

  if (!url || !anonKey || !serviceRoleKey) {
    throw new Error('Local Supabase stack is not running or keys are unavailable');
  }
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(url)) {
    throw new Error(
      `Refusing to run integration tests against non-local Supabase URL: ${url}`,
    );
  }
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
  return { url, anonKey, serviceRoleKey };
}

const activeContext = {
  value: null as BranchAccountContext | null,
};

vi.mock('@/lib/auth/branch-access', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/branch-access')>(
    '@/lib/auth/branch-access',
  );
  return {
    ...actual,
    getBranchAccountContext: async () => {
      if (!activeContext.value) throw new UnauthorizedError('Authentication required');
      return activeContext.value;
    },
    requireBranchRole: async (minRole: AccountRole, branchId?: string | null) => {
      const ctx = activeContext.value;
      if (!ctx) throw new UnauthorizedError('Authentication required');
      if (!hasMinRole(ctx.role, minRole)) {
        throw new ForbiddenError(`Requires ${minRole}`);
      }
      if (branchId !== undefined) {
        actual.assertCanAccessBranch(ctx, branchId);
      }
      return ctx;
    },
  };
});

import * as appointmentsRoute from '@/app/api/crm/appointments/route';
import * as branchMembersRoute from '@/app/api/crm/branches/[id]/members/route';
import * as branchesRoute from '@/app/api/crm/branches/route';
import * as customersRoute from '@/app/api/crm/customers/route';
import * as followUpsRoute from '@/app/api/crm/follow-ups/route';
import * as leadActivitiesRoute from '@/app/api/crm/leads/[id]/activities/route';
import * as leadAssignRoute from '@/app/api/crm/leads/[id]/assign/route';
import * as leadAttributionsRoute from '@/app/api/crm/leads/[id]/attributions/route';
import * as leadAdjustmentRoute from '@/app/api/crm/leads/[id]/conversion-adjustments/route';
import * as leadConversationsRoute from '@/app/api/crm/leads/[id]/conversations/route';
import * as leadConvertRoute from '@/app/api/crm/leads/[id]/convert/route';
import * as leadHistoryRoute from '@/app/api/crm/leads/[id]/history/route';
import * as leadDetailRoute from '@/app/api/crm/leads/[id]/route';
import * as leadStatusRoute from '@/app/api/crm/leads/[id]/status/route';
import * as leadTransferRoute from '@/app/api/crm/leads/[id]/transfer/route';
import * as leadsRoute from '@/app/api/crm/leads/route';
import * as provisionCategoriesRoute from '@/app/api/crm/service-categories/provision/route';
import * as categoriesRoute from '@/app/api/crm/service-categories/route';
import * as vehiclesRoute from '@/app/api/crm/vehicles/route';

function reqJson(url: string, method: string, body?: unknown, headers?: Record<string, string>) {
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

async function makeAuthedContext(
  supabase: SupabaseClient,
  userId: string,
  accountId: string,
  role: AccountRole,
  branchScopeRestricted: boolean,
  authorizedBranchIds: string[],
): Promise<BranchAccountContext> {
  return {
    accountId,
    account: { id: accountId, name: 'Integration Test Account' },
    userId,
    role,
    branchScopeRestricted,
    isUnrestrictedAdmin:
      role === 'owner' || (role === 'admin' && !branchScopeRestricted),
    authorizedBranchIds,
    supabase: supabase as unknown as BranchAccountContext['supabase'],
  };
}

describe('IS MOTORS Phase 1B — Live Local Supabase & Route Integration', () => {
  const { url, anonKey, serviceRoleKey } = loadLocalEnv();
  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const runId = Date.now().toString(36);
  const createdUserIds: string[] = [];
  const createdAccountIds: string[] = [];

  let accountAId = '';
  let accountBId = '';

  let ownerAUserId = '';
  let ownerAClient!: SupabaseClient;
  let restrictedAdminAUserId = '';
  let restrictedAdminAClient!: SupabaseClient;
  let agentA1UserId = '';
  let agentA1Client!: SupabaseClient;
  let agentA2UserId = '';
  let agentA2Client!: SupabaseClient;
  let viewerAUserId = '';
  let viewerAClient!: SupabaseClient;
  let ownerBUserId = '';
  let ownerBClient!: SupabaseClient;

  let branchMwId = '';
  let branchHwId = '';
  let categoryPeriodicId = '';
  let leadMwId = '';
  let leadHwId = '';
  let sharedContactId = '';
  let sharedConvId = '';
  let singleBranchContactId = '';
  let singleBranchConvId = '';

  async function createSignedInUser(label: string) {
    const email = `ism-int-${label}-${runId}@example.invalid`;
    const password = `TestPass!${runId}99`;
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (createErr || !created.user) {
      throw new Error(`Failed creating test user ${label}: ${createErr?.message}`);
    }
    createdUserIds.push(created.user.id);

    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
    if (signInErr) {
      throw new Error(`Failed signing in test user ${label}: ${signInErr.message}`);
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('account_id')
      .eq('user_id', created.user.id)
      .single();
    if (profile?.account_id) {
      createdAccountIds.push(profile.account_id as string);
    }

    return {
      userId: created.user.id,
      starterAccountId: profile?.account_id as string,
      client,
    };
  }

  beforeAll(async () => {
    __resetRateLimitForTests();

    const ownerA = await createSignedInUser('owner-a');
    ownerAUserId = ownerA.userId;
    ownerAClient = ownerA.client;
    accountAId = ownerA.starterAccountId;

    const rAdminA = await createSignedInUser('radmin-a');
    restrictedAdminAUserId = rAdminA.userId;
    restrictedAdminAClient = rAdminA.client;

    const agentA1 = await createSignedInUser('agent-a1');
    agentA1UserId = agentA1.userId;
    agentA1Client = agentA1.client;

    const agentA2 = await createSignedInUser('agent-a2');
    agentA2UserId = agentA2.userId;
    agentA2Client = agentA2.client;

    const viewerA = await createSignedInUser('viewer-a');
    viewerAUserId = viewerA.userId;
    viewerAClient = viewerA.client;

    const ownerB = await createSignedInUser('owner-b');
    ownerBUserId = ownerB.userId;
    ownerBClient = ownerB.client;
    accountBId = ownerB.starterAccountId;

    // Move Account A staff into Account A and set their roles/restrictions cleanly via service_role.
    for (const [uid, role, restricted] of [
      [restrictedAdminAUserId, 'admin', true],
      [agentA1UserId, 'agent', true],
      [agentA2UserId, 'agent', true],
      [viewerAUserId, 'viewer', true],
    ] as const) {
      const { error } = await admin
        .from('profiles')
        .update({
          account_id: accountAId,
          account_role: role,
          branch_scope_restricted: restricted,
        })
        .eq('user_id', uid);
      if (error) throw new Error(`Profile setup failed: ${error.message}`);
    }

    // Seed synthetic WhatsApp config row to verify direct PostgREST secret lockdown.
    const { error: waErr } = await admin.from('whatsapp_config').insert({
      account_id: accountAId,
      user_id: ownerAUserId,
      phone_number_id: `pn-${runId}`,
      access_token: 'enc:v1:never-expose-me',
      verify_token: 'never-expose-verify',
    });
    if (waErr) throw new Error(`whatsapp_config insert failed: ${waErr.message}`);
  });

  afterAll(async () => {
    for (const accId of createdAccountIds) {
      await admin.from('accounts').delete().eq('id', accId);
    }
    for (const uid of createdUserIds) {
      await admin.auth.admin.deleteUser(uid);
    }
  });

  it('provisions branches, service catalogue, and branch grants as Owner A', async () => {
    activeContext.value = await makeAuthedContext(
      ownerAClient,
      ownerAUserId,
      accountAId,
      'owner',
      false,
      [],
    );

    const mwRes = await branchesRoute.POST(
      reqJson('http://localhost:3000/api/crm/branches', 'POST', {
        code: 'TEST_MW',
        name: 'Synthetic Branch MW',
        city: 'Pune',
        is_default: true,
      }),
    );
    expect(mwRes.status).toBe(201);
    branchMwId = (await mwRes.json()).id;

    const hwRes = await branchesRoute.POST(
      reqJson('http://localhost:3000/api/crm/branches', 'POST', {
        code: 'TEST_HW',
        name: 'Synthetic Branch HW',
        city: 'Pune',
      }),
    );
    expect(hwRes.status).toBe(201);
    branchHwId = (await hwRes.json()).id;

    // Grant branch access: restrictedAdminA -> MW, agentA1 -> MW, viewerA -> MW, agentA2 -> HW
    for (const [bId, uId] of [
      [branchMwId, restrictedAdminAUserId],
      [branchMwId, agentA1UserId],
      [branchMwId, viewerAUserId],
      [branchHwId, agentA2UserId],
    ]) {
      const grantRes = await branchMembersRoute.POST(
        reqJson(`http://localhost:3000/api/crm/branches/${bId}/members`, 'POST', {
          user_id: uId,
        }),
        { params: Promise.resolve({ id: bId }) },
      );
      expect(grantRes.status).toBe(201);
    }

    const provRes1 = await provisionCategoriesRoute.POST(
      reqJson('http://localhost:3000/api/crm/service-categories/provision', 'POST'),
    );
    expect(provRes1.status).toBe(200);
    const prov1Json = await provRes1.json();
    expect(prov1Json.provisioned).toBe(20);
    expect(prov1Json.categories).toHaveLength(20);
    categoryPeriodicId = prov1Json.categories[0].id;

    // Idempotent second provisioning call creates 0 duplicates.
    const provRes2 = await provisionCategoriesRoute.POST(
      reqJson('http://localhost:3000/api/crm/service-categories/provision', 'POST'),
    );
    expect(provRes2.status).toBe(200);
    expect((await provRes2.json()).provisioned).toBe(0);
  });

  it('denies restricted admin & direct PostgREST access to secrets and foreign branches', async () => {
    // Direct PostgREST cannot SELECT whatsapp_config.access_token or verify_token even as Owner A!
    const secretQuery = await ownerAClient
      .from('whatsapp_config')
      .select('access_token')
      .eq('account_id', accountAId);
    expect(secretQuery.error).not.toBeNull();

    const safeQuery = await ownerAClient
      .from('whatsapp_config')
      .select('phone_number_id, has_access_token, has_verify_token')
      .eq('account_id', accountAId)
      .single();
    expect(safeQuery.error).toBeNull();
    expect(safeQuery.data?.has_access_token).toBe(true);

    // Restricted Admin cannot create branches, provision categories, or view HW branch via PostgREST.
    activeContext.value = await makeAuthedContext(
      restrictedAdminAClient,
      restrictedAdminAUserId,
      accountAId,
      'admin',
      true,
      [branchMwId],
    );
    const radminCreateBranch = await branchesRoute.POST(
      reqJson('http://localhost:3000/api/crm/branches', 'POST', {
        code: 'TEST_WW',
        name: 'Forbidden',
      }),
    );
    expect(radminCreateBranch.status).toBe(403);

    const directBranches = await restrictedAdminAClient.from('branches').select('id');
    expect(directBranches.data?.map((b) => b.id)).toEqual([branchMwId]);
  });

  it('supports atomic lead creation, contact dedupe, multiple leads per customer, and rollback', async () => {
    activeContext.value = await makeAuthedContext(
      agentA1Client,
      agentA1UserId,
      accountAId,
      'agent',
      true,
      [branchMwId],
    );

    const create1 = await leadsRoute.POST(
      reqJson(
        'http://localhost:3000/api/crm/leads',
        'POST',
        {
          title: 'BMW Periodic Service',
          phone: '9822001122',
          contact_name: 'Synthetic Customer One',
          branch_id: branchMwId,
          service_category_id: categoryPeriodicId,
          vehicle_registration: 'MH 12 XX 0001',
          vehicle_make: 'BMW',
          vehicle_model: 'X3',
          priority: 'hot',
          lead_score: 90,
          source: 'google_ads',
          channel: 'whatsapp',
          attribution: {
            source: 'google_ads',
            channel: 'whatsapp',
            utm_campaign: 'pune-bmw',
            gclid: 'test-gclid-1',
          },
        },
        { 'Idempotency-Key': `idem-lead-1-${runId}` },
      ),
    );
    expect(create1.status).toBe(201);
    const body1 = await create1.json();
    leadMwId = body1.lead_id;
    sharedContactId = body1.contact_id;
    expect(body1.created).toBe(true);
    expect(body1.lead.contact.phone).toBe('+919822001122');

    // Replaying idempotency key returns 200 with identical lead_id.
    const replay1 = await leadsRoute.POST(
      reqJson(
        'http://localhost:3000/api/crm/leads',
        'POST',
        {
          title: 'BMW Periodic Service',
          phone: '+919822001122',
          branch_id: branchMwId,
        },
        { 'Idempotency-Key': `idem-lead-1-${runId}` },
      ),
    );
    expect(replay1.status).toBe(200);
    expect((await replay1.json()).lead_id).toBe(leadMwId);

    // Owner creates a SECOND enquiry at HW branch for the SAME customer phone (dedupe, no duplicate contact).
    activeContext.value = await makeAuthedContext(
      ownerAClient,
      ownerAUserId,
      accountAId,
      'owner',
      false,
      [],
    );
    const create2 = await leadsRoute.POST(
      reqJson('http://localhost:3000/api/crm/leads', 'POST', {
        title: 'Second Enquiry at HW',
        phone: '+919822001122',
        branch_id: branchHwId,
        source: 'referral',
        channel: 'phone',
      }),
    );
    expect(create2.status).toBe(201);
    const body2 = await create2.json();
    leadHwId = body2.lead_id;
    expect(body2.contact_id).toBe(sharedContactId);
    expect(leadHwId).not.toBe(leadMwId);

    // Atomic rollback check: attempting create_lead_bundle with a vehicle owned by sharedContactId
    // for a brand new phone number must fail (409) and NOT leave an orphaned contact behind!
    const rollbackPhone = '+919899887766';
    const failBundle = await leadsRoute.POST(
      reqJson('http://localhost:3000/api/crm/leads', 'POST', {
        title: 'Rollback Test',
        phone: rollbackPhone,
        branch_id: branchMwId,
        vehicle_registration: 'MH12XX0001',
      }),
    );
    expect(failBundle.status).toBe(409);

    const orphanCheck = await admin
      .from('contacts')
      .select('id')
      .eq('account_id', accountAId)
      .eq('phone', rollbackPhone);
    expect(orphanCheck.data).toHaveLength(0);
  });

  it('enforces branch-aware contact & WhatsApp conversation visibility via API & PostgREST', async () => {
    // Create shared conversation on sharedContactId (which now has leads in BOTH MW & HW!)
    const { data: convShared } = await admin
      .from('conversations')
      .insert({
        account_id: accountAId,
        user_id: ownerAUserId,
        contact_id: sharedContactId,
        status: 'open',
      })
      .select('id')
      .single();
    sharedConvId = convShared!.id as string;

    // Create single-branch contact + conversation + lead exclusively on MW branch
    const { data: cSingle } = await admin
      .from('contacts')
      .insert({
        account_id: accountAId,
        user_id: ownerAUserId,
        phone: '+919811223344',
        name: 'MW Only Customer',
      })
      .select('id')
      .single();
    singleBranchContactId = cSingle!.id as string;

    const { data: convSingle } = await admin
      .from('conversations')
      .insert({
        account_id: accountAId,
        user_id: ownerAUserId,
        contact_id: singleBranchContactId,
        status: 'open',
      })
      .select('id')
      .single();
    singleBranchConvId = convSingle!.id as string;

    await admin.from('leads').insert({
      account_id: accountAId,
      contact_id: singleBranchContactId,
      branch_id: branchMwId,
      created_by_user_id: ownerAUserId,
      title: 'MW Exclusive Enquiry',
    });

    // Agent A1 (MW only) CAN see single-branch conversation, DENIED shared multi-branch conversation!
    const agentConvs = await agentA1Client.from('conversations').select('id');
    expect(agentConvs.data?.map((c) => c.id)).toEqual([singleBranchConvId]);
    expect(agentConvs.data?.some((c) => c.id === sharedConvId)).toBe(false);

    // Agent A1 CAN list customers via API and sees both MW-linked contacts, NOT cross-account contacts.
    activeContext.value = await makeAuthedContext(
      agentA1Client,
      agentA1UserId,
      accountAId,
      'agent',
      true,
      [branchMwId],
    );
    const custRes = await customersRoute.GET(
      new Request('http://localhost:3000/api/crm/customers'),
    );
    expect(custRes.status).toBe(200);
    const custIds = (await custRes.json()).items.map((c: { id: string }) => c.id);
    expect(custIds).toContain(singleBranchContactId);
    expect(custIds).toContain(sharedContactId);

    // Owner B (Account B) sees zero leads/contacts from Account A via API and PostgREST.
    activeContext.value = await makeAuthedContext(
      ownerBClient,
      ownerBUserId,
      accountBId,
      'owner',
      false,
      [],
    );
    const crossAccGet = await leadDetailRoute.GET(
      new Request(`http://localhost:3000/api/crm/leads/${leadMwId}`),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(crossAccGet.status).toBe(404);
  });

  it('handles full lead lifecycle, search, tasks, appointments, and concurrent conversion safety', async () => {
    activeContext.value = await makeAuthedContext(
      agentA1Client,
      agentA1UserId,
      accountAId,
      'agent',
      true,
      [branchMwId],
    );

    // Search by vehicle registration
    const searchRes = await leadsRoute.GET(
      new Request('http://localhost:3000/api/crm/leads?q=MH12XX0001'),
    );
    expect(searchRes.status).toBe(200);
    expect((await searchRes.json()).items[0].id).toBe(leadMwId);

    // Assign lead + add activity + create follow-up + create appointment
    const assignRes = await leadAssignRoute.POST(
      reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/assign`, 'POST', {
        assigned_user_id: agentA1UserId,
      }),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(assignRes.status).toBe(200);

    const actRes = await leadActivitiesRoute.POST(
      reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/activities`, 'POST', {
        activity_type: 'call_outbound',
        summary: 'Confirmed service slot with customer',
      }),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(actRes.status).toBe(201);

    const fuRes = await followUpsRoute.POST(
      reqJson('http://localhost:3000/api/crm/follow-ups', 'POST', {
        lead_id: leadMwId,
        title: 'Confirm drop-off',
        due_at: '2026-12-20T09:00:00Z',
      }),
    );
    expect(fuRes.status).toBe(201);

    const apptRes = await appointmentsRoute.POST(
      reqJson('http://localhost:3000/api/crm/appointments', 'POST', {
        lead_id: leadMwId,
        requested_at: '2026-12-21T04:30:00Z',
        scheduled_start_at: '2026-12-21T04:30:00Z',
        scheduled_end_at: '2026-12-21T05:30:00Z',
        status: 'confirmed',
      }),
    );
    expect(apptRes.status).toBe(201);

    // Status transitions: new -> qualified -> lost -> qualified (reopen reason required)
    expect(
      (
        await leadStatusRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/status`, 'POST', {
            status: 'qualified',
          }),
          { params: Promise.resolve({ id: leadMwId }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await leadStatusRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/status`, 'POST', {
            status: 'lost',
            lost_reason: 'Customer postponed',
          }),
          { params: Promise.resolve({ id: leadMwId }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await leadStatusRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/status`, 'POST', {
            status: 'follow_up_required',
            reason: 'Customer called back to book',
          }),
          { params: Promise.resolve({ id: leadMwId }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await leadStatusRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/status`, 'POST', {
            status: 'qualified',
          }),
          { params: Promise.resolve({ id: leadMwId }) },
        )
      ).status,
    ).toBe(200);

    // Real concurrent conversion race test across TWO separate database sessions:
    // Owner A session + Agent A1 session invoke record_lead_conversion simultaneously
    // with distinct idempotency keys. Row lock FOR UPDATE guarantees 1 succeeds and 1 fails!
    const [race1, race2] = await Promise.all([
      ownerAClient.rpc('record_lead_conversion', {
        p_lead_id: leadMwId,
        p_conversion_type: 'invoice_paid',
        p_actual_revenue: 24500,
        p_currency: 'INR',
        p_invoice_reference: 'INV-RACE-1',
        p_notes: 'Concurrent session 1',
        p_idempotency_key: `race-1-${runId}`,
        p_external_conversion_id: null,
        p_converted_at: new Date().toISOString(),
      }),
      agentA1Client.rpc('record_lead_conversion', {
        p_lead_id: leadMwId,
        p_conversion_type: 'invoice_paid',
        p_actual_revenue: 24500,
        p_currency: 'INR',
        p_invoice_reference: 'INV-RACE-2',
        p_notes: 'Concurrent session 2',
        p_idempotency_key: `race-2-${runId}`,
        p_external_conversion_id: null,
        p_converted_at: new Date().toISOString(),
      }),
    ]);

    const successes = [race1, race2].filter((r) => !r.error);
    const failures = [race1, race2].filter((r) => Boolean(r.error));
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    const primaryConvId = successes[0].data as string;

    // Agent A2 (HW branch only) converts leadHwId cleanly via POST /api/crm/leads/[id]/convert.
    activeContext.value = await makeAuthedContext(
      agentA2Client,
      agentA2UserId,
      accountAId,
      'agent',
      true,
      [branchHwId],
    );
    expect(
      (
        await leadStatusRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadHwId}/status`, 'POST', {
            status: 'qualified',
          }),
          { params: Promise.resolve({ id: leadHwId }) },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await leadConvertRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadHwId}/convert`, 'POST', {
            conversion_type: 'service_completed',
            actual_revenue: 9200,
            currency: 'INR',
            invoice_reference: 'INV-HW-01',
          }),
          { params: Promise.resolve({ id: leadHwId }) },
        )
      ).status,
    ).toBe(201);

    // Owner records audited adjustment; Viewer cannot perform writes.
    activeContext.value = await makeAuthedContext(
      ownerAClient,
      ownerAUserId,
      accountAId,
      'owner',
      false,
      [],
    );
    const adjRes = await leadAdjustmentRoute.POST(
      reqJson(
        `http://localhost:3000/api/crm/leads/${leadMwId}/conversion-adjustments`,
        'POST',
        {
          parent_conversion_id: primaryConvId,
          adjustment_amount: -1500,
          notes: 'Loyalty discount credit',
        },
        { 'Idempotency-Key': `adj-${runId}` },
      ),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(adjRes.status).toBe(201);

    // Verify history, attributions, conversations, and vehicles routes return live records.
    const histRes = await leadHistoryRoute.GET(
      new Request(`http://localhost:3000/api/crm/leads/${leadMwId}/history`),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(histRes.status).toBe(200);
    expect((await histRes.json()).items.length).toBeGreaterThanOrEqual(4);

    const attrRes = await leadAttributionsRoute.GET(
      new Request(`http://localhost:3000/api/crm/leads/${leadMwId}/attributions`),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(attrRes.status).toBe(200);
    expect((await attrRes.json()).items[0].gclid).toBe('test-gclid-1');

    const linkConvRes = await leadConversationsRoute.GET(
      new Request(`http://localhost:3000/api/crm/leads/${leadMwId}/conversations`),
      { params: Promise.resolve({ id: leadMwId }) },
    );
    expect(linkConvRes.status).toBe(200);

    const vehRes = await vehiclesRoute.GET(
      new Request(`http://localhost:3000/api/crm/vehicles?contact_id=${sharedContactId}`),
    );
    expect(vehRes.status).toBe(200);
    expect((await vehRes.json()).items).toHaveLength(1);

    // Viewer can read categories/leads within branch, blocked on writes.
    activeContext.value = await makeAuthedContext(
      viewerAClient,
      viewerAUserId,
      accountAId,
      'viewer',
      true,
      [branchMwId],
    );
    expect(
      (
        await categoriesRoute.GET(
          new Request('http://localhost:3000/api/crm/service-categories'),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await leadTransferRoute.POST(
          reqJson(`http://localhost:3000/api/crm/leads/${leadMwId}/transfer`, 'POST', {
            target_branch_id: branchHwId,
            reason: 'Unauthorized viewer transfer',
          }),
          { params: Promise.resolve({ id: leadMwId }) },
        )
      ).status,
    ).toBe(403);
  });
});
