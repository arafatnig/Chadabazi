import type { SupabaseClient } from '@supabase/supabase-js';

export type StaffAction =
  | 'EVIDENCE_REVIEW_VALID'
  | 'EVIDENCE_REVIEW_REJECTED'
  | 'URGENCY_ASSIGNED'
  | 'CASE_FORWARDED_TO_POLICE'
  | 'POLICE_UPDATE_POSTED'
  | 'CASE_CLOSED'
  | 'STAFF_ACCOUNT_CREATED'
  | 'USER_PERMANENTLY_BLOCKED'
  | 'APPEAL_RESOLVED'
  | 'CASE_MESSAGE_SENT';

export interface AuditEntryInput {
  actorId: string;
  action: StaffAction;
  entity: 'report' | 'evidence_review' | 'urgency_assessment' | 'case_update' | 'profile' | 'appeal' | 'message';
  entityId: string;
}

export async function logStaffAction(
  supabase: SupabaseClient,
  entry: AuditEntryInput
): Promise<void> {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: entry.actorId,
    action: entry.action,
    entity: entry.entity,
    entity_id: entry.entityId,
  });

  if (error) {
    console.error('[AUDIT_LOG_ERROR]', error.message);
    throw new Error('Failed to record mandatory audit log entry.');
  }
}
