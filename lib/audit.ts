import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AppRole } from '@/lib/domain/rules';
import crypto from 'node:crypto';

export interface AuditEventInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: AppRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

export async function recordAuditEvent(event: AuditEventInput): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;

  const ipHash = event.ip
    ? crypto.createHash('sha256').update(event.ip).digest('hex').slice(0, 16)
    : null;

  await admin.from('audit_log').insert({
    actor_id: event.actorId ?? null,
    actor_email: event.actorEmail ?? null,
    actor_role: event.actorRole ?? null,
    action: event.action,
    entity_type: event.entityType,
    entity_id: event.entityId ?? null,
    reason: event.reason ?? null,
    metadata: event.metadata ?? {},
    ip_hash: ipHash,
  });
}
