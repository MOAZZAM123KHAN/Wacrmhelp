import { withCrmRead } from '@/lib/crm/route-helper';
import { listCustomers } from '@/lib/crm/supporting-service';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return withCrmRead('viewer', 'crm_customers_read', (ctx) =>
    listCustomers(ctx, searchParams),
  );
}
