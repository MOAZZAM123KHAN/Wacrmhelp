import { NextResponse } from 'next/server';
import { requireBranchRole } from '@/lib/auth/branch-access';
import {
  grantBranchMemberAccess,
  listBranchMembers,
  revokeBranchMemberAccess,
} from '@/lib/crm/branches-service';
import { crmErrorResponse } from '@/lib/crm/errors';
import { assertSameOrigin, readBoundedJson } from '@/lib/crm/origin';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';
import { assertUuid } from '@/lib/crm/validation';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmRead('admin', 'crm_branches_read', async (ctx) => ({
    items: await listBranchMembers(ctx, id),
  }));
}

export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(
    request,
    'admin',
    'crm_branches_write',
    ({ ctx, body }) => {
      const userId = assertUuid(body.user_id, 'user_id');
      return grantBranchMemberAccess(ctx, id, userId);
    },
    { status: 201 },
  );
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(request);
    const ctx = await requireBranchRole('admin');
    const rl = checkRateLimit(
      `crm_branches_write:${ctx.accountId}:${ctx.userId}`,
      RATE_LIMITS.crmWrite,
    );
    if (!rl.success) return rateLimitResponse(rl);

    const { id } = await params;
    const { searchParams } = new URL(request.url);
    let userIdParam: unknown = searchParams.get('user_id');
    if (!userIdParam) {
      const body = await readBoundedJson(request);
      userIdParam = body.user_id;
    }

    const userId = assertUuid(userIdParam, 'user_id');
    await revokeBranchMemberAccess(ctx, id, userId);
    return NextResponse.json({ revoked: true, branch_id: id, user_id: userId });
  } catch (err) {
    return crmErrorResponse(err);
  }
}
