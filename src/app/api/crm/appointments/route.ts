import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';
import { createAppointment, listAppointments } from '@/lib/crm/supporting-service';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return withCrmRead('viewer', 'crm_appointments_read', (ctx) =>
    listAppointments(ctx, searchParams),
  );
}

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'agent',
    'crm_appointments_write',
    ({ ctx, body, idempotencyKey }) =>
      createAppointment(ctx, body, idempotencyKey),
    { status: 201 },
  );
}
