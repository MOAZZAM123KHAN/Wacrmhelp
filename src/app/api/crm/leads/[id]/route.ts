import { getLeadDetail, updateLead } from '@/lib/crm/leads-service';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmRead('viewer', 'crm_leads_read', (ctx) => getLeadDetail(ctx, id));
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(request, 'agent', 'crm_leads_write', ({ ctx, body }) =>
    updateLead(ctx, id, body),
  );
}
