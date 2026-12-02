import Link from 'next/link';
import { ArrowRight, Download, Search } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_BADGE_CLASSES,
  APPLICATION_STATUS_LABELS,
  type ApplicationStatus,
} from '@/lib/domain/rules';
import { isValidApplicationStatus } from '@/lib/recruiting/validation';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

export default async function RecruiterApplicationsPipelinePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    jobId?: string;
    terminalId?: string;
    recruiterId?: string;
    missingOnly?: string;
    from?: string;
    to?: string;
    page?: string;
  }>;
}) {
  await requireRole(['recruiter', 'admin'], { requireMfa: true });
  const sp = await searchParams;
  const admin = createSupabaseAdminClient();

  const q = (sp.q || '').trim();
  const statusFilter = sp.status && isValidApplicationStatus(sp.status) ? sp.status : '';
  const jobId = (sp.jobId || '').trim();
  const terminalId =
    sp.terminalId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sp.terminalId)
      ? sp.terminalId
      : '';
  const recruiterId = (sp.recruiterId || '').trim();
  const missingOnly = sp.missingOnly === '1';
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : '';
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : '';
  const page = Math.max(1, Number.parseInt(sp.page || '1', 10) || 1);

  interface PipelineRow {
    id: string;
    reference_number: string;
    applicant_name: string;
    preferred_name: string;
    city: string;
    state: string;
    status: ApplicationStatus;
    has_missing_items: boolean;
    is_flex: boolean;
    qualification_flags: unknown;
    submitted_at: string | null;
    created_at: string;
    jobs:
      | { title?: string; days_schedule?: string; terminal_location?: string }
      | Array<{ title?: string; days_schedule?: string; terminal_location?: string }>
      | null;
    terminals:
      | { name?: string; city?: string; state?: string }
      | Array<{ name?: string; city?: string; state?: string }>
      | null;
    fadv_handoffs: { handoff_status?: string } | { handoff_status?: string }[] | null;
    assigned: { full_name?: string } | { full_name?: string }[] | null;
  }

  let rows: PipelineRow[] = [];
  let totalRows = 0;
  let jobs: Array<{ id: string; title: string; days_schedule: string }> = [];
  let terminals: Array<{
    id: string;
    code: string;
    name: string;
    city: string;
    state: string;
    is_active: boolean;
  }> = [];
  let recruiters: Array<{ id: string; full_name: string }> = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      { data: jobsData, error: jobsErr },
      { data: recData, error: recErr },
      { data: termData, error: termErr },
    ] = await Promise.all([
      admin.from('jobs').select('id, title, days_schedule').order('sort_order', { ascending: true }),
      admin
        .from('profiles')
        .select('id, full_name')
        .in('role', ['recruiter', 'admin'])
        .eq('account_status', 'active')
        .order('full_name', { ascending: true }),
      admin
        .from('terminals')
        .select('id, code, name, city, state, is_active')
        .order('sort_order', { ascending: true }),
    ]);

    let query = admin
      .from('applications')
      .select(
        'id, reference_number, applicant_name, preferred_name, city, state, status, has_missing_items, is_flex, qualification_flags, submitted_at, created_at, jobs(title, days_schedule, terminal_location), terminals(name, city, state), fadv_handoffs(handoff_status), assigned:profiles!applications_assigned_recruiter_id_fkey(full_name)',
        { count: 'exact' }
      )
      .order('created_at', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

    if (statusFilter) query = query.eq('status', statusFilter);
    if (jobId) query = query.eq('job_id', jobId);
    if (terminalId) query = query.eq('terminal_id', terminalId);
    if (recruiterId) query = query.eq('assigned_recruiter_id', recruiterId);
    if (missingOnly) query = query.eq('has_missing_items', true);
    if (from) query = query.gte('created_at', `${from}T00:00:00.000Z`);
    if (to) query = query.lte('created_at', `${to}T23:59:59.999Z`);
    if (q) {
      const safeQ = q.replace(/[%_,]/g, ' ').trim();
      if (safeQ) {
        query = query.or(
          `reference_number.ilike.%${safeQ}%,applicant_name.ilike.%${safeQ}%,email.ilike.%${safeQ}%`
        );
      }
    }

    const { data, count, error: appErr } = await query;

    queryError = firstQueryErrorMessage(
      [jobsErr, recErr, termErr, appErr],
      'Failed to load applications pipeline'
    );

    if (!queryError) {
      jobs = (jobsData ?? []) as typeof jobs;
      recruiters = (recData ?? []) as typeof recruiters;
      terminals = (termData ?? []) as typeof terminals;
      rows = (data ?? []) as unknown as PipelineRow[];
      totalRows = count ?? rows.length;
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));

  function buildPageHref(nextPage: number): string {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statusFilter) params.set('status', statusFilter);
    if (jobId) params.set('jobId', jobId);
    if (terminalId) params.set('terminalId', terminalId);
    if (recruiterId) params.set('recruiterId', recruiterId);
    if (missingOnly) params.set('missingOnly', '1');
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('page', String(nextPage));
    return `/recruiter/applications?${params.toString()}`;
  }

  const exportParams = new URLSearchParams();
  if (statusFilter) exportParams.set('status', statusFilter);
  if (terminalId) exportParams.set('terminalId', terminalId);
  if (jobId) exportParams.set('jobId', jobId);
  if (missingOnly) exportParams.set('missingOnly', '1');
  if (from) exportParams.set('from', from);
  if (to) exportParams.set('to', to);
  const exportHref = exportParams.toString()
    ? `/recruiter/exports?${exportParams.toString()}`
    : '/recruiter/exports';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Applications Pipeline
          </h1>
          <p className="mt-1 text-xs text-[#5C586E] tabular-nums">
            Showing {rows.length} of {totalRows} applications · Voluntary demographics strictly
            excluded
          </p>
        </div>

        <Link
          href={exportHref}
          className="inline-flex min-h-[40px] items-center gap-2 border border-[#0E0B1F] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Export Filtered List</span>
        </Link>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load applications pipeline"
          message={queryError}
        />
      ) : (
        <>
          {/* Filters */}
          <form
            method="GET"
            className="grid grid-cols-1 gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 sm:grid-cols-2 lg:grid-cols-7"
          >
            <div className="lg:col-span-2">
              <label htmlFor="q" className="block text-[11px] font-bold uppercase text-[#5C586E]">
                Search Name, Email, or Reference
              </label>
              <div className="relative mt-1">
                <input
                  id="q"
                  name="q"
                  type="text"
                  defaultValue={q}
                  placeholder="e.g. 52L-2026 or Doe"
                  className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] pl-3 pr-8 text-xs focus:border-[#200C78] focus:outline-none"
                />
                <Search
                  className="pointer-events-none absolute right-2.5 top-3 h-4 w-4 text-[#5C586E]"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div>
              <label htmlFor="status" className="block text-[11px] font-bold uppercase text-[#5C586E]">
                Status
              </label>
              <select
                id="status"
                name="status"
                defaultValue={statusFilter}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 text-xs"
              >
                <option value="">All 14 Statuses</option>
                {APPLICATION_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {APPLICATION_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="terminalId" className="block text-[11px] font-bold uppercase text-[#5C586E]">
                Terminal
              </label>
              <select
                id="terminalId"
                name="terminalId"
                defaultValue={terminalId}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 text-xs"
              >
                <option value="">All Terminals</option>
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.city}) {!t.is_active ? '(Inactive)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="jobId" className="block text-[11px] font-bold uppercase text-[#5C586E]">
                Opening
              </label>
              <select
                id="jobId"
                name="jobId"
                defaultValue={jobId}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 text-xs"
              >
                <option value="">All Openings</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} ({j.days_schedule})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="recruiterId"
                className="block text-[11px] font-bold uppercase text-[#5C586E]"
              >
                Assigned
              </label>
              <select
                id="recruiterId"
                name="recruiterId"
                defaultValue={recruiterId}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 text-xs"
              >
                <option value="">Anyone</option>
                {recruiters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#0E0B1F]">
                <input
                  type="checkbox"
                  name="missingOnly"
                  value="1"
                  defaultChecked={missingOnly}
                  className="h-4 w-4 accent-[#200C78]"
                />
                <span>Missing items only</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="min-h-[40px] flex-1 bg-[#200C78] px-3 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]"
                >
                  Filter
                </button>
                <Link
                  href="/recruiter/applications"
                  className="inline-flex min-h-[40px] items-center border border-[#DDD9CF] px-3 text-xs text-[#5C586E] hover:border-[#0E0B1F]"
                >
                  Reset
                </Link>
              </div>
            </div>
          </form>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF] md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Applicant</th>
                  <th className="px-4 py-3">Opening</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Flags</th>
                  <th className="px-4 py-3">First Advantage</th>
                  <th className="px-4 py-3">Assigned</th>
                  <th className="px-4 py-3 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD9CF]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-[#5C586E]">
                      No applications match the current filters.
                    </td>
                  </tr>
                ) : (
                  rows.map((app) => {
                    const jobObj = Array.isArray(app.jobs) ? app.jobs[0] : app.jobs;
                    const termObj = Array.isArray(app.terminals) ? app.terminals[0] : app.terminals;
                    const fadvObj = Array.isArray(app.fadv_handoffs)
                      ? app.fadv_handoffs[0]
                      : app.fadv_handoffs;
                    const assignedObj = Array.isArray(app.assigned) ? app.assigned[0] : app.assigned;
                    const flagCount = Array.isArray(app.qualification_flags)
                      ? app.qualification_flags.length
                      : 0;
                    const termText = termObj?.name
                      ? `${termObj.name} (${termObj.city})`
                      : app.is_flex
                      ? 'Flex Pool'
                      : jobObj?.terminal_location || '';

                    return (
                      <tr key={app.id} className="hover:bg-[#F7F6F2]/70">
                        <td className="px-4 py-3 font-mono font-semibold text-[#0E0B1F] tabular-nums">
                          {app.reference_number}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0E0B1F]">
                            {app.applicant_name || 'Draft'}
                          </p>
                          <p className="text-[11px] text-[#5C586E]">
                            {[app.city, app.state].filter(Boolean).join(', ')}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[#5C586E]">
                          <p>
                            {jobObj?.title
                              ? `${jobObj.title} (${jobObj.days_schedule || ''})`
                              : 'Unassigned'}
                          </p>
                          {termText && <p className="text-[11px] text-[#5C586E]">{termText}</p>}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block border px-2 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[app.status] || 'border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'}`}
                          >
                            {APPLICATION_STATUS_LABELS[app.status] || app.status}
                          </span>
                          {app.has_missing_items && (
                            <span className="block text-[11px] font-semibold text-[#B45309]">
                              Missing items open
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#5C586E]">
                          {flagCount}
                        </td>
                        <td className="px-4 py-3 text-[#5C586E]">
                          {fadvObj?.handoff_status || 'not_started'}
                        </td>
                        <td className="px-4 py-3 text-[#5C586E]">
                          {assignedObj?.full_name || 'Unassigned'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/recruiter/applications/${app.id}`}
                            className="inline-flex items-center gap-1 font-bold text-[#200C78] hover:underline"
                          >
                            <span>Open</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="space-y-3 md:hidden">
            {rows.length === 0 ? (
              <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 text-center text-xs text-[#5C586E]">
                No applications match the current filters.
              </div>
            ) : (
              rows.map((app) => {
                const jobObj = Array.isArray(app.jobs) ? app.jobs[0] : app.jobs;
                return (
                  <Link
                    key={app.id}
                    href={`/recruiter/applications/${app.id}`}
                    className="block border border-[#DDD9CF] bg-[#FFFFFF] p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#200C78] tabular-nums">
                        {app.reference_number}
                      </span>
                      <span
                        className={`inline-block border px-2 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[app.status] || 'border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'}`}
                      >
                        {APPLICATION_STATUS_LABELS[app.status] || app.status}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#0E0B1F]">
                      {app.applicant_name || 'Saved Draft'}
                    </p>
                    <p className="text-xs text-[#5C586E]">
                      {jobObj?.title ? `${jobObj.title} (${jobObj.days_schedule || ''})` : 'Unassigned'}
                    </p>
                  </Link>
                );
              })
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-3 text-xs">
              <span className="font-mono text-[#5C586E] tabular-nums">
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                {page > 1 && (
                  <Link
                    href={buildPageHref(page - 1)}
                    className="border border-[#DDD9CF] px-3 py-1.5 font-semibold hover:border-[#0E0B1F]"
                  >
                    Previous
                  </Link>
                )}
                {page < totalPages && (
                  <Link
                    href={buildPageHref(page + 1)}
                    className="border border-[#DDD9CF] px-3 py-1.5 font-semibold hover:border-[#0E0B1F]"
                  >
                    Next
                  </Link>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
