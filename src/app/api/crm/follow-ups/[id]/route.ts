import { withCrmMutation } from '@/lib/crm/route-helper';
import { updateFollowUpTask } from '@/lib/crm/supporting-service';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(request, 'agent', 'crm_follow_ups_write', ({ ctx, body }) =>
    updateFollowUpTask(ctx, id, body),
  );
}
