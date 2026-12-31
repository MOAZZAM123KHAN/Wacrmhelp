import { withCrmMutation } from '@/lib/crm/route-helper';
import { provisionDefaultServiceCategories } from '@/lib/crm/service-categories-service';

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'admin',
    'crm_categories_write',
    ({ ctx }) => provisionDefaultServiceCategories(ctx),
    { allowEmptyBody: true },
  );
}
