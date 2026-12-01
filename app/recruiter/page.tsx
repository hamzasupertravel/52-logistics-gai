import Link from 'next/link';
import { ArrowRight, CalendarClock, ClipboardList, Download, Mail, ShieldAlert } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_BADGE_CLASSES,
  APPLICATION_STATUS_LABELS,
  type ApplicationStatus,
} from '@/lib/domain/rules';
import { hasSmtpConfig } from '@/lib/env';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function RecruiterDashboardPage() {
  await requireRole(['recruiter', 'admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();
  const smtpConfigured = hasSmtpConfig();

  const statusCounts = Object.fromEntries(
    APPLICATION_STATUSES.map((st) => [st, 0])
  ) as Record<ApplicationStatus, number>;

  interface DashAppRow {
    id: string;
    reference_number: string;
    applicant_name: string;
    status: ApplicationStatus;
    has_missing_items: boolean;
    submitted_at: string | null;
    created_at: string;
    jobs: { title?: string; days_schedule?: string } | { title?: string; days_schedule?: string }[] | null;
  }

  interface UpcomingFadvRow {
    application_id: string;
    handoff_status: string;
    next_check_date: string;
    applications:
      | { reference_number?: string; applicant_name?: string }
      | { reference_number?: string; applicant_name?: string }[]
      | null;
  }

  let recentApps: DashAppRow[] = [];
  let missingQueue: DashAppRow[] = [];
  let upcomingFadv: UpcomingFadvRow[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      { data: allStatuses, error: statusErr },
      { data: recent, error: recentErr },
      { data: missing, error: missingErr },
      { data: fadvRows, error: fadvErr },
    ] = await Promise.all([
      admin.from('applications').select('status'),
      admin
        .from('applications')
        .select('id, reference_number, applicant_name, status, has_missing_items, submitted_at, created_at, jobs(title, days_schedule)')
        .order('created_at', { ascending: false })
        .limit(8),
      admin
        .from('applications')
        .select('id, reference_number, applicant_name, status, has_missing_items, submitted_at, created_at, jobs(title, days_schedule)')
        .eq('has_missing_items', true)
        .order('updated_at', { ascending: false })
        .limit(6),
      admin
        .from('fadv_handoffs')
        .select('application_id, handoff_status, next_check_date, applications(reference_number, applicant_name)')
        .not('next_check_date', 'is', null)
        .neq('handoff_status', 'closed')
        .order('next_check_date', { ascending: true })
        .limit(6),
    ]);

    queryError = firstQueryErrorMessage(
      [statusErr, recentErr, missingErr, fadvErr],
      'Failed to load recruiter dashboard'
    );

    if (!queryError) {
      for (const row of allStatuses ?? []) {
        const st = row.status as ApplicationStatus;
        if (st in statusCounts) statusCounts[st] += 1;
      }
      recentApps = (recent ?? []) as unknown as DashAppRow[];
      missingQueue = (missing ?? []) as unknown as DashAppRow[];
      upcomingFadv = (fadvRows ?? []) as unknown as UpcomingFadvRow[];
    }
  }

  const totalCount = Object.values(statusCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Recruiter Dashboard
          </h1>
          <p className="mt-1 text-sm text-[#5C586E]">
            Terminals 170 (Lewisberry) &amp; 176 (Middletown) · Non-automated human recruiting
            review &amp; First Advantage handoffs
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/recruiter/applications"
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]"
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            <span>Open Pipeline ({totalCount})</span>
          </Link>
          <Link
            href="/recruiter/flex"
            className="inline-flex min-h-[40px] items-center gap-2 border border-[#200C78] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2]"
          >
            <span>Flex Driver Pool</span>
          </Link>
          <Link
            href="/recruiter/exports"
            className="inline-flex min-h-[40px] items-center gap-2 border border-[#0E0B1F] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Audited Exports</span>
          </Link>
        </div>
      </div>

      {!smtpConfigured && (
        <div className="flex items-start gap-2.5 border border-[#B45309]/40 bg-[#FFFFFF] p-4 text-xs text-[#0E0B1F]">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>
            <strong>SMTP delivery deferred:</strong> Recruiter alerts and applicant follow-up emails
            log as &ldquo;Not sent: SMTP not configured&rdquo;. Use the Staging Missing-Item Link
            Copy panel inside each application during testing.
          </span>
        </div>
      )}

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load recruiter dashboard" message={queryError} />
      ) : (
        <>
          {/* 14 Pipeline Status Counts */}
          <section aria-label="Pipeline stage summary">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-widest text-[#5C586E]">
              14-Stage Recruiting Pipeline Counts
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {APPLICATION_STATUSES.map((st) => (
                <Link
                  key={st}
                  href={`/recruiter/applications?status=${encodeURIComponent(st)}`}
                  className="border border-[#DDD9CF] bg-[#FFFFFF] p-4 transition-colors hover:border-[#F4640C]"
                >
                  <span className="block font-mono text-2xl font-bold text-[#0E0B1F] tabular-nums">
                    {statusCounts[st]}
                  </span>
                  <span
                    className={`mt-1.5 inline-block border px-1.5 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[st]}`}
                  >
                    {APPLICATION_STATUS_LABELS[st]}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Missing Items & Immediate Action Queue */}
            <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
                <ShieldAlert className="h-4 w-4 text-[#B34100]" aria-hidden="true" />
                <span>Missing Items Requested ({missingQueue.length})</span>
              </h2>
              {missingQueue.length === 0 ? (
                <p className="text-xs text-[#5C586E]">No open missing-item requests pending.</p>
              ) : (
                <ul className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
                  {missingQueue.map((app) => (
                    <li key={app.id} className="flex items-center justify-between gap-3 p-3 text-xs">
                      <div>
                        <p className="font-semibold text-[#0E0B1F]">
                          {app.applicant_name || 'Draft'} ({app.reference_number})
                        </p>
                        <p className="mt-1">
                          <span
                            className={`inline-block border px-1.5 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[app.status] || 'border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'}`}
                          >
                            {APPLICATION_STATUS_LABELS[app.status] || app.status}
                          </span>
                        </p>
                      </div>
                      <Link
                        href={`/recruiter/applications/${app.id}`}
                        className="inline-flex items-center gap-1 font-semibold text-[#200C78] hover:underline"
                      >
                        <span>Review</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Upcoming First Advantage Next-Check Reminders */}
            <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
                <CalendarClock className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                <span>First Advantage Next-Check Reminders</span>
              </h2>
              {upcomingFadv.length === 0 ? (
                <p className="text-xs text-[#5C586E]">No scheduled First Advantage check dates.</p>
              ) : (
                <ul className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
                  {upcomingFadv.map((item) => {
                    const appInfo = Array.isArray(item.applications)
                      ? item.applications[0]
                      : item.applications;
                    return (
                      <li
                        key={item.application_id}
                        className="flex items-center justify-between gap-3 p-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[#0E0B1F]">
                            {appInfo?.applicant_name || 'Applicant'} ({appInfo?.reference_number || ''})
                          </p>
                          <p className="font-mono text-[#5C586E] tabular-nums">
                            Check by: {item.next_check_date} · {item.handoff_status}
                          </p>
                        </div>
                        <Link
                          href={`/recruiter/applications/${item.application_id}`}
                          className="inline-flex items-center gap-1 font-semibold text-[#200C78] hover:underline"
                        >
                          <span>Open</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Recent Applications */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
                Recent Applications
              </h2>
              <Link
                href="/recruiter/applications"
                className="text-xs font-semibold text-[#200C78] hover:underline"
              >
                View All Applications
              </Link>
            </div>

            {recentApps.length === 0 ? (
              <p className="text-xs text-[#5C586E]">No applications recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DDD9CF] text-[11px] uppercase tracking-wider text-[#5C586E]">
                      <th className="py-2.5 pr-4">Reference</th>
                      <th className="py-2.5 pr-4">Applicant</th>
                      <th className="py-2.5 pr-4">Opening</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDD9CF]">
                    {recentApps.map((app) => {
                      const jobObj = Array.isArray(app.jobs) ? app.jobs[0] : app.jobs;
                      return (
                        <tr key={app.id}>
                          <td className="py-2.5 pr-4 font-mono font-semibold text-[#0E0B1F] tabular-nums">
                            {app.reference_number}
                          </td>
                          <td className="py-2.5 pr-4 font-medium text-[#0E0B1F]">
                            {app.applicant_name || 'Draft'}
                          </td>
                          <td className="py-2.5 pr-4 text-[#5C586E]">
                            {jobObj?.title
                              ? `${jobObj.title} (${jobObj.days_schedule || ''})`
                              : 'Unassigned'}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`inline-block border px-2 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[app.status] || 'border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'}`}
                            >
                              {APPLICATION_STATUS_LABELS[app.status] || app.status}
                            </span>
                          </td>
                          <td className="py-2.5 text-right">
                            <Link
                              href={`/recruiter/applications/${app.id}`}
                              className="font-semibold text-[#200C78] hover:underline"
                            >
                              Review
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
