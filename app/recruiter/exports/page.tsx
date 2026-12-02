import Link from 'next/link';
import { ArrowLeft, Download, FileSpreadsheet, FileText, ShieldCheck } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS } from '@/lib/domain/rules';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function RecruiterExportsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    status?: string;
    terminalId?: string;
    jobId?: string;
    from?: string;
    to?: string;
    q?: string;
  }>;
}) {
  await requireRole(['recruiter', 'admin'], { requireMfa: true });
  const sp = (await searchParams) ?? {};
  const defaultStatus = (sp.status || '').trim();
  const defaultTerminalId = (sp.terminalId || '').trim();
  const defaultJobId = (sp.jobId || '').trim();
  const defaultFrom = (sp.from || '').trim();
  const defaultTo = (sp.to || '').trim();
  const defaultQ = (sp.q || '').trim();
  const admin = createSupabaseAdminClient();

  let jobs: Array<{ id: string; title: string; days_schedule: string }> = [];
  let terminals: Array<{
    id: string;
    name: string;
    city: string;
    state: string;
    is_active: boolean;
  }> = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [{ data: jobsData, error: jobsErr }, { data: termsData, error: termsErr }] =
      await Promise.all([
        admin.from('jobs').select('id, title, days_schedule').order('sort_order', { ascending: true }),
        admin
          .from('terminals')
          .select('id, name, city, state, is_active')
          .order('sort_order', { ascending: true }),
      ]);
    queryError = firstQueryErrorMessage(
      [jobsErr, termsErr],
      'Failed to load export filter options'
    );
    if (!queryError) {
      jobs = (jobsData ?? []) as typeof jobs;
      terminals = (termsData ?? []) as typeof terminals;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
        <div>
          <Link
            href="/recruiter"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Recruiter Dashboard</span>
          </Link>
          <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
            Approved Recruiting Exports
          </h1>
          <p className="mt-1 text-xs text-[#5C586E]">
            Formula-safe CSV and PDF reports of approved application fields · Every export is
            recorded in the audit log
          </p>
        </div>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load recruiting exports" message={queryError} />
      ) : (
        <>
          <div className="border border-[#15803D]/30 bg-[#FFFFFF] p-4 text-xs text-[#0E0B1F] flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
            <span>
              <strong>Data boundary enforced:</strong> Segregated voluntary demographic fields, private
              upload bytes, internal recruiting notes, and resume/missing-item tokens are excluded from
              all exports. CSV cells neutralize formula prefixes (<code className="font-mono">= + - @</code>).
            </span>
          </div>

          <form
            method="GET"
            action="/api/recruiter/exports"
            className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-5 max-w-3xl"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="status" className="block text-xs font-bold uppercase text-[#5C586E]">
                  Filter by Pipeline Stage
                </label>
                <select
                  id="status"
                  name="status"
                  defaultValue={defaultStatus}
                  className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 text-xs"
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
                <label htmlFor="terminalId" className="block text-xs font-bold uppercase text-[#5C586E]">
                  Filter by Terminal
                </label>
                <select
                  id="terminalId"
                  name="terminalId"
                  defaultValue={defaultTerminalId}
                  className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 text-xs"
                >
                  <option value="">All Terminals &amp; Flex</option>
                  {terminals.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.city}, {t.state}){t.is_active === false ? ' (Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="jobId" className="block text-xs font-bold uppercase text-[#5C586E]">
                  Filter by Opening
                </label>
                <select
                  id="jobId"
                  name="jobId"
                  defaultValue={defaultJobId}
                  className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 text-xs"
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
                <label htmlFor="from" className="block text-xs font-bold uppercase text-[#5C586E]">
                  Created From Date
                </label>
                <input
                  id="from"
                  name="from"
                  type="date"
                  defaultValue={defaultFrom}
                  className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 text-xs"
                />
              </div>

              <div>
                <label htmlFor="to" className="block text-xs font-bold uppercase text-[#5C586E]">
                  Created To Date
                </label>
                <input
                  id="to"
                  name="to"
                  type="date"
                  defaultValue={defaultTo}
                  className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="q" className="block text-xs font-bold uppercase text-[#5C586E]">
                Optional Name / Reference Filter
              </label>
              <input
                id="q"
                name="q"
                type="text"
                defaultValue={defaultQ}
                placeholder="Search text..."
                className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-3 border-t border-[#DDD9CF] pt-4">
              <button
                type="submit"
                name="format"
                value="csv"
                className="inline-flex min-h-[44px] items-center gap-2 bg-[#200C78] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>Download Approved CSV</span>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="submit"
                name="format"
                value="pdf"
                className="inline-flex min-h-[44px] items-center gap-2 border border-[#0E0B1F] bg-[#F7F6F2] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#0E0B1F] hover:text-[#F7F6F2]"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Download Approved PDF</span>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
