import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  JobsManagerClient,
  type AdminJobRow,
  type AdminTerminalOption,
} from '@/components/admin/JobsManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminJobsPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let jobs: AdminJobRow[] = [];
  let terminals: AdminTerminalOption[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [jobsRes, terminalsRes] = await Promise.all([
      admin
        .from('jobs')
        .select(
          'id, slug, title, position_type, days_schedule, hours_schedule, terminal_id, terminal_location, standard_copy, summary, pay_summary, benefits_summary, qualifications_summary, details_owner_approved, status, sort_order'
        )
        .order('sort_order', { ascending: true }),
      admin
        .from('terminals')
        .select('id, code, name, street, city, state, zip, is_active')
        .order('sort_order', { ascending: true }),
    ]);

    queryError = firstQueryErrorMessage(
      [jobsRes.error, terminalsRes.error],
      'Unable to load openings and job schedules'
    );
    jobs = (jobsRes.data as AdminJobRow[] | null) ?? [];
    terminals = (terminalsRes.data as AdminTerminalOption[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Openings &amp; Job Schedules
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage terminal and Flex openings, operational schedule disclaimers, and owner-approved
          compensation, benefits, and qualification details.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load openings and job schedules"
          message={queryError}
        />
      ) : (
        <JobsManagerClient
          initialJobs={jobs}
          terminals={terminals}
          isAdmin={session.role === 'admin'}
        />
      )}
    </div>
  );
}
