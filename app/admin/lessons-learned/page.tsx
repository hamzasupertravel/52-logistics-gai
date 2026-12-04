import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  LessonsLearnedClient,
  type IncidentOption,
  type LessonLearnedView,
  type StaffOwnerOption,
} from '@/components/admin/LessonsLearnedClient';
import { formatIncidentReference, mapLessonLearnedRow } from '@/lib/domain/incidents';

export const dynamic = 'force-dynamic';

export default async function AdminLessonsLearnedPage() {
  await requireRole(['admin'], { requireMfa: true });

  const admin = createSupabaseAdminClient();
  let entries: LessonLearnedView[] = [];
  let staffOptions: StaffOwnerOption[] = [];
  let incidentOptions: IncidentOption[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [llRes, profRes, incRes] = await Promise.all([
      admin.from('lessons_learned').select('*').order('updated_at', { ascending: false }),
      admin
        .from('profiles')
        .select('id, email, full_name, role, account_status')
        .in('role', ['admin', 'recruiter', 'content_manager'])
        .eq('account_status', 'active'),
      admin
        .from('data_incidents')
        .select('id, created_at')
        .order('created_at', { ascending: false }),
    ]);

    queryError = firstQueryErrorMessage(
      [llRes.error, profRes.error, incRes.error],
      'Unable to load lessons learned log'
    );

    staffOptions = ((profRes.data ?? []) as Array<Record<string, unknown>>).map((p) => ({
      id: String(p.id),
      email: String(p.email ?? ''),
      full_name: String(p.full_name ?? ''),
      role: String(p.role ?? ''),
    }));

    const profileMap = new Map<string, StaffOwnerOption>();
    for (const st of staffOptions) {
      profileMap.set(st.id, st);
    }

    incidentOptions = ((incRes.data ?? []) as Array<Record<string, unknown>>).map((inc) => {
      const incId = String(inc.id);
      return {
        id: incId,
        reference_number: formatIncidentReference(incId),
      };
    });

    const incidentRefMap = new Map<string, string>();
    for (const inc of incidentOptions) {
      incidentRefMap.set(inc.id, inc.reference_number);
    }

    entries = (llRes.data ?? []).map((row) => {
      const mapped = mapLessonLearnedRow(row as Record<string, unknown>);
      return {
        ...mapped,
        ownerProfile: mapped.owner_id ? profileMap.get(mapped.owner_id) ?? null : null,
        incidentReference: mapped.incident_id
          ? incidentRefMap.get(mapped.incident_id) ?? null
          : null,
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Lessons Learned Log
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Record operational takeaways, root causes, and preventive process or system changes across
          safety, security, offboarding, and technology incidents.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load lessons learned log" message={queryError} />
      ) : (
        <LessonsLearnedClient
          entries={entries}
          staffOptions={staffOptions}
          incidentOptions={incidentOptions}
        />
      )}
    </div>
  );
}
