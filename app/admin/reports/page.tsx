import { requireRole } from '@/lib/auth/guards';
import { generateAdminReport } from '@/lib/admin/data';
import type { AdminReportResult, AdminReportType } from '@/lib/admin/reports';
import { ReportsClient } from '@/components/admin/ReportsClient';

export const dynamic = 'force-dynamic';

export default async function AdminReportsPage() {
  await requireRole(['admin'], { requireMfa: true });

  const [
    applications,
    recruiterProcessing,
    fadvHandoffs,
    academyCompletion,
    overdueCompliance,
  ] = await Promise.all([
    generateAdminReport('applications'),
    generateAdminReport('recruiter_processing'),
    generateAdminReport('fadv_handoffs'),
    generateAdminReport('academy_completion'),
    generateAdminReport('overdue_compliance'),
  ]);

  const reports: Record<AdminReportType, AdminReportResult> = {
    applications,
    recruiter_processing: recruiterProcessing,
    fadv_handoffs: fadvHandoffs,
    academy_completion: academyCompletion,
    overdue_compliance: overdueCompliance,
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Operational Reports &amp; Exports
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Review hiring throughput, First Advantage follow-up cadence, Driver Academy completion,
          and overdue compliance items, and download RFC-4180 CSV or PDF reports.
        </p>
      </div>

      <ReportsClient reports={reports} />
    </div>
  );
}
