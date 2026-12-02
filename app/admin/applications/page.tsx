import Link from 'next/link';
import { ExternalLink, ShieldCheck } from 'lucide-react';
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

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams?: Promise<{ terminalId?: string; status?: string }>;
}) {
  await requireRole(['admin'], { requireMfa: true });
  const sp = (await searchParams) ?? {};
  const terminalId =
    sp.terminalId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sp.terminalId)
      ? sp.terminalId
      : '';
  const statusFilter = sp.status && isValidApplicationStatus(sp.status) ? sp.status : '';

  const admin = createSupabaseAdminClient();

  let apps: Array<{
    id: string;
    reference_number: string;
    applicant_name: string;
    email: string;
    status: ApplicationStatus;
    has_missing_items: boolean;
    submitted_at: string | null;
    created_at: string;
    jobTitle: string;
    terminalLabel: string;
    isFlex: boolean;
  }> = [];
  let terminals: Array<{
    id: string;
    code: string;
    name: string;
    city: string;
    state: string;
    is_active: boolean;
  }> = [];
  let demographicsCount = 0;
  let demographicsEnabled = false;
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    let appQuery = admin
      .from('applications')
      .select(
        'id, reference_number, applicant_name, email, status, has_missing_items, submitted_at, created_at, is_flex, terminal_id, jobs(title, terminal_location), terminals(name, city, state)'
      )
      .order('created_at', { ascending: false })
      .limit(100);

    if (terminalId) {
      appQuery = appQuery.eq('terminal_id', terminalId);
    }
    if (statusFilter) {
      appQuery = appQuery.eq('status', statusFilter);
    }

    const [
      { data: appRows, error: appErr },
      { count: demoCount, error: demoCountErr },
      { data: demoSetting, error: demoSettingErr },
      { data: terminalRows, error: terminalErr },
    ] = await Promise.all([
      appQuery,
      admin.from('voluntary_demographics').select('id', { count: 'exact', head: true }),
      admin
        .from('settings')
        .select('value')
        .eq('key', 'voluntary_demographics_enabled')
        .maybeSingle(),
      admin
        .from('terminals')
        .select('id, code, name, city, state, is_active')
        .order('sort_order', { ascending: true }),
    ]);

    queryError = firstQueryErrorMessage(
      [appErr, demoCountErr, demoSettingErr, terminalErr],
      'Failed to load applications'
    );

    if (!queryError) {
      terminals = (terminalRows ?? []) as typeof terminals;

      apps = (appRows ?? []).map((row) => {
        const jobRaw = row.jobs as unknown as
          | { title?: string; terminal_location?: string }
          | Array<{ title?: string; terminal_location?: string }>
          | null;
        const job = Array.isArray(jobRaw) ? jobRaw[0] : jobRaw;

        const termRaw = row.terminals as unknown as
          | { name?: string; city?: string; state?: string }
          | Array<{ name?: string; city?: string; state?: string }>
          | null;
        const term = Array.isArray(termRaw) ? termRaw[0] : termRaw;

        return {
          id: row.id,
          reference_number: row.reference_number,
          applicant_name: row.applicant_name,
          email: row.email,
          status: row.status as ApplicationStatus,
          has_missing_items: Boolean(row.has_missing_items),
          submitted_at: row.submitted_at,
          created_at: row.created_at,
          jobTitle: job?.title || 'General Opening',
          terminalLabel: term?.name
            ? `${term.name} (${term.city}, ${term.state})`
            : job?.terminal_location || 'Multi-Terminal / Flex',
          isFlex: Boolean(row.is_flex),
        };
      });

      demographicsCount = demoCount ?? 0;
      const val = (demoSetting?.value ?? {}) as { enabled?: boolean };
      demographicsEnabled = Boolean(val.enabled);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Applications &amp; Segregated EEO Oversight
          </h1>
          <p className="mt-1 text-sm text-[#5C586E]">
            Administrator recruiting oversight across terminals and Flex Driver Program submissions.
          </p>
        </div>
        <Link
          href="/recruiter"
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
        >
          <span>Open Recruiter Workspace</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load applications" message={queryError} />
      ) : (
        <>
          {/* Segregated Voluntary Demographics Card (Admin-only) */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 text-[#200C78]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-[#0E0B1F]">
                    Segregated Voluntary Demographics (EEO Isolation)
                  </h2>
                  <p className="mt-1 text-xs text-[#5C586E]">
                    Stored in <code className="font-mono">voluntary_demographics</code>, strictly
                    isolated from recruiters and standard recruiting exports. Collection state:{' '}
                    <span className="font-semibold text-[#0E0B1F]">
                      {demographicsEnabled ? 'Enabled (Legal Approved)' : 'Disabled (Pending Legal Review)'}
                    </span>
                    .
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="font-mono text-2xl font-bold text-[#200C78] tabular-nums">
                  {demographicsCount}
                </p>
                <Link href="/admin/forms" className="text-xs font-semibold text-[#200C78] hover:underline">
                  Configure EEO Gate &rarr;
                </Link>
              </div>
            </div>
          </section>

          <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
                Recent Applications ({apps.length})
              </h2>
              <form method="GET" className="flex flex-wrap items-center gap-2">
                <label htmlFor="admin-status-filter" className="text-xs font-semibold text-[#5C586E]">
                  Status:
                </label>
                <select
                  id="admin-status-filter"
                  name="status"
                  defaultValue={statusFilter}
                  className="border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#0E0B1F]"
                >
                  <option value="">All 14 Statuses</option>
                  {APPLICATION_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {APPLICATION_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
                <label htmlFor="admin-terminal-filter" className="text-xs font-semibold text-[#5C586E]">
                  Terminal:
                </label>
                <select
                  id="admin-terminal-filter"
                  name="terminalId"
                  defaultValue={terminalId}
                  className="border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#0E0B1F]"
                >
                  <option value="">All Terminals &amp; Flex</option>
                  {terminals.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.city}) {!t.is_active ? '(Inactive)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="border border-[#200C78] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#200C78] hover:bg-[#200C78] hover:text-[#FFFFFF]"
                >
                  Filter
                </button>
              </form>
            </div>
            {apps.length === 0 ? (
              <p className="p-6 text-sm text-[#5C586E]">No employment applications match this filter yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-[#DDD9CF] text-left text-xs">
                  <thead className="bg-[#F7F6F2] text-[#5C586E]">
                    <tr>
                      <th className="px-4 py-3 font-semibold uppercase">Reference #</th>
                      <th className="px-4 py-3 font-semibold uppercase">Applicant</th>
                      <th className="px-4 py-3 font-semibold uppercase">Opening</th>
                      <th className="px-4 py-3 font-semibold uppercase">Terminal</th>
                      <th className="px-4 py-3 font-semibold uppercase">Status</th>
                      <th className="px-4 py-3 font-semibold uppercase">Submitted</th>
                      <th className="px-4 py-3 font-semibold uppercase">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDD9CF]">
                    {apps.map((app) => (
                      <tr key={app.id}>
                        <td className="px-4 py-3 font-mono font-semibold text-[#200C78]">
                          {app.reference_number}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#0E0B1F]">
                            {app.applicant_name || 'Saved Draft'}
                          </p>
                          <p className="font-mono text-[11px] text-[#5C586E]">{app.email}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span>{app.jobTitle}</span>
                          {app.isFlex && (
                            <span className="ml-1.5 inline-block border border-[#200C78]/30 bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#200C78]">
                              Flex
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[#5C586E]">{app.terminalLabel}</td>
                        <td className="px-4 py-3 font-medium">
                          <span
                            className={`inline-block border px-2 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[app.status] || 'border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'}`}
                          >
                            {APPLICATION_STATUS_LABELS[app.status] || app.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          {app.submitted_at
                            ? new Date(app.submitted_at).toLocaleDateString()
                            : 'Not submitted'}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/admin/applications/${app.id}`}
                            className="font-semibold text-[#200C78] hover:underline"
                          >
                            Review &rarr;
                          </Link>
                        </td>
                      </tr>
                    ))}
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
