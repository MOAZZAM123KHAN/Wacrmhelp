import { withCrmMutation } from '@/lib/crm/route-helper';
import { updateServiceCategory } from '@/lib/crm/service-categories-service';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(request, 'admin', 'crm_categories_write', ({ ctx, body }) =>
    updateServiceCategory(ctx, id, body),
  );
}
