'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  Lock,
  PhoneCall,
  ShieldAlert,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { SafeProse } from '@/components/portal/SafeProse';
import { ProtectedContent } from '@/components/security/ProtectedContent';
import { isSafeExternalUrl } from '@/lib/domain/rules';
import {
  COMPLETION_EVIDENCE_LABELS,
  formatSourceLabel,
  getCompletionRequirementSummary,
  isQuizUnlocked,
  lessonRequiresQuiz,
  SYSTEM_LESSON_STATUS_LABELS,
  type SystemLessonProgressRecord,
} from '@/lib/domain/system-lessons';
import type { PortalSystemLessonDetail } from '@/lib/portal/system-lessons';

function statusToneClasses(status: SystemLessonProgressRecord['status']) {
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

export function SystemLessonWorkspace({ detail }: { detail: PortalSystemLessonDetail }) {
  const router = useRouter();
  const { system, lesson, isStaffPreview, quiz } = detail;

  const [progress, setProgress] = useState<SystemLessonProgressRecord>(
    detail.progress ?? {
      driver_id: '',
      system_lesson_id: lesson.id,
      lesson_version: lesson.version_number,
      status: 'not_started',
      links_opened: [],
      content_reviewed_at: null,
      driver_confirmed_access_at: null,
      quiz_attempts_used: 0,
      quiz_passed_at: null,
      vendor_evidence_confirmed_at: null,
      practical_verified_by: null,
      practical_verified_at: null,
      practical_notes: null,
      completed_at: null,
      due_at: null,
      expires_at: null,
      reset_reason: null,
    }
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [policyAckChecked, setPolicyAckChecked] = useState(
    Boolean(detail.progress?.driver_confirmed_access_at)
  );
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizFeedback, setQuizFeedback] = useState<{
    score: number;
    passed: boolean;
    passingScore: number;
    attemptNumber: number;
  } | null>(null);

  const safeIosUrl =
    system.owner_approved && system.ios_url && isSafeExternalUrl(system.ios_url)
      ? system.ios_url
      : null;
  const safeAndroidUrl =
    system.owner_approved && system.android_url && isSafeExternalUrl(system.android_url)
      ? system.android_url
      : null;
  const safeWebUrl =
    system.owner_approved && system.web_url && isSafeExternalUrl(system.web_url)
      ? system.web_url
      : null;
  const hasOfficialButtons = Boolean(safeIosUrl || safeAndroidUrl || safeWebUrl);

  const safeWalkthroughUrl =
    lesson.visual_walkthrough_url && isSafeExternalUrl(lesson.visual_walkthrough_url)
      ? lesson.visual_walkthrough_url
      : null;
  const safeSourceUrl =
    lesson.source_url && isSafeExternalUrl(lesson.source_url) ? lesson.source_url : null;

  const hasQuiz = Boolean(quiz && quiz.questions.length > 0);
  const showQuizSection = lessonRequiresQuiz(lesson.completion_evidence) || hasQuiz;
  const quizUnlock = isQuizUnlocked(lesson, progress);
  const attemptsUsed = progress.quiz_attempts_used;
  const maxAttempts = lesson.max_attempts || 5;

  const requirementSummary = getCompletionRequirementSummary(lesson, progress, hasQuiz);

  async function postLessonEvent(
    event: 'opened' | 'content_reviewed' | 'driver_confirmed_access',
    extra: { linkSlug?: string; acknowledged?: boolean } = {},
    silent = false
  ) {
    if (isStaffPreview) return;
    if (!silent) setBusyAction(event);
    try {
      const res = await fetch(
        `/api/portal/systems/${encodeURIComponent(system.slug)}/lesson/event`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event, ...extra }),
          keepalive: event === 'opened',
        }
      );
      const json = await res.json();
      if (!res.ok) {
        if (!silent) throw new Error(json.error || 'Unable to save progress.');
        return;
      }
      if (json.progress) {
        setProgress(json.progress as SystemLessonProgressRecord);
      }
      if (!silent) {
        toast.success(
          event === 'content_reviewed'
            ? 'Lesson review recorded.'
            : 'System access confirmation saved.'
        );
        router.refresh();
      }
    } catch (err) {
      if (!silent) {
        toast.error(err instanceof Error ? err.message : 'Unable to save progress.');
      }
    } finally {
      if (!silent) setBusyAction(null);
    }
  }

  async function handleQuizSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!quiz || isStaffPreview) return;
    setBusyAction('quiz');
    try {
      const res = await fetch(
        `/api/portal/systems/${encodeURIComponent(system.slug)}/lesson/quiz`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Unable to grade Knowledge Check.');
      }
      if (json.progress) {
        setProgress(json.progress as SystemLessonProgressRecord);
      }
      setQuizFeedback({
        score: json.score,
        passed: json.passed,
        passingScore: json.passingScore,
        attemptNumber: json.attemptNumber,
      });
      if (json.passed) {
        toast.success(`Passed with ${json.score}%.`);
      } else {
        toast.error(`Scored ${json.score}%. ${json.passingScore}% is required to pass.`);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Quiz submission failed.');
    } finally {
      setBusyAction(null);
    }
  }

  const isRestricted = Boolean(lesson.is_restricted || system.is_restricted);

  return (
    <ProtectedContent enabled={isRestricted} className="space-y-6">
      {isRestricted && (
        <div
          role="note"
          className="flex items-start gap-2.5 border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-3 text-xs text-[#0E0B1F]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
          <p className="font-medium leading-relaxed">
            Access is logged and watermarked. Copying and printing are limited; this does not stop screenshots.
          </p>
        </div>
      )}

      {isStaffPreview && (
        <div className="border border-[#B45309]/40 bg-[#FFFBEB] p-4 text-sm text-[#0E0B1F]">
          <p className="font-bold">
            Staff Preview Mode ({lesson.approval_state.toUpperCase()} · v{lesson.version_number})
          </p>
          <p className="mt-1 text-xs text-[#5C586E]">
            Administrators and Content Managers can preview any lesson regardless of approval state or terminal assignment. Driver progress cannot be modified in preview mode.
          </p>
        </div>
      )}

      {/* 1. Header with estimated_minutes and status badge */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <div className="flex flex-col gap-3 border-b border-[#DDD9CF] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-xs uppercase text-[#5C586E]">
              Version {lesson.version_number}
              {lesson.is_restricted ? ' · Restricted Operational Procedure' : ''}
              {' · '}
              {COMPLETION_EVIDENCE_LABELS[lesson.completion_evidence]}
            </p>
            <h2 className="mt-1 text-xl font-bold text-[#0E0B1F]">{system.name}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {lesson.estimated_minutes !== null && (
              <span className="inline-flex items-center gap-1.5 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1 font-mono text-xs text-[#0E0B1F]">
                <Clock className="h-3.5 w-3.5 text-[#200C78]" aria-hidden="true" />
                <span>{lesson.estimated_minutes} min</span>
              </span>
            )}
            <span
              className={`border px-3 py-1 font-mono text-xs font-bold uppercase ${statusToneClasses(
                progress.status
              )}`}
            >
              {SYSTEM_LESSON_STATUS_LABELS[progress.status]}
            </span>
          </div>
        </div>

        {(progress.due_at || progress.expires_at || progress.reset_reason) && (
          <div className="mt-4 flex flex-wrap gap-4 text-xs text-[#5C586E]">
            {progress.due_at && (
              <p>
                <span className="font-semibold text-[#0E0B1F]">Due date:</span>{' '}
                {new Date(progress.due_at).toLocaleDateString()}
              </p>
            )}
            {progress.expires_at && (
              <p>
                <span className="font-semibold text-[#0E0B1F]">Renewal due:</span>{' '}
                {new Date(progress.expires_at).toLocaleDateString()}
              </p>
            )}
            {progress.reset_reason && (
              <p className="text-[#B91C1C]">
                <span className="font-semibold">Reset notice:</span> {progress.reset_reason}
              </p>
            )}
          </div>
        )}
      </section>

      {/* 2. Before you download or access */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-3 text-base font-bold text-[#200C78]">
          Before You Download or Access
        </h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-mono text-[11px] uppercase text-[#5C586E]">Audience</dt>
            <dd className="mt-1 text-[#0E0B1F]">{lesson.audience || 'Assigned company drivers'}</dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase text-[#5C586E]">
              Device Requirements
            </dt>
            <dd className="mt-1 text-[#0E0B1F]">
              {lesson.device_requirements || 'Check dispatch for supported mobile or web access'}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase text-[#5C586E]">Account Creator</dt>
            <dd className="mt-1 text-[#0E0B1F]">
              {system.account_creator || '52 Logistics management / terminal dispatch'}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase text-[#5C586E]">Prerequisites</dt>
            <dd className="mt-1 text-[#0E0B1F]">{lesson.prerequisites || 'None listed'}</dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase text-[#5C586E]">Privacy Notice</dt>
            <dd className="mt-1 text-[#0E0B1F]">
              {lesson.privacy_notice || system.privacy_warning || 'Use official channels only.'}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase text-[#5C586E]">Where to Get Help</dt>
            <dd className="mt-1 flex items-start gap-1.5 text-[#0E0B1F]">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
              <span>{lesson.help_contact || system.support_contact || 'Contact terminal dispatch'}</span>
            </dd>
          </div>
        </dl>
      </section>

      {/* 3. Device-specific official buttons (ONLY if present and owner-approved), with parked_use_warning */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-3 text-base font-bold text-[#200C78]">
          Official Access Channels
        </h2>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            {hasOfficialButtons ? (
              <div className="flex flex-wrap gap-2.5">
                {safeIosUrl && (
                  <a
                    href={safeIosUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => postLessonEvent('opened', { linkSlug: 'ios' }, true)}
                    className="inline-flex min-h-[42px] items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-4 py-2 text-xs font-bold uppercase text-[#0E0B1F] hover:border-[#200C78]"
                  >
                    <span>Official Apple App Store</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                {safeAndroidUrl && (
                  <a
                    href={safeAndroidUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => postLessonEvent('opened', { linkSlug: 'android' }, true)}
                    className="inline-flex min-h-[42px] items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-4 py-2 text-xs font-bold uppercase text-[#0E0B1F] hover:border-[#200C78]"
                  >
                    <span>Official Google Play Store</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                {safeWebUrl && (
                  <a
                    href={safeWebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => postLessonEvent('opened', { linkSlug: 'web' }, true)}
                    className="inline-flex min-h-[42px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
                  >
                    <span>Official Web Portal</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            ) : system.phone_number ? (
              <a
                href={`tel:${system.phone_number.replace(/[^0-9+]/g, '')}`}
                onClick={() => postLessonEvent('opened', { linkSlug: 'phone' }, true)}
                className="inline-flex min-h-[42px] items-center gap-2 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase text-[#0E0B1F] hover:bg-[#FF7824]"
              >
                <PhoneCall className="h-4 w-4" aria-hidden="true" />
                <span>Call {system.phone_number}</span>
              </a>
            ) : (
              <p className="inline-flex items-center gap-2 text-xs font-semibold text-[#B45309]">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {system.owner_approved
                    ? 'No external app or web buttons configured for this tool.'
                    : 'Official download links pending owner approval.'}
                </span>
              </p>
            )}
            <p className="text-xs text-[#5C586E]">
              Opening an official link records access only and never marks this lesson complete.
            </p>
          </div>

          {lesson.parked_use_warning && (
            <div className="flex items-start gap-2.5 border border-[#B45309]/40 bg-[#FFFBEB] p-4 text-xs text-[#0E0B1F]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
              <div>
                <p className="font-bold uppercase tracking-wide text-[#92400E]">
                  Parked-Use Safety Warning
                </p>
                <p className="mt-1 leading-relaxed">{lesson.parked_use_warning}</p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Written steps */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-3 text-base font-bold text-[#200C78]">
          Written Step-by-Step Instructions
        </h2>
        <div className="mt-4">
          {lesson.written_steps_markdown.trim() ? (
            <SafeProse markdown={lesson.written_steps_markdown} />
          ) : (
            <p className="text-sm text-[#5C586E]">
              Written instructions have not been populated for this lesson yet.
            </p>
          )}
        </div>
      </section>

      {/* 5. Visual walkthrough (video link + transcript; written steps always remain visible above) */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-3 text-base font-bold text-[#200C78]">
          Visual Walkthrough &amp; Transcript
        </h2>
        <div className="mt-4 space-y-4">
          {safeWalkthroughUrl ? (
            <a
              href={safeWalkthroughUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => postLessonEvent('opened', { linkSlug: 'walkthrough' }, true)}
              className="inline-flex min-h-[40px] items-center gap-2 border border-[#200C78] bg-[#F7F6F2] px-4 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#EEF2FF]"
            >
              <Video className="h-4 w-4" aria-hidden="true" />
              <span>Open Visual Walkthrough</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : (
            <p className="text-xs text-[#5C586E]">
              No video walkthrough link configured. Follow the written steps above.
            </p>
          )}

          {lesson.visual_transcript_markdown.trim() && (
            <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4">
              <p className="mb-2 font-mono text-[11px] uppercase text-[#5C586E]">
                Walkthrough Transcript
              </p>
              <SafeProse markdown={lesson.visual_transcript_markdown} />
            </div>
          )}
        </div>
      </section>

      {/* 6. Troubleshooting */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-3 text-base font-bold text-[#200C78]">
          Troubleshooting &amp; Escalation
        </h2>
        <div className="mt-4">
          {lesson.troubleshooting_markdown.trim() ? (
            <SafeProse markdown={lesson.troubleshooting_markdown} />
          ) : (
            <p className="text-sm text-[#5C586E]">
              If login or setup fails, contact {lesson.help_contact || system.support_contact || 'terminal management'} before dispatching.
            </p>
          )}
        </div>
      </section>

      {/* 7. Before you operate */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-3 text-base font-bold text-[#200C78]">
          Before You Operate
        </h2>
        <div className="mt-4 space-y-4">
          {lesson.before_operate_markdown.trim() ? (
            <SafeProse markdown={lesson.before_operate_markdown} />
          ) : (
            <p className="text-sm text-[#5C586E]">
              Verify pre-trip readiness and device compliance while safely parked before departing.
            </p>
          )}

          {lesson.company_policy_overlay.trim() && (
            <div className="border-l-4 border-[#F4640C] bg-[#F7F6F2] p-4">
              <p className="mb-1.5 font-mono text-[11px] font-bold uppercase text-[#0E0B1F]">
                52 Logistics Policy Overlay
              </p>
              <SafeProse markdown={lesson.company_policy_overlay} />
            </div>
          )}
        </div>
      </section>

      {/* 8. Source box */}
      <section className="border border-[#DDD9CF] bg-[#F7F6F2] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-3">
          <span className="border border-[#200C78]/30 bg-[#FFFFFF] px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase text-[#200C78]">
            {formatSourceLabel(lesson.source_label)}
          </span>
          <span className="font-mono text-xs text-[#5C586E]">
            Version {lesson.version_number}
            {lesson.effective_date ? ` · Effective ${lesson.effective_date}` : ''}
          </span>
        </div>

        <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
          <div>
            <dt className="font-mono uppercase text-[#5C586E]">Source Title</dt>
            <dd className="mt-0.5 font-semibold text-[#0E0B1F]">
              {safeSourceUrl ? (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#200C78] underline"
                >
                  <span>{lesson.source_title || safeSourceUrl}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                lesson.source_title || system.name
              )}
            </dd>
          </div>
          <div>
            <dt className="font-mono uppercase text-[#5C586E]">Publisher</dt>
            <dd className="mt-0.5 text-[#0E0B1F]">
              {lesson.source_publisher || '52 Logistics, Inc.'}
            </dd>
          </div>
          <div>
            <dt className="font-mono uppercase text-[#5C586E]">Date Checked</dt>
            <dd className="mt-0.5 font-mono text-[#0E0B1F]">
              {lesson.source_checked_at || 'Not recorded'}
            </dd>
          </div>
        </dl>
        {lesson.change_summary && (
          <p className="mt-3 border-t border-[#DDD9CF] pt-2 text-xs text-[#5C586E]">
            <span className="font-semibold text-[#0E0B1F]">Change summary:</span>{' '}
            {lesson.change_summary}
          </p>
        )}
      </section>

      {/* 9. Completion card */}
      <section className="border border-[#200C78] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-4">
          <h2 className="text-base font-bold text-[#200C78]">
            Lesson Completion &amp; Verification
          </h2>
          <span
            className={`border px-2.5 py-0.5 font-mono text-xs font-bold uppercase ${statusToneClasses(
              progress.status
            )}`}
          >
            {SYSTEM_LESSON_STATUS_LABELS[progress.status]}
          </span>
        </div>

        <div className="mt-4 border border-[#DDD9CF] bg-[#F7F6F2] p-4 text-sm text-[#0E0B1F]">
          <p className="font-semibold">{requirementSummary}</p>
          {progress.practical_notes && (
            <p className="mt-1.5 text-xs text-[#5C586E]">
              <span className="font-semibold text-[#0E0B1F]">Management note:</span>{' '}
              {progress.practical_notes}
            </p>
          )}
        </div>

        {!isStaffPreview && progress.status !== 'complete' && progress.status !== 'expired' && (
          <div className="mt-5 space-y-5">
            {/* Step 1: Review written steps */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
              <div>
                <p className="text-sm font-bold text-[#0E0B1F]">
                  1. Confirm Lesson Steps Reviewed
                </p>
                <p className="text-xs text-[#5C586E]">
                  Required before Knowledge Check or practical verification.
                </p>
              </div>
              {progress.content_reviewed_at ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Reviewed</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => postLessonEvent('content_reviewed')}
                  className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-50"
                >
                  {busyAction === 'content_reviewed'
                    ? 'Saving...'
                    : 'Confirm I Reviewed These Steps'}
                </button>
              )}
            </div>

            {/* Step 2: Confirm device/system access (+ acknowledgement if acknowledgement_and_practical) */}
            <div className="space-y-3 border-b border-[#DDD9CF] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-[#0E0B1F]">
                    2. Confirm System Access
                    {lesson.completion_evidence === 'acknowledgement_and_practical'
                      ? ' & Policy Acknowledgement'
                      : ''}
                  </p>
                  <p className="text-xs text-[#5C586E]">
                    Confirm you have accessed or verified readiness for this system on your device.
                  </p>
                </div>
                {progress.driver_confirmed_access_at ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Access Confirmed</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={
                      busyAction !== null ||
                      (lesson.completion_evidence === 'acknowledgement_and_practical' &&
                        !policyAckChecked)
                    }
                    onClick={() =>
                      postLessonEvent('driver_confirmed_access', {
                        acknowledged:
                          lesson.completion_evidence === 'acknowledgement_and_practical'
                            ? policyAckChecked
                            : true,
                      })
                    }
                    className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyAction === 'driver_confirmed_access'
                      ? 'Saving...'
                      : 'Confirm I Have Access'}
                  </button>
                )}
              </div>

              {lesson.completion_evidence === 'acknowledgement_and_practical' &&
                !progress.driver_confirmed_access_at && (
                  <label className="flex items-start gap-2.5 border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs text-[#0E0B1F]">
                    <input
                      type="checkbox"
                      checked={policyAckChecked}
                      onChange={(e) => setPolicyAckChecked(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#200C78]"
                    />
                    <span>
                      I acknowledge the 52 Logistics policy and before-you-operate requirements for{' '}
                      {system.name}.
                    </span>
                  </label>
                )}
            </div>

            {/* Step 3: Knowledge Check Quiz (if applicable) */}
            {showQuizSection && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#0E0B1F]">
                      3. {quiz?.title || 'Knowledge Check Quiz'}
                    </p>
                    <p className="font-mono text-xs text-[#5C586E] tabular-nums">
                      Passing score: {quiz?.passingScore ?? lesson.passing_score}% · Attempts:{' '}
                      {attemptsUsed} / {maxAttempts}
                    </p>
                  </div>
                  {progress.quiz_passed_at && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#15803D]">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Passed</span>
                    </span>
                  )}
                </div>

                {!quizUnlock.unlocked && !progress.quiz_passed_at ? (
                  <div className="flex items-start gap-2 border border-[#B45309]/30 bg-[#FFFBEB] p-3 text-xs text-[#0E0B1F]">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]"
                      aria-hidden="true"
                    />
                    <span>{quizUnlock.reason}</span>
                  </div>
                ) : quiz && quiz.questions.length > 0 && !progress.quiz_passed_at ? (
                  <form onSubmit={handleQuizSubmit} className="space-y-4">
                    {quiz.questions.map((q, idx) => (
                      <fieldset key={q.id} className="space-y-2">
                        <legend className="text-sm font-semibold text-[#0E0B1F]">
                          {idx + 1}. {q.prompt}
                        </legend>
                        <div className="space-y-1.5">
                          {q.options.map((opt, optIdx) => {
                            const inputId = `sys_quiz_${q.id}_${optIdx}`;
                            return (
                              <label
                                key={inputId}
                                htmlFor={inputId}
                                className="flex min-h-[40px] cursor-pointer items-center gap-3 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F] hover:border-[#200C78]"
                              >
                                <input
                                  id={inputId}
                                  type="radio"
                                  name={q.id}
                                  checked={answers[q.id] === optIdx}
                                  onChange={() =>
                                    setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                                  }
                                  disabled={busyAction === 'quiz'}
                                  className="h-4 w-4 accent-[#200C78]"
                                />
                                <span>{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    ))}

                    {quizFeedback && (
                      <div
                        role="status"
                        className={`border px-4 py-3 text-sm ${
                          quizFeedback.passed
                            ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                            : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
                        }`}
                      >
                        Attempt {quizFeedback.attemptNumber}: Score {quizFeedback.score}% (
                        {quizFeedback.passed
                          ? `Passed (${quizFeedback.passingScore}% required)`
                          : `Not passed — ${quizFeedback.passingScore}% required`}
                        ).
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={
                        busyAction === 'quiz' ||
                        attemptsUsed >= maxAttempts ||
                        Object.keys(answers).length < quiz.questions.length
                      }
                      className="inline-flex min-h-[42px] items-center bg-[#200C78] px-5 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busyAction === 'quiz' ? 'Grading...' : 'Submit Knowledge Check'}
                    </button>
                  </form>
                ) : !progress.quiz_passed_at ? (
                  <p className="text-xs text-[#5C586E]">
                    Knowledge Check quiz questions are not configured yet.
                  </p>
                ) : null}
              </div>
            )}
          </div>
        )}
      </section>
    </ProtectedContent>
  );
}
