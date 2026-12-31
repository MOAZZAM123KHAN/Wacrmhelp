import { withCrmMutation } from '@/lib/crm/route-helper';
import { updateAppointment } from '@/lib/crm/supporting-service';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return withCrmMutation(request, 'agent', 'crm_appointments_write', ({ ctx, body }) =>
    updateAppointment(ctx, id, body),
  );
}
