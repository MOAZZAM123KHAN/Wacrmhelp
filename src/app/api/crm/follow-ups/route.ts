import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';
import { createFollowUpTask, listFollowUpTasks } from '@/lib/crm/supporting-service';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return withCrmRead('viewer', 'crm_follow_ups_read', (ctx) =>
    listFollowUpTasks(ctx, searchParams),
  );
}

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'agent',
    'crm_follow_ups_write',
    ({ ctx, body, idempotencyKey }) =>
      createFollowUpTask(ctx, body, idempotencyKey),
    { status: 201 },
  );
}
