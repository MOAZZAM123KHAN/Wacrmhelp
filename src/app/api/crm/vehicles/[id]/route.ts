import { withCrmMutation } from '@/lib/crm/route-helper';
import { updateVehicle } from '@/lib/crm/supporting-service';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(request, 'agent', 'crm_vehicles_write', ({ ctx, body }) =>
    updateVehicle(ctx, id, body),
  );
}
