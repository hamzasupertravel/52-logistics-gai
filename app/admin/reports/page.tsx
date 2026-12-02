import { requireRole } from '@/lib/auth/guards';
import { generateAdminReport } from '@/lib/admin/data';
import type { AdminReportResult, AdminReportType } from '@/lib/admin/reports';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ReportsClient } from '@/components/admin/ReportsClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ terminalId?: string; status?: string }>;
}) {
  await requireRole(['admin'], { requireMfa: true });
  const sp = (await searchParams) ?? {};
  const terminalId =
    sp.terminalId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sp.terminalId)
      ? sp.terminalId
      : null;
  const statusFilter = (sp.status || '').trim() || null;

  const admin = createSupabaseAdminClient();
  let queryError: string | null = null;
  let reports: Record<AdminReportType, AdminReportResult> | null = null;
  let terminals: Array<{
    id: string;
    code: string;
    name: string;
    city: string;
    state: string;
    is_active: boolean;
  }> = [];

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      applications,
      recruiterProcessing,
      fadvHandoffs,
      academyCompletion,
      overdueCompliance,
      terminalsRes,
    ] = await Promise.all([
      generateAdminReport('applications', terminalId, statusFilter),
      generateAdminReport('recruiter_processing', terminalId, statusFilter),
      generateAdminReport('fadv_handoffs', terminalId, statusFilter),
      generateAdminReport('academy_completion', terminalId, statusFilter),
      generateAdminReport('overdue_compliance', terminalId, statusFilter),
      admin
        .from('terminals')
        .select('id, code, name, city, state, is_active')
        .order('sort_order', { ascending: true }),
    ]);

    queryError =
      firstQueryErrorMessage([terminalsRes.error], 'Failed to load terminals for reports') ||
      applications.error ||
      recruiterProcessing.error ||
      fadvHandoffs.error ||
      academyCompletion.error ||
      overdueCompliance.error ||
      null;

    if (!queryError) {
      reports = {
        applications,
        recruiter_processing: recruiterProcessing,
        fadv_handoffs: fadvHandoffs,
        academy_completion: academyCompletion,
        overdue_compliance: overdueCompliance,
      };
      terminals = (terminalsRes.data ?? []) as typeof terminals;
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Operational Reports &amp; Exports
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Review hiring throughput, First Advantage follow-up cadence, Driver Academy completion,
          and overdue compliance items across terminals, and download RFC-4180 CSV or PDF reports.
        </p>
      </div>

      {queryError || !reports ? (
        <DatabaseQueryErrorAlert
          title="Unable to load operational reports"
          message={queryError || MISSING_SUPABASE_SECRET_ERROR}
        />
      ) : (
        <ReportsClient
          reports={reports}
          terminals={terminals}
          selectedTerminalId={terminalId || ''}
          selectedStatus={statusFilter || ''}
        />
      )}
    </div>
  );
}
