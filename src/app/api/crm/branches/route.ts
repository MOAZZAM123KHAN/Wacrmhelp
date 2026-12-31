import { createBranch, listBranches } from '@/lib/crm/branches-service';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const includeInactive = searchParams.get('include_inactive') === 'true';
  return withCrmRead('viewer', 'crm_branches_read', async (ctx) => ({
    items: await listBranches(ctx, { includeInactive }),
  }));
}

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'admin',
    'crm_branches_write',
    ({ ctx, body }) => createBranch(ctx, body),
    { status: 201 },
  );
}
