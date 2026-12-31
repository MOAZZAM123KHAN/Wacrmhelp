import { addLeadActivity, listLeadActivities } from '@/lib/crm/leads-service';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  return withCrmRead('viewer', 'crm_leads_read', (ctx) =>
    listLeadActivities(ctx, id, searchParams),
  );
}

export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(
    request,
    'agent',
    'crm_leads_write',
    ({ ctx, body, idempotencyKey }) =>
      addLeadActivity(ctx, id, body, idempotencyKey),
    { status: 201 },
  );
}
