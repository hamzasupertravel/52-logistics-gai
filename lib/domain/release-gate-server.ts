import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ReasonCategory, ReleaseStatus } from '@/lib/domain/release-gate';

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/**
 * Shared write path for updating a driver's release-gate row.
 * Used by both the admin release-gate API route (actorId = admin user id)
 * and the automated document-expiry restriction step (actorId = null for system).
 * Note: enforce_release_gate_rules() in migration 0020 allows status_changed_by = NULL
 * and requires status_reason_category when status is restricted/suspended/pending_investigation.
 */
export async function upsertDriverReleaseGateRecord(
  admin: AdminClient,
  driverId: string,
  fields: Record<string, unknown>
): Promise<{
  data: Record<string, unknown> | null;
  error: { code?: string; message: string } | null;
}> {
  const payload = { driver_id: driverId, ...fields };
  const result = await admin
    .from('driver_release_gates')
    .upsert(payload, { onConflict: 'driver_id' })
    .select('*')
    .single();

  return {
    data: (result.data as Record<string, unknown> | null) ?? null,
    error: result.error ? { code: result.error.code, message: result.error.message } : null,
  };
}

export async function setDriverReleaseGateStatus(
  admin: AdminClient,
  params: {
    driverId: string;
    status: Exclude<ReleaseStatus, 'released'>;
    reasonCategory: ReasonCategory | null;
    actorId: string | null;
    nowIso?: string;
  }
): Promise<{
  data: Record<string, unknown> | null;
  error: { code?: string; message: string } | null;
}> {
  return upsertDriverReleaseGateRecord(admin, params.driverId, {
    status: params.status,
    status_reason_category: params.reasonCategory,
    status_changed_by: params.actorId,
    status_changed_at: params.nowIso ?? new Date().toISOString(),
  });
}
