import { requireRole } from '@/lib/auth/guards';
import { ReportIncidentClient } from '@/components/portal/ReportIncidentClient';

export const dynamic = 'force-dynamic';

export default async function PortalReportIncidentPage() {
  // Available to any signed-in active role except temp_developer
  await requireRole(['driver', 'recruiter', 'content_manager', 'admin'], {
    requireMfa: false,
  });

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          Confidential Reporting · Security &amp; Technology
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Report a Technology or Data Incident
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Use this form to notify 52 Logistics management about a lost or compromised device,
          suspicious message, account issue, or accidental disclosure.
        </p>
      </div>

      <ReportIncidentClient />
    </div>
  );
}
