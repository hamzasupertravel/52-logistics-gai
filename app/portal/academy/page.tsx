import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, CheckCircle2, Clock, Lock } from 'lucide-react';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getAcademyOverviewData } from '@/lib/portal/data';
import { MODULE_STATUS_LABELS } from '@/lib/portal/academy';

export const dynamic = 'force-dynamic';

export default async function PortalAcademyPage() {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const { driverRecord, modules } = await getAcademyOverviewData(session);
  const completedCount = modules.filter(
    (m) => m.progress?.status === 'completed' || m.progress?.status === 'verified'
  ).length;
  const approvedCount = modules.filter((m) => m.approval_state === 'approved').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[#DDD9CF] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase text-[#5C586E]">
            {session.role === 'driver' && driverRecord?.terminalName
              ? driverRecord.terminalName
              : 'All Operating Terminals'}{' '}
            · Structured Driver Onboarding
          </p>
          <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
            Driver Academy
          </h1>
        </div>
        <div className="font-mono text-xs text-[#0E0B1F] tabular-nums">
          <span className="font-bold text-[#200C78]">{completedCount}</span> of {modules.length} modules completed ({approvedCount} owner-approved)
        </div>
      </div>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 text-sm text-[#5C586E]">
        <p className="leading-relaxed">
          Each approved Driver Academy module enforces server-verified progress: reviewing required materials and accessible transcripts, passing any required Knowledge Check, and submitting your electronic certification signature. Modules marked Pending Approval remain locked until 52 Logistics administration finalizes and approves their official content.
        </p>
      </section>

      <div className="space-y-4">
        {modules.map((mod) => {
          const status = mod.progress?.status ?? 'not_started';
          const isApproved = mod.approval_state === 'approved' && Boolean(mod.currentVersion);
          const isDone = status === 'completed' || status === 'verified';

          return (
            <article key={mod.id} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                    Module 0{mod.module_number} ·{' '}
                    {isApproved ? `Approved v${mod.currentVersion?.version_number}` : 'Pending Owner Approval'}
                    {mod.dueDate ? ` · Due ${new Date(mod.dueDate).toLocaleDateString()}` : ''}
                  </p>
                  <h2 className="text-lg font-bold text-[#0E0B1F]">{mod.title}</h2>
                  <p className="text-sm text-[#5C586E]">{mod.objective}</p>
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end shrink-0">
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase ${
                      isDone
                        ? 'text-[#15803D]'
                        : !mod.eligibility.completable
                          ? 'text-[#B45309]'
                          : 'text-[#200C78]'
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : !mod.eligibility.completable ? (
                      <Lock className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Clock className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {!isApproved
                        ? 'Pending Approval'
                        : mod.eligibility.lockReason === 'prerequisite_incomplete'
                          ? 'Prerequisite Locked'
                          : MODULE_STATUS_LABELS[status]}
                    </span>
                  </span>

                  <Link
                    href={`/portal/academy/${mod.slug}`}
                    className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap bg-[#200C78] px-4 py-2 text-xs font-semibold text-[#F7F6F2] transition-colors hover:bg-[#2C1299]"
                  >
                    <span>{isDone ? 'Review Module' : 'Open Module'}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
