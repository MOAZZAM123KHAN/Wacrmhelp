import { listLeadAttributions } from '@/lib/crm/leads-service';
import { withCrmRead } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmRead('viewer', 'crm_leads_read', async (ctx) => ({
    items: await listLeadAttributions(ctx, id),
  }));
}
