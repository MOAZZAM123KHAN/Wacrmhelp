import { withCrmMutation } from '@/lib/crm/route-helper';
import { reorderServiceCategories } from '@/lib/crm/service-categories-service';

export async function POST(request: Request) {
  return withCrmMutation(request, 'admin', 'crm_categories_write', async ({ ctx, body }) => ({
    items: await reorderServiceCategories(ctx, body.ordered_ids),
  }));
}
