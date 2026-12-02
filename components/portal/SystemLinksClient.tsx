'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen, ExternalLink, Lock, PhoneCall, ShieldAlert } from 'lucide-react';
import type { PortalSystemResource } from '@/lib/portal/data';
import type { SystemLessonDirectorySummary } from '@/lib/portal/system-lessons';
import { SYSTEM_LESSON_STATUS_LABELS } from '@/lib/domain/system-lessons';
import { isSafeExternalUrl } from '@/lib/domain/rules';

function statusBadgeClasses(status: SystemLessonDirectorySummary['status']) {
  switch (status) {
    case 'complete':
      return 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]';
    case 'awaiting_practical':
    case 'passed':
      return 'border-[#0369A1]/30 bg-[#E0F2FE] text-[#075985]';
    case 'failed':
    case 'expired':
      return 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]';
    case 'in_progress':
      return 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]';
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

export function SystemLinksClient({
  systems,
  lessonSummaryBySystemId = {},
  isStaffPreview = false,
}: {
  systems: PortalSystemResource[];
  lessonSummaryBySystemId?: Record<string, SystemLessonDirectorySummary>;
  isStaffPreview?: boolean;
}) {
  function logClick(slug: string) {
    fetch(`/api/portal/systems/${encodeURIComponent(slug)}/click`, {
      method: 'POST',
      keepalive: true,
    }).catch(() => {});
  }

  return (
    <div className="space-y-5">
      {systems.map((sys) => {
        const isPendingApproval = !sys.owner_approved;
        const safeIosUrl = sys.ios_url && isSafeExternalUrl(sys.ios_url) ? sys.ios_url : null;
        const safeAndroidUrl =
          sys.android_url && isSafeExternalUrl(sys.android_url) ? sys.android_url : null;
        const safeWebUrl = sys.web_url && isSafeExternalUrl(sys.web_url) ? sys.web_url : null;
        const hasLinks = Boolean(safeIosUrl || safeAndroidUrl || safeWebUrl);
        const lessonSummary = lessonSummaryBySystemId[sys.id];

        const lessonButtonLabel = !lessonSummary
          ? null
          : isStaffPreview
            ? `Preview Lesson (${lessonSummary.approvalState})`
            : lessonSummary.status === 'complete'
              ? 'Review Lesson'
              : lessonSummary.status === 'not_started'
                ? 'Start lesson'
                : 'Continue';

        const lessonBadgeLabel = !lessonSummary
          ? null
          : lessonSummary.status === 'expired'
            ? 'Renewal needed'
            : SYSTEM_LESSON_STATUS_LABELS[lessonSummary.status];

        return (
          <article key={sys.id} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
            <div className="flex flex-col gap-2 border-b border-[#DDD9CF] pb-4 sm:flex-row sm:items-baseline sm:justify-between">
              <div>
                <p className="font-mono text-xs uppercase text-[#5C586E]">
                  {sys.resource_type.replace('_', ' ')} ·{' '}
                  {sys.is_required ? 'Required Operation Tool' : 'Reference Tool'}
                  {sys.is_restricted ? ' · Restricted' : ''}
                </p>
                <h2 className="mt-1 text-lg font-bold text-[#0E0B1F]">{sys.name}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {lessonSummary && lessonBadgeLabel && (
                  <span
                    className={`border px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase ${statusBadgeClasses(
                      lessonSummary.status
                    )}`}
                  >
                    {lessonBadgeLabel}
                  </span>
                )}
                <span
                  className={`font-mono text-xs font-semibold uppercase ${
                    isPendingApproval ? 'text-[#B45309]' : 'text-[#15803D]'
                  }`}
                >
                  {isPendingApproval ? 'Pending Owner Confirmation' : 'Approved Link'}
                </span>
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="space-y-2 text-sm">
                <p className="text-[#0E0B1F]">{sys.purpose}</p>
                <p className="text-xs text-[#5C586E]">
                  <span className="font-semibold text-[#0E0B1F]">Account Provisioning:</span>{' '}
                  {sys.account_creator}
                </p>
                <p className="text-xs text-[#5C586E]">
                  <span className="font-semibold text-[#0E0B1F]">Setup Notes:</span>{' '}
                  {sys.first_login_steps}
                </p>
                {sys.company_config && (
                  <p className="text-xs text-[#5C586E]">
                    <span className="font-semibold text-[#0E0B1F]">Configuration:</span>{' '}
                    {sys.company_config}
                  </p>
                )}

                {lessonSummary && lessonButtonLabel && (
                  <div className="pt-2">
                    <Link
                      href={`/portal/systems/${encodeURIComponent(sys.slug)}/lesson`}
                      className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#F7F6F2] transition-colors hover:bg-[#160755]"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{lessonButtonLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                    <span className="ml-3 font-mono text-xs text-[#5C586E]">
                      {lessonSummary.estimatedMinutes ? `~${lessonSummary.estimatedMinutes} min · ` : ''}
                      v{lessonSummary.versionNumber}
                      {lessonSummary.dueAt && lessonSummary.status !== 'complete'
                        ? ` · Due ${new Date(lessonSummary.dueAt).toLocaleDateString()}`
                        : ''}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between gap-4 bg-[#F7F6F2] p-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
                    Access Channels
                  </p>

                  {sys.owner_approved && hasLinks ? (
                    <div className="flex flex-wrap gap-2">
                      {safeIosUrl && (
                        <a
                          href={safeIosUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => logClick(sys.slug)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                        >
                          <span>Official iOS App</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                      {safeAndroidUrl && (
                        <a
                          href={safeAndroidUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => logClick(sys.slug)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                        >
                          <span>Official Android App</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                      {safeWebUrl && (
                        <a
                          href={safeWebUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => logClick(sys.slug)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-3.5 py-2 text-xs font-semibold text-[#F7F6F2] hover:bg-[#2C1299]"
                        >
                          <span>Open Official Portal</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  ) : sys.phone_number ? (
                    <div className="space-y-2">
                      <a
                        href={`tel:${sys.phone_number.replace(/[^0-9+]/g, '')}`}
                        onClick={() => logClick(sys.slug)}
                        className="inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-4 py-2 text-sm font-bold text-[#0E0B1F] hover:bg-[#FF7824]"
                      >
                        <PhoneCall className="h-4 w-4" aria-hidden="true" />
                        <span>Call {sys.phone_number}</span>
                      </a>
                      <p className="text-xs text-[#5C586E]">
                        Telephone procedure only — not a mobile app. Restricted PIN/step instructions pending owner approval.
                      </p>
                    </div>
                  ) : (
                    <p className="inline-flex items-center gap-2 text-xs font-semibold text-[#B45309]">
                      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        No direct link published yet — awaiting owner/FedEx confirmation.
                      </span>
                    </p>
                  )}
                </div>

                <div className="border-t border-[#DDD9CF] pt-3 text-xs text-[#5C586E]">
                  {sys.privacy_warning && (
                    <p className="flex items-start gap-1.5 text-[#0E0B1F]">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" aria-hidden="true" />
                      <span>{sys.privacy_warning}</span>
                    </p>
                  )}
                  {sys.support_contact && (
                    <p className="mt-1">
                      Support: <span className="font-mono">{sys.support_contact}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
