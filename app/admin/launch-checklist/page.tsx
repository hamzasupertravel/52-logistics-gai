import Link from 'next/link';
import { AlertOctagon, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getLaunchChecklistEvaluation } from '@/lib/admin/data';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';

export const dynamic = 'force-dynamic';

const CATEGORY_LABELS: Record<string, string> = {
  infrastructure: 'Infrastructure, Security & Email Delivery',
  brand_media: 'Brand, Media & Terminal Addresses',
  recruiting_legal: 'Recruiting, Legal & Retention',
  driver_operations: 'Driver Academy, Handbook, Safety & Systems',
  sign_off: 'Owner UAT & Cutover Sign-Off',
};

export default async function AdminLaunchChecklistPage() {
  await requireRole(['admin', 'temp_developer'], { requireMfa: true });

  const { environment, evaluation, queryError } = await getLaunchChecklistEvaluation();

  const grouped = Object.entries(CATEGORY_LABELS).map(([catKey, catLabel]) => ({
    key: catKey,
    label: catLabel,
    items: evaluation.items.filter((i) => i.category === catKey),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Production Launch Checklist
          </h1>
          <p className="mt-1 text-sm text-[#5C586E]">
            Environment: <span className="font-semibold uppercase">{environment}</span> · Terminals
            170 (Lewisberry) &amp; 176 (Middletown)
          </p>
        </div>
        <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
          <span className="text-[#15803D] font-bold">{evaluation.summary.pass} PASS</span>
          <span className="text-[#B45309] font-bold">{evaluation.summary.pending} PENDING</span>
          <span className="text-[#B91C1C] font-bold">{evaluation.summary.blocked} BLOCKED</span>
        </div>
      </div>

      {evaluation.productionBlocked ? (
        <div
          role="alert"
          className="flex items-start gap-3 border-2 border-[#B91C1C] bg-[#FEE2E2] p-4 text-sm text-[#7F1D1D]"
        >
          <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold uppercase tracking-wide">
              Launch Status: BLOCKED in Production
            </p>
            <p className="mt-1 text-xs">
              {evaluation.blockingReasons[0] ||
                'One or more required production launch gates are blocked.'}
            </p>
          </div>
        </div>
      ) : (
        <div
          role="status"
          className="flex items-start gap-3 border border-[#B45309]/40 bg-[#FEF3C7] p-4 text-sm text-[#0E0B1F]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <div>
            <p className="font-bold">
              {evaluation.summary.blocked > 0
                ? 'Staging Mode Active — Email Delivery & Deferred Gates Marked Blocked'
                : 'All Blocking Infrastructure Gates Passing — Complete Remaining Owner Approvals'}
            </p>
            <p className="mt-1 text-xs text-[#3F3B52]">
              Email delivery tests remain reported as Blocked (not Pass) until live SMTP delivers a
              verified test email. Setting <code className="font-mono">APP_ENV=production</code>{' '}
              hides all staging testing links and enforces live SMTP delivery before launch.
            </p>
          </div>
        </div>
      )}

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load launch checklist"
          message={queryError}
        />
      ) : (
        grouped.map((group) => (
        <section key={group.key} className="border border-[#DDD9CF] bg-[#FFFFFF]">
          <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-5 py-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              {group.label}
            </h2>
          </div>
          <div className="divide-y divide-[#DDD9CF]">
            {group.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  {item.status === 'pass' ? (
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]"
                      aria-hidden="true"
                    />
                  ) : item.status === 'blocked' ? (
                    <AlertOctagon
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
                  )}
                  <div>
                    <p className="text-sm font-bold text-[#0E0B1F]">{item.title}</p>
                    <p className="mt-1 text-xs text-[#5C586E]">{item.detail}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                  <span
                    className={`border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                      item.status === 'pass'
                        ? 'border-[#15803D]/30 bg-[#DCFCE7] text-[#14532D]'
                        : item.status === 'blocked'
                        ? 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#7F1D1D]'
                        : 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]'
                    }`}
                  >
                    {item.status === 'pass'
                      ? 'Pass'
                      : item.status === 'blocked'
                      ? 'Blocked'
                      : 'Pending Owner'}
                  </span>
                  <Link
                    href={item.href}
                    className="text-xs font-semibold text-[#200C78] hover:underline whitespace-nowrap"
                  >
                    {item.actionLabel}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
        ))
      )}
    </div>
  );
}
