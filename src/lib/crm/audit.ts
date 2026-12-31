export interface CrmAuditEvent {
  accountId: string;
  userId: string;
  branchId?: string | null;
  entityType:
    | 'lead'
    | 'lead_activity'
    | 'branch'
    | 'branch_access'
    | 'service_category'
    | 'vehicle'
    | 'follow_up_task'
    | 'appointment'
    | 'lead_conversion'
    | 'lead_conversation';
  entityId?: string | null;
  action: string;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Structured operational audit logger. Never records PII (names, phones,
 * emails, messages) or credentials.
 */
export function logCrmAudit(event: CrmAuditEvent): void {
  console.info(
    JSON.stringify({
      scope: 'crm_audit',
      ts: new Date().toISOString(),
      account_id: event.accountId,
      actor_user_id: event.userId,
      branch_id: event.branchId ?? null,
      entity_type: event.entityType,
      entity_id: event.entityId ?? null,
      action: event.action,
      metadata: event.metadata ?? undefined,
    }),
  );
}
