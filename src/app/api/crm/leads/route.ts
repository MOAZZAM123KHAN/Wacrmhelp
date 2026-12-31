import { createLeadBundle, listLeads } from '@/lib/crm/leads-service';
import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return withCrmRead('viewer', 'crm_leads_read', (ctx) => listLeads(ctx, searchParams));
}

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'agent',
    'crm_leads_write',
    ({ ctx, body, idempotencyKey }) => createLeadBundle(ctx, body, idempotencyKey),
    { getStatus: (res) => (res.created ? 201 : 200) },
  );
}
