import { describe, expect, it } from 'vitest';
import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';
import { assertCanAccessBranch, assertUnrestrictedAdmin, type BranchAccountContext } from '@/lib/auth/branch-access';
import { crmErrorResponse, CrmApiError, mapPostgresError } from '@/lib/crm/errors';
import { assertSameOrigin, readBoundedJson } from '@/lib/crm/origin';
import { IS_MOTORS_SERVICE_CATEGORIES } from '@/lib/crm/service-catalog';
import {
  assertLeadStatus,
  assertUuid,
  extractIdempotencyKey,
  normalizeCrmPhone,
  parsePagination,
  validateAttributionInput,
} from '@/lib/crm/validation';

function makeCtx(overrides: Partial<BranchAccountContext> = {}): BranchAccountContext {
  return {
    accountId: '30000000-0000-0000-0000-000000000301',
    account: { id: '30000000-0000-0000-0000-000000000301', name: 'Test Account' },
    userId: '10000000-0000-0000-0000-000000000102',
    role: 'agent',
    supabase: {} as BranchAccountContext['supabase'],
    branchScopeRestricted: true,
    isUnrestrictedAdmin: false,
    authorizedBranchIds: ['40000000-0000-0000-0000-000000000401'],
    ...overrides,
  };
}

describe('CRM phone normalization & validation', () => {
  it('normalizes 10-digit and leading-zero Indian numbers to E.164', () => {
    expect(normalizeCrmPhone('9876543210')).toBe('+919876543210');
    expect(normalizeCrmPhone('098765 43210')).toBe('+919876543210');
    expect(normalizeCrmPhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizeCrmPhone('+14155550123')).toBe('+14155550123');
  });

  it('rejects invalid phone numbers and malformed UUIDs', () => {
    expect(() => normalizeCrmPhone('12345')).toThrow(CrmApiError);
    expect(() => normalizeCrmPhone('')).toThrow(CrmApiError);
    expect(() => assertUuid('not-a-uuid', 'lead_id')).toThrow(CrmApiError);
    expect(() => assertLeadStatus('invalid_stage')).toThrow(CrmApiError);
  });

  it('enforces safe pagination limits', () => {
    const p = parsePagination(new URLSearchParams('page=2&page_size=50'));
    expect(p).toEqual({ page: 2, pageSize: 50, from: 50, to: 99 });
    expect(() => parsePagination(new URLSearchParams('page=0'))).toThrow(CrmApiError);
    expect(() => parsePagination(new URLSearchParams('page_size=101'))).toThrow(CrmApiError);
  });

  it('extracts and bounds Idempotency-Key from header or body', () => {
    const req = new Request('http://localhost/api/crm/leads', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'key-123' },
    });
    expect(extractIdempotencyKey(req, { idempotency_key: 'body-key' })).toBe('key-123');

    const longReq = new Request('http://localhost/api/crm/leads', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'x'.repeat(161) },
    });
    expect(() => extractIdempotencyKey(longReq)).toThrow(CrmApiError);
  });

  it('validates attribution click identifiers without inferring missing sources', () => {
    const attr = validateAttributionInput({
      source: 'google_ads',
      channel: 'whatsapp',
      gclid: 'Cj0KCQtest',
      utm_campaign: 'pune-bmw-service',
    });
    expect(attr?.source).toBe('google_ads');
    expect(attr?.channel).toBe('whatsapp');
    expect(attr?.gclid).toBe('Cj0KCQtest');
    expect(() => validateAttributionInput(['invalid'])).toThrow(CrmApiError);
  });
});

describe('CRM branch authorization helpers', () => {
  it('blocks restricted agents from unassigned or foreign branches', () => {
    const agent = makeCtx();
    expect(() =>
      assertCanAccessBranch(agent, '40000000-0000-0000-0000-000000000401'),
    ).not.toThrow();
    expect(() =>
      assertCanAccessBranch(agent, '40000000-0000-0000-0000-000000000402'),
    ).toThrow(ForbiddenError);
    expect(() => assertCanAccessBranch(agent, null)).toThrow(ForbiddenError);
    expect(() => assertUnrestrictedAdmin(agent)).toThrow(ForbiddenError);
  });

  it('blocks restricted admins from unrestricted-admin operations', () => {
    const restrictedAdmin = makeCtx({ role: 'admin', isUnrestrictedAdmin: false });
    expect(() => assertUnrestrictedAdmin(restrictedAdmin)).toThrow(ForbiddenError);

    const fullAdmin = makeCtx({
      role: 'admin',
      branchScopeRestricted: false,
      isUnrestrictedAdmin: true,
      authorizedBranchIds: [],
    });
    expect(() => assertUnrestrictedAdmin(fullAdmin)).not.toThrow();
    expect(() => assertCanAccessBranch(fullAdmin, null)).not.toThrow();
  });
});

describe('CRM error mapping, origin check, bounded JSON, and catalogue', () => {
  it('maps Postgres security and integrity errors cleanly without leaking SQL', () => {
    expect(
      mapPostgresError({ code: '42501', message: 'Use record_lead_conversion RPC' }).status,
    ).toBe(422);
    expect(
      mapPostgresError({ code: '42501', message: 'contact_id is immutable' }).status,
    ).toBe(400);
    expect(
      mapPostgresError({ code: '23505', message: 'Idempotency-Key reused' }).status,
    ).toBe(409);
    expect(
      mapPostgresError({ code: '22023', message: 'Invalid lead status transition' }).status,
    ).toBe(422);
    expect(crmErrorResponse(new UnauthorizedError('No session')).status).toBe(401);
  });

  it('rejects cross-origin requests and oversized or non-object JSON payloads', async () => {
    const badOriginReq = new Request('http://localhost:3000/api/crm/leads', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'https://evil.example' },
    });
    expect(() => assertSameOrigin(badOriginReq)).toThrow(CrmApiError);

    const sameOriginReq = new Request('http://localhost:3000/api/crm/leads', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
    });
    expect(() => assertSameOrigin(sameOriginReq)).not.toThrow();

    const oversizedReq = new Request('http://localhost:3000/api/crm/leads', {
      method: 'POST',
      body: JSON.stringify({ pad: 'a'.repeat(70_000) }),
    });
    await expect(readBoundedJson(oversizedReq)).rejects.toMatchObject({ status: 413 });

    const arrayReq = new Request('http://localhost:3000/api/crm/leads', {
      method: 'POST',
      body: '[]',
    });
    await expect(readBoundedJson(arrayReq)).rejects.toMatchObject({ status: 400 });
  });

  it('defines all 20 canonical IS MOTORS service categories cleanly', () => {
    expect(IS_MOTORS_SERVICE_CATEGORIES).toHaveLength(20);
    const slugs = new Set(IS_MOTORS_SERVICE_CATEGORIES.map((c) => c.slug));
    expect(slugs.size).toBe(20);
    expect(slugs.has('periodic_car_service')).toBe(true);
    expect(slugs.has('pickup_drop')).toBe(true);
  });
});
