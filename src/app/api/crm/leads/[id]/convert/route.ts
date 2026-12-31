import { recordLeadConversion } from '@/lib/crm/leads-service';
import { withCrmMutation } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(
    request,
    'agent',
    'crm_leads_write',
    ({ ctx, body, idempotencyKey }) =>
      recordLeadConversion(ctx, id, body, idempotencyKey),
    { status: 201 },
  );
}
