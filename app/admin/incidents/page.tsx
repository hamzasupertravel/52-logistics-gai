import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  IncidentsClient,
  type AdminIncidentView,
  type IncidentProfileRef,
} from '@/components/admin/IncidentsClient';
import { mapDataIncidentRow } from '@/lib/domain/incidents';

export const dynamic = 'force-dynamic';

export default async function AdminIncidentsPage() {
  const session = await requireRole(['admin'], { requireMfa: true });
  if (!session.authorizedManagement) {
    redirect('/forbidden');
  }

  const admin = createSupabaseAdminClient();
  let incidents: AdminIncidentView[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [incRes, profRes] = await Promise.all([
      admin.from('data_incidents').select('*').order('created_at', { ascending: false }),
      admin.from('profiles').select('id, email, full_name, role'),
    ]);

    queryError = firstQueryErrorMessage(
      [incRes.error, profRes.error],
      'Unable to load incident reports'
    );

    const profileMap = new Map<string, IncidentProfileRef>();
    for (const p of (profRes.data ?? []) as Array<Record<string, unknown>>) {
      profileMap.set(String(p.id), {
        id: String(p.id),
        email: String(p.email ?? ''),
        full_name: String(p.full_name ?? ''),
        role: String(p.role ?? ''),
      });
    }

    incidents = (incRes.data ?? []).map((row) => {
      const mapped = mapDataIncidentRow(row as Record<string, unknown>);
      return {
        ...mapped,
        reporterProfile: mapped.reporter_id
          ? profileMap.get(mapped.reporter_id) ?? null
          : null,
        notifiedByProfile: mapped.management_notified_by
          ? profileMap.get(mapped.management_notified_by) ?? null
          : null,
        closedByProfile: mapped.closed_by
          ? profileMap.get(mapped.closed_by) ?? null
          : null,
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Technology &amp; Data Incidents
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Confidential intake queue restricted to authorized management. Submitted descriptions
          cannot be edited or read back by reporters.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load incident reports" message={queryError} />
      ) : (
        <IncidentsClient incidents={incidents} />
      )}
    </div>
  );
}
