import { Download, FileCheck2 } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getAcknowledgementsLedgerData } from '@/lib/portal/data';
import { ProtectedContent } from '@/components/security/ProtectedContent';

export const dynamic = 'force-dynamic';

export default async function PortalAcknowledgementsPage() {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const records = await getAcknowledgementsLedgerData(session);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          Append-Only Compliance Ledger
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          My Acknowledgements &amp; Receipts
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[#5C586E]">
          Every electronic signature you submit for the Driver Handbook, Academy modules, Safety Center topics, Safety Meetings, or required Announcements is preserved here with a downloadable PDF receipt.
        </p>
      </div>

      {records.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="text-base font-bold text-[#0E0B1F]">No Electronic Signatures Recorded Yet</h2>
          <p className="mt-2 text-sm text-[#5C586E]">
            Once official policy items, handbook versions, or training modules are approved and signed by you, your receipts will appear here.
          </p>
        </div>
      ) : (
        <ProtectedContent>
          <div className="divide-y divide-[#DDD9CF] border border-[#DDD9CF] bg-[#FFFFFF]">
            {records.map((rec) => (
              <article
                key={rec.id}
                className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                    {rec.object_type.replace('_', ' ')} · Version {rec.object_version} · Signed{' '}
                    {new Date(rec.signed_at).toLocaleString()}
                  </p>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#0E0B1F]">
                    <FileCheck2 className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                    <span>{rec.objectTitle}</span>
                  </h2>
                  <p className="text-xs text-[#5C586E]">
                    Signed as <span className="font-semibold text-[#0E0B1F]">{rec.signature_name}</span> — &ldquo;{rec.exact_statement}&rdquo;
                  </p>
                </div>

                <a
                  href={`/api/portal/handbook/${rec.id}/receipt`}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap border border-[#DDD9CF] bg-[#F7F6F2] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download Receipt PDF</span>
                </a>
              </article>
            ))}
          </div>
        </ProtectedContent>
      )}
    </div>
  );
}
