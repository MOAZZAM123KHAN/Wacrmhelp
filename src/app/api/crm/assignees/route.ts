import { listBranchAssignees } from '@/lib/crm/leads-service';
import { withCrmRead } from '@/lib/crm/route-helper';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const branchId = searchParams.get('branch_id');
  return withCrmRead('viewer', 'crm_assignees_read', async (ctx) => ({
    items: await listBranchAssignees(ctx, branchId),
  }));
}
