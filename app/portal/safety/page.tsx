import Link from 'next/link';
import { ArrowRight, CheckCircle2, Clock, Lock } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getSafetyCenterData } from '@/lib/portal/data';
import { ProtectedContent } from '@/components/security/ProtectedContent';

export const dynamic = 'force-dynamic';

export default async function PortalSafetyPage() {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const { driverRecord, topics } = await getSafetyCenterData(session);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          {session.role === 'driver' && driverRecord?.terminalName
            ? driverRecord.terminalName
            : 'All Operating Terminals'}{' '}
          · Safety Standards &amp; Procedures
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Safety Center
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[#5C586E]">
          Review company safety expectations, source-attributed federal guidance, and operational safety procedures. Draft items await owner/safety approval before counting as final policy.
        </p>
      </div>

      <ProtectedContent>
        <div className="grid gap-4 md:grid-cols-2">
          {topics.map((topic) => {
            const isApproved = topic.status === 'approved';
            const isSigned = Boolean(topic.acknowledgedAt);

            return (
              <article
                key={topic.id}
                className="flex flex-col justify-between border border-[#DDD9CF] bg-[#FFFFFF] p-6"
              >
                <div>
                  <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                    {topic.source_name || '52 Logistics Safety'}
                    {topic.is_restricted ? ' · Restricted' : ''}
                    {` · v${topic.version_label}`}
                  </p>
                  <h2 className="mt-1.5 text-lg font-bold text-[#0E0B1F]">{topic.topic}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#5C586E]">
                    {topic.summary_markdown}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#DDD9CF] pt-4">
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase ${
                      isSigned
                        ? 'text-[#15803D]'
                        : !isApproved
                          ? 'text-[#B45309]'
                          : 'text-[#200C78]'
                    }`}
                  >
                    {isSigned ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : !isApproved ? (
                      <Lock className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Clock className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {isSigned ? 'Acknowledged' : !isApproved ? 'Draft / Pending' : 'Ready to Sign'}
                    </span>
                  </span>

                  <Link
                    href={`/portal/safety/${topic.slug}`}
                    className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] px-3.5 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                  >
                    <span>Read Topic</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </ProtectedContent>
    </div>
  );
}
