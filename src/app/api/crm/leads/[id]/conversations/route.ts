import { linkLeadConversation, listLeadConversations } from '@/lib/crm/leads-service';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmRead('viewer', 'crm_leads_read', async (ctx) => ({
    items: await listLeadConversations(ctx, id),
  }));
}

export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(
    request,
    'agent',
    'crm_leads_write',
    ({ ctx, body }) => linkLeadConversation(ctx, id, body),
    { status: 201 },
  );
}
