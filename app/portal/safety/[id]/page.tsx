import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getSafetyResourceDetail } from '@/lib/portal/data';
import { SafeProse } from '@/components/portal/SafeProse';
import { SafetyAckClient } from '@/components/portal/SafetyAckClient';
import { ProtectedContent } from '@/components/security/ProtectedContent';

export const dynamic = 'force-dynamic';

export default async function PortalSafetyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const { id } = await params;
  const detail = await getSafetyResourceDetail(session, id);
  if (!detail) {
    notFound();
  }

  const { resource, signedAcknowledgement, quiz } = detail;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <Link
          href="/portal/safety"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Safety Center</span>
        </Link>
        <p className="mt-3 font-mono text-xs uppercase text-[#5C586E] tabular-nums">
          {resource.owner_name} · Version {resource.version_label}
          {resource.effective_date ? ` · Effective ${resource.effective_date}` : ''}
          {resource.review_date ? ` · Reviewed ${resource.review_date}` : ''}
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          {resource.topic}
        </h1>
      </div>

      <ProtectedContent>
        <article className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="space-y-4">
            {resource.summary_markdown && (
              <div className="bg-[#F7F6F2] p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
                  Topic Summary
                </p>
                <div className="mt-2">
                  <SafeProse markdown={resource.summary_markdown} />
                </div>
              </div>
            )}

            {resource.full_text_markdown ? (
              <SafeProse markdown={resource.full_text_markdown} />
            ) : (
              <p className="text-sm text-[#5C586E]">
                Detailed full-text standard operating wording for this safety topic is pending owner and safety officer approval.
              </p>
            )}

            {resource.media_url && (
              <div className="border-t border-[#DDD9CF] pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
                  Safety Video Briefing
                </p>
                <video
                  controls
                  preload="metadata"
                  className="mt-2 max-h-[360px] w-full bg-[#0E0B1F]"
                  src={resource.media_url}
                >
                  Your browser does not support video playback.
                </video>
              </div>
            )}

            {resource.transcript_markdown && (
              <div className="border-t border-[#DDD9CF] pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
                  Accessible Transcript
                </p>
                <div className="mt-2">
                  <SafeProse markdown={resource.transcript_markdown} />
                </div>
              </div>
            )}

            {resource.source_url && (
              <div className="border-t border-[#DDD9CF] pt-4">
                <a
                  href={resource.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-2 border border-[#DDD9CF] px-3.5 py-2 text-xs font-semibold text-[#200C78] hover:border-[#200C78]"
                >
                  <span>Source Reference ({resource.source_name || 'Official Guidance'})</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        </article>
      </ProtectedContent>

      <SafetyAckClient
        resourceId={resource.id}
        status={resource.status}
        requiresAcknowledgement={resource.requires_acknowledgement}
        acknowledgementStatement={
          resource.acknowledgement_statement?.trim() ||
          `I have reviewed ${resource.topic} (${resource.version_label}).`
        }
        signedAcknowledgement={signedAcknowledgement}
        quiz={quiz}
        isDriverAccount={session.role === 'driver'}
        defaultSignerName={session.fullName || ''}
      />
    </div>
  );
}
