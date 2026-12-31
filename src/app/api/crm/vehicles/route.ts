import { withCrmMutation, withCrmRead } from '@/lib/crm/route-helper';
import { createVehicle, listVehicles } from '@/lib/crm/supporting-service';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return withCrmRead('viewer', 'crm_vehicles_read', (ctx) =>
    listVehicles(ctx, searchParams),
  );
}

export async function POST(request: Request) {
  return withCrmMutation(
    request,
    'agent',
    'crm_vehicles_write',
    ({ ctx, body }) => createVehicle(ctx, body),
    { status: 201 },
  );
}
