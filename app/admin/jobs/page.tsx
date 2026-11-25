import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { JobsManagerClient, type AdminJobRow } from '@/components/admin/JobsManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminJobsPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let jobs: AdminJobRow[] = [];
  if (admin) {
    const { data } = await admin
      .from('jobs')
      .select(
        'id, slug, title, position_type, days_schedule, hours_schedule, terminal_location, standard_copy, summary, pay_summary, benefits_summary, qualifications_summary, details_owner_approved, status, sort_order'
      )
      .order('sort_order', { ascending: true });
    jobs = (data as AdminJobRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Openings &amp; Job Schedules
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage Harrisburg Terminal 170 openings, operational schedule disclaimers, and
          owner-approved pay, benefits, and qualification wording.
        </p>
      </div>

      <JobsManagerClient initialJobs={jobs} isAdmin={session.role === 'admin'} />
    </div>
  );
}
