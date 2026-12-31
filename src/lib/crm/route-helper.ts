import { NextResponse } from 'next/server';
import type { AccountRole } from '@/lib/auth/roles';
import {
  requireBranchRole,
  type BranchAccountContext,
} from '@/lib/auth/branch-access';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';
import { crmErrorResponse } from './errors';
import { assertSameOrigin, readBoundedJson } from './origin';
import { extractIdempotencyKey } from './validation';

/**
 * Execute an authenticated, rate-limited CRM read handler (`GET`).
 */
export async function withCrmRead(
  minRole: AccountRole,
  bucketPrefix: string,
  handler: (ctx: BranchAccountContext) => Promise<unknown>,
  status = 200,
): Promise<Response> {
  try {
    const ctx = await requireBranchRole(minRole);
    const rl = checkRateLimit(`${bucketPrefix}:${ctx.accountId}:${ctx.userId}`, RATE_LIMITS.crmRead);
    if (!rl.success) return rateLimitResponse(rl);
    const payload = await handler(ctx);
    return NextResponse.json(payload, { status });
  } catch (err) {
    return crmErrorResponse(err);
  }
}

/**
 * Execute an authenticated, CSRF-checked, rate-limited CRM JSON mutation handler.
 */
export async function withCrmMutation<T>(
  request: Request,
  minRole: AccountRole,
  bucketPrefix: string,
  handler: (args: {
    ctx: BranchAccountContext;
    body: Record<string, unknown>;
    idempotencyKey: string | null;
  }) => Promise<T>,
  opts: {
    allowEmptyBody?: boolean;
    status?: number;
    getStatus?: (payload: T) => number;
  } = {},
): Promise<Response> {
  try {
    assertSameOrigin(request);
    const ctx = await requireBranchRole(minRole);
    const rl = checkRateLimit(`${bucketPrefix}:${ctx.accountId}:${ctx.userId}`, RATE_LIMITS.crmWrite);
    if (!rl.success) return rateLimitResponse(rl);

    let body: Record<string, unknown> = {};
    if (opts.allowEmptyBody) {
      const len = request.headers.get('content-length');
      if (len !== '0') {
        try {
          body = await readBoundedJson(request);
        } catch (err) {
          if (err instanceof Error && err.message === 'Request body is required') {
            body = {};
          } else {
            throw err;
          }
        }
      }
    } else {
      body = await readBoundedJson(request);
    }

    const idempotencyKey = extractIdempotencyKey(request, body);
    const payload = await handler({ ctx, body, idempotencyKey });
    const status = opts.getStatus ? opts.getStatus(payload) : (opts.status ?? 200);
    return NextResponse.json(payload, { status });
  } catch (err) {
    return crmErrorResponse(err);
  }
}
