import { getBranch, updateBranch } from '@/lib/crm/branches-service';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmRead('viewer', 'crm_branches_read', (ctx) => getBranch(ctx, id));
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(request, 'admin', 'crm_branches_write', ({ ctx, body }) =>
    updateBranch(ctx, id, body),
  );
}
