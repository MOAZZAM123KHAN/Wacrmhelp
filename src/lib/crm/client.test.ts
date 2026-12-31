import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_STATUS_TRANSITIONS,
  CrmClientError,
  crmFetch,
  formatInr,
  formatIstDateTime,
  formatLeadRef,
} from '@/lib/crm/client';
import { LEAD_STATUSES } from '@/lib/crm/types';

describe('CRM client formatting & transition helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('formats INR currency and Asia/Kolkata timestamps consistently', () => {
    expect(formatInr(14500, 'INR')).toContain('14,500');
    expect(formatInr(null)).toBe('—');
    expect(formatLeadRef('70000000-0000-0000-0000-000000000701')).toBe('ISM-70000000');

    const ist = formatIstDateTime('2026-12-18T04:30:00.000Z');
    expect(ist).toContain('IST');
    expect(ist).toContain('10:00');
  });

  it('mirrors Phase 1A/1B state machine rules for every lead stage', () => {
    for (const status of LEAD_STATUSES) {
      expect(Array.isArray(ALLOWED_STATUS_TRANSITIONS[status])).toBe(true);
    }
    expect(ALLOWED_STATUS_TRANSITIONS.converted).toEqual([]);
    expect(ALLOWED_STATUS_TRANSITIONS.new).not.toContain('converted');
    expect(ALLOWED_STATUS_TRANSITIONS.lost).not.toContain('converted');
    expect(ALLOWED_STATUS_TRANSITIONS.lost).toContain('follow_up_required');
  });

  it('handles HTTP 401/403/404/409/422/429 responses cleanly in crmFetch', async () => {
    for (const [status, code, errorMsg] of [
      [401, 'unauthorized', 'Authentication required'],
      [403, 'forbidden', 'Insufficient branch permissions'],
      [404, 'not_found', 'Lead not found'],
      [409, 'conflict', 'Duplicate idempotency key'],
      [422, 'unprocessable', 'Invalid lead status transition'],
      [429, 'rate_limited', 'Rate limit exceeded'],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ error: errorMsg, code }), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      );

      await expect(crmFetch('/api/crm/leads')).rejects.toMatchObject({
        name: 'CrmClientError',
        status,
        code,
        message: errorMsg,
      });
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('not json', { status: 429 }),
      ),
    );
    await expect(crmFetch('/api/crm/leads')).rejects.toBeInstanceOf(CrmClientError);
  });
});
