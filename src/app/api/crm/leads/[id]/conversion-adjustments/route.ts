import { recordLeadConversionAdjustment } from '@/lib/crm/leads-service';
import { withCrmMutation } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(
    request,
    'admin',
    'crm_leads_write',
    ({ ctx, body, idempotencyKey }) =>
      recordLeadConversionAdjustment(ctx, id, body, idempotencyKey),
    { status: 201 },
  );
}
