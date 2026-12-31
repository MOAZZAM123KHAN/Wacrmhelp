import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';
import {
  createServiceCategory,
  listServiceCategories,
} from '@/lib/crm/service-categories-service';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const includeInactive = searchParams.get('include_inactive') === 'true';
  return withCrmRead('viewer', 'crm_categories_read', async (ctx) => ({
    items: await listServiceCategories(ctx, { includeInactive }),
  }));
}

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'admin',
    'crm_categories_write',
    ({ ctx, body }) => createServiceCategory(ctx, body),
    { status: 201 },
  );
}
