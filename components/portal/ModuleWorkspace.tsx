'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Lock,
  PhoneCall,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { SafeProse } from '@/components/portal/SafeProse';
import {
  SignaturePadField,
  type ElectronicSignaturePayload,
} from '@/components/portal/SignaturePadField';
import {
  MODULE_STATUS_LABELS,
  type ModuleProgressStatus,
  type QuizQuestionDriver,
} from '@/lib/portal/academy';
import { SYSTEM_LESSON_STATUS_LABELS } from '@/lib/domain/system-lessons';
import type { PortalModuleOverview, PortalSystemResource } from '@/lib/portal/data';

interface ModuleWorkspaceProps {
  module: PortalModuleOverview;
  quiz: {
    id: string;
    title: string;
    passingScore: number;
    questions: QuizQuestionDriver[];
    attemptsUsed: number;
    maxAttempts: number;
    bestScore: number | null;
    lastAttemptPassed: boolean;
  } | null;
  systems: PortalSystemResource[];
  defaultSignerName: string;
  isVerifier: boolean;
  verificationQueue: Array<{
    driverId: string;
    driverName: string;
    driverEmail: string;
    terminal: string;
    moduleStatus: ModuleProgressStatus;
    certifiedAt: string | null;
    verifiedAt: string | null;
    completedCount: number;
  }>;
}

export function ModuleWorkspace({
  module,
  quiz,
  systems,
  defaultSignerName,
  isVerifier,
  verificationQueue,
}: ModuleWorkspaceProps) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizFeedback, setQuizFeedback] = useState<{
    score: number;
    passed: boolean;
    passingScore: number;
    attemptNumber: number;
  } | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  // Management verification & reset states
  const [offlineNote, setOfflineNote] = useState('');
  const [resetReasonByDriver, setResetReasonByDriver] = useState<Record<string, string>>({});

  const version = module.currentVersion;
  const progress = module.progress;
  const status: ModuleProgressStatus = progress?.status ?? 'not_started';
  const hasQuiz = Boolean(quiz && quiz.questions.length > 0);
  const quizPassed = Boolean(progress?.quiz_passed_at || quiz?.lastAttemptPassed || quizFeedback?.passed);
  const contentReviewed = Boolean(progress?.content_reviewed_at);
  const driverCertified = Boolean(
    progress?.driver_certified_at && (status === 'completed' || status === 'verified')
  );

  const isModule3 = module.module_number === 3;
  const module3Eval = module.module3Evaluation ?? null;
  const module3Done = Boolean(module3Eval?.allComplete && !module3Eval?.hasExpired);
  const effectiveModuleStatusLabel = isModule3 && module3Eval
    ? module3Eval.hasExpired
      ? 'Renewal needed'
      : module3Done
        ? 'Complete'
        : module3Eval.statusLabel
    : MODULE_STATUS_LABELS[status];

  async function runModuleAction(payload: Record<string, unknown>, successMsg?: string) {
    const res = await fetch(`/api/portal/academy/${encodeURIComponent(module.slug)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Action could not be completed.');
    }
    if (successMsg) toast.success(successMsg);
    router.refresh();
    return json;
  }

  async function handleConfirmReviewed() {
    setBusyAction('review');
    try {
      await runModuleAction({ action: 'mark_reviewed' }, 'Content review recorded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record review.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleExternalSystemOpen(slug: string) {
    if (!module.eligibility.completable) return;
    fetch(`/api/portal/academy/${encodeURIComponent(module.slug)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'record_link_open', slug }),
      keepalive: true,
    }).catch(() => {});
  }

  async function handleQuizSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!quiz) return;
    setBusyAction('quiz');
    try {
      const res = await fetch(`/api/portal/academy/${encodeURIComponent(module.slug)}/quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Quiz submission failed.');
      }
      setQuizFeedback({
        score: json.score,
        passed: json.passed,
        passingScore: json.passingScore,
        attemptNumber: json.attemptNumber,
      });
      if (json.passed) {
        toast.success(`Quiz passed with ${json.score}%.`);
      } else {
        toast.error(`Scored ${json.score}%. ${json.passingScore}% is required to pass.`);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to grade quiz.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCertify(sig: ElectronicSignaturePayload) {
    await runModuleAction(
      {
        action: 'certify',
        signatureName: sig.signatureName,
        confirmedStatement: sig.confirmedStatement,
        signatureData: sig.signatureData,
      },
      'Module completion and electronic signature recorded.'
    );
  }

  async function handleManagementVerify(driverId: string) {
    setBusyAction(`verify:${driverId}`);
    try {
      await runModuleAction(
        {
          action: 'verify',
          driverId,
          offlineStepsNote: offlineNote,
        },
        'Driver Academy completion verified.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to verify driver.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleManagementReset(driverId: string) {
    const reason = (resetReasonByDriver[driverId] || '').trim();
    if (reason.length < 5) {
      toast.error('Enter an audit reason (at least 5 characters) before resetting.');
      return;
    }
    setBusyAction(`reset:${driverId}`);
    try {
      await runModuleAction(
        {
          action: 'reset',
          driverId,
          reason,
        },
        'Driver module progress reset.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to reset progress.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Status & Eligibility Banner */}
      {!module.eligibility.completable && (
        <div className="border border-[#B45309]/40 bg-[#FFFBEB] p-5 text-[#0E0B1F]">
          <div className="flex items-start gap-3">
            {module.eligibility.lockReason === 'pending_owner_approval' ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
            ) : (
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
            )}
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#0E0B1F]">
                {module.eligibility.lockReason === 'pending_owner_approval'
                  ? 'Pending Owner Approval — Completion Locked'
                  : module.eligibility.lockReason === 'prerequisite_incomplete'
                    ? 'Prerequisite Module Required'
                    : 'Staff Preview Mode'}
              </p>
              <p className="text-sm leading-relaxed text-[#5C586E]">
                {module.eligibility.lockMessage}
              </p>
            </div>
          </div>
        </div>
      )}

      {status === 'reset' && progress?.reset_reason && (
        <div className="border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 text-sm text-[#0E0B1F]">
          <p className="font-semibold text-[#B91C1C]">Retake Requested by Administration</p>
          <p className="mt-1 text-[#5C586E]">Reason: {progress.reset_reason}</p>
        </div>
      )}

      {/* Module Summary & Server-Verified Completion Checklist */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#DDD9CF] pb-4">
          <div>
            <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
              Module 0{module.module_number} · {module.approval_state === 'approved' ? 'Approved' : 'Pending Approval'}
              {version ? ` · Version ${version.version_number}` : ''}
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#0E0B1F]">{module.title}</h2>
          </div>
          <span
            className={`font-mono text-xs font-semibold uppercase ${
              module3Done
                ? 'text-[#15803D]'
                : module3Eval?.hasExpired
                  ? 'text-[#B91C1C]'
                  : 'text-[#200C78]'
            }`}
          >
            {effectiveModuleStatusLabel}
          </span>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-[#5C586E]">{module.objective}</p>

        {/* Requirements Tracker */}
        {isModule3 ? (
          <div className="mt-5 grid gap-3 border-t border-[#DDD9CF] pt-5 sm:grid-cols-3">
            <div className="text-sm">
              <p className="font-mono text-xs uppercase text-[#5C586E]">Assigned Systems</p>
              <p className="mt-0.5 font-semibold text-[#0E0B1F]">
                {module3Eval?.totalAssigned ?? 0} Orientation Lessons
              </p>
            </div>
            <div className="text-sm">
              <p className="font-mono text-xs uppercase text-[#5C586E]">Completion Progress</p>
              <p className="mt-0.5 font-semibold text-[#0E0B1F]">
                {module3Eval?.completedCount ?? 0} of {module3Eval?.totalAssigned ?? 0} Complete
                {module3Eval?.hasExpired ? ` (${module3Eval.expiredCount} Expired)` : ''}
              </p>
            </div>
            <div className="text-sm">
              <p className="font-mono text-xs uppercase text-[#5C586E]">Module Status</p>
              <p
                className={`mt-0.5 font-semibold ${
                  module3Done
                    ? 'text-[#15803D]'
                    : module3Eval?.hasExpired
                      ? 'text-[#B91C1C]'
                      : 'text-[#200C78]'
                }`}
              >
                {effectiveModuleStatusLabel}
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid gap-3 border-t border-[#DDD9CF] pt-5 sm:grid-cols-3">
            <div className="text-sm">
              <p className="font-mono text-xs uppercase text-[#5C586E]">Step 1</p>
              <p className="mt-0.5 font-semibold text-[#0E0B1F]">
                {contentReviewed ? 'Materials Reviewed' : 'Review Materials'}
              </p>
            </div>
            <div className="text-sm">
              <p className="font-mono text-xs uppercase text-[#5C586E]">Step 2</p>
              <p className="mt-0.5 font-semibold text-[#0E0B1F]">
                {hasQuiz
                  ? quizPassed
                    ? 'Knowledge Check Passed'
                    : `Knowledge Check (${quiz?.passingScore ?? 80}% required)`
                  : 'No Quiz Required'}
              </p>
            </div>
            <div className="text-sm">
              <p className="font-mono text-xs uppercase text-[#5C586E]">Step 3</p>
              <p className="mt-0.5 font-semibold text-[#0E0B1F]">
                {driverCertified
                  ? status === 'verified'
                    ? 'Verified by Management'
                    : 'Driver Certified'
                  : 'Electronic Certification'}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Module Training Content, Media & Transcript */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-bold text-[#0E0B1F]">Training Material</h2>

        {version && version.content_markdown.trim() ? (
          <div className="mt-4">
            <SafeProse markdown={version.content_markdown} />
          </div>
        ) : (
          <p className="mt-3 text-sm text-[#5C586E]">
            Authoritative written training materials for this module are awaiting owner upload and approval.
          </p>
        )}

        {version?.media_url && (
          <div className="mt-5 border-t border-[#DDD9CF] pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
              Module Media Resource
            </p>
            <video
              controls
              preload="metadata"
              className="mt-2 max-h-[360px] w-full bg-[#0E0B1F]"
              src={version.media_url}
            >
              Your browser does not support embedded video playback.
            </video>
          </div>
        )}

        {version?.transcript_markdown && (
          <div className="mt-4 border-t border-[#DDD9CF] pt-4">
            <button
              type="button"
              onClick={() => setShowTranscript((prev) => !prev)}
              className="inline-flex min-h-[40px] items-center border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
            >
              {showTranscript ? 'Hide Accessible Transcript' : 'Show Accessible Transcript'}
            </button>
            {showTranscript && (
              <div className="mt-3 bg-[#F7F6F2] p-4">
                <SafeProse markdown={version.transcript_markdown} />
              </div>
            )}
          </div>
        )}

        {isModule3 ? (
          <div className="mt-5 border-t border-[#DDD9CF] pt-4 text-xs text-[#5C586E]">
            Module 3 completion is derived automatically once all assigned approved system orientation lessons are Complete. It has no manual click-to-complete button.
          </div>
        ) : module.eligibility.completable && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#DDD9CF] pt-5">
            {contentReviewed ? (
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-[#15803D]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Training materials confirmed reviewed</span>
              </p>
            ) : (
              <button
                type="button"
                onClick={handleConfirmReviewed}
                disabled={busyAction === 'review'}
                className="inline-flex min-h-[44px] items-center justify-center bg-[#200C78] px-5 py-2.5 text-sm font-semibold text-[#F7F6F2] transition-colors hover:bg-[#2C1299] disabled:opacity-50"
              >
                {busyAction === 'review' ? 'Recording Review...' : 'Confirm I Reviewed These Materials'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Module 3: Required Apps & Systems Orientation Lessons & Links */}
      {isModule3 && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#DDD9CF] pb-4">
            <div>
              <h2 className="text-base font-bold text-[#0E0B1F]">
                Assigned System Orientation Lessons
              </h2>
              <p className="mt-1 text-xs text-[#5C586E]">
                Module 3 requires completing each assigned system orientation lesson below. If any lesson expires, Module 3 shows &quot;Renewal needed&quot; and is no longer complete.
              </p>
            </div>
            <Link
              href="/portal/systems"
              className="text-xs font-semibold text-[#200C78] underline hover:text-[#F4640C]"
            >
              Open Full Systems Directory
            </Link>
          </div>

          {module.module3Checklist && module.module3Checklist.length > 0 ? (
            <div className="mt-4 divide-y divide-[#DDD9CF]">
              {module.module3Checklist.map((item) => {
                const isItemComplete = item.status === 'complete';
                const isItemExpired = item.status === 'expired';
                const buttonLabel = isItemComplete
                  ? 'Review Lesson'
                  : item.status === 'not_started'
                    ? 'Start lesson'
                    : 'Continue';
                return (
                  <div
                    key={item.lessonId}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#0E0B1F]">{item.name}</p>
                        <span className="font-mono text-xs text-[#5C586E]">v{item.versionNumber}</span>
                        <span
                          className={`border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            isItemComplete
                              ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                              : isItemExpired
                                ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
                                : item.status === 'in_progress'
                                  ? 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]'
                                  : 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]'
                          }`}
                        >
                          {isItemExpired ? 'Renewal needed' : SYSTEM_LESSON_STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#5C586E]">
                        {item.dueAt && !isItemComplete
                          ? `Due ${new Date(item.dueAt).toLocaleDateString()}`
                          : item.expiresAt && isItemComplete
                            ? `Renewal due ${new Date(item.expiresAt).toLocaleDateString()}`
                            : 'Required operational orientation'}
                      </p>
                    </div>

                    <Link
                      href={`/portal/systems/${encodeURIComponent(item.slug)}/lesson`}
                      className="inline-flex min-h-[38px] items-center gap-2 self-start border border-[#DDD9CF] bg-[#F7F6F2] px-3.5 py-1.5 text-xs font-semibold text-[#0E0B1F] transition-colors hover:border-[#200C78] sm:self-center"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{buttonLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-4 text-sm text-[#5C586E]">
              No system orientation lessons are currently assigned to your driver profile.
            </p>
          )}

          {systems.length > 0 && (
            <div className="mt-6 border-t border-[#DDD9CF] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
                Official App Access Channels
              </p>
              <div className="mt-3 divide-y divide-[#DDD9CF]">
                {systems.map((sys) => {
                  const opened = progress?.links_opened.includes(sys.slug);
                  return (
                    <div
                      key={sys.id}
                      className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#0E0B1F]">
                          {sys.name}
                          {opened ? (
                            <span className="ml-2 font-mono text-[10px] text-[#15803D]">Opened</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-[#5C586E]">
                          {sys.owner_approved
                            ? 'Approved operational link'
                            : 'Pending owner/FedEx confirmation — restricted'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {sys.owner_approved && sys.ios_url && (
                          <a
                            href={sys.ios_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleExternalSystemOpen(sys.slug)}
                            className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                          >
                            <span>iOS</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        {sys.owner_approved && sys.android_url && (
                          <a
                            href={sys.android_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleExternalSystemOpen(sys.slug)}
                            className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                          >
                            <span>Android</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        {sys.owner_approved && sys.web_url && (
                          <a
                            href={sys.web_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleExternalSystemOpen(sys.slug)}
                            className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                          >
                            <span>Web</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        {sys.phone_number && (
                          <a
                            href={`tel:${sys.phone_number.replace(/[^0-9+]/g, '')}`}
                            onClick={() => handleExternalSystemOpen(sys.slug)}
                            className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                          >
                            <PhoneCall className="h-3 w-3" aria-hidden="true" />
                            <span>{sys.phone_number}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Server-Graded Knowledge Check Quiz */}
      {quiz && quiz.questions.length > 0 && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#DDD9CF] pb-4">
            <div>
              <h2 className="text-base font-bold text-[#0E0B1F]">{quiz.title}</h2>
              <p className="mt-1 font-mono text-xs text-[#5C586E] tabular-nums">
                Passing score: {quiz.passingScore}% · Attempts used: {quiz.attemptsUsed} / {quiz.maxAttempts}
                {quiz.bestScore !== null ? ` · Best score: ${quiz.bestScore}%` : ''}
              </p>
            </div>
            {quizPassed && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#15803D]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Passed</span>
              </span>
            )}
          </div>

          <form onSubmit={handleQuizSubmit} className="mt-5 space-y-6">
            {quiz.questions.map((question, idx) => (
              <fieldset key={question.id} className="space-y-2.5">
                <legend className="text-sm font-semibold text-[#0E0B1F]">
                  {idx + 1}. {question.prompt}
                </legend>
                <div className="space-y-2">
                  {question.options.map((option, optIdx) => {
                    const inputId = `${question.id}_${optIdx}`;
                    return (
                      <label
                        key={inputId}
                        htmlFor={inputId}
                        className="flex min-h-[44px] cursor-pointer items-center gap-3 border border-[#DDD9CF] bg-[#F7F6F2] px-3.5 py-2 text-sm text-[#0E0B1F] hover:border-[#200C78]"
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name={question.id}
                          checked={answers[question.id] === optIdx}
                          onChange={() =>
                            setAnswers((prev) => ({ ...prev, [question.id]: optIdx }))
                          }
                          disabled={!module.eligibility.completable || busyAction === 'quiz'}
                          className="h-4 w-4 accent-[#200C78]"
                        />
                        <span>{option}</span>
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
                !module.eligibility.completable ||
                busyAction === 'quiz' ||
                quiz.attemptsUsed >= quiz.maxAttempts ||
                Object.keys(answers).length < quiz.questions.length
              }
              className="inline-flex min-h-[44px] items-center justify-center bg-[#200C78] px-5 py-2.5 text-sm font-semibold text-[#F7F6F2] transition-colors hover:bg-[#2C1299] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyAction === 'quiz' ? 'Grading Quiz...' : 'Submit Knowledge Check'}
            </button>
          </form>
        </section>
      )}

      {/* Driver Electronic Certification */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-bold text-[#0E0B1F]">
          Driver Certification &amp; Electronic Signature
        </h2>

        {isModule3 ? (
          <div className="mt-4">
            {module3Done ? (
              <div className="flex flex-wrap items-center justify-between gap-4 border border-[#15803D]/30 bg-[#F0FDF4] p-4">
                <div>
                  <p className="text-sm font-bold text-[#15803D]">
                    Module 3 Complete — All Assigned System Lessons Verified
                  </p>
                  <p className="mt-1 text-xs text-[#5C586E]">
                    All assigned approved system orientation lessons are complete and current. Module 3 completion is derived automatically; no manual signature is required.
                  </p>
                </div>
                <Link
                  href="/portal/systems"
                  className="inline-flex min-h-[40px] items-center border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                >
                  View Systems Directory
                </Link>
              </div>
            ) : module3Eval?.hasExpired ? (
              <div className="border border-[#B91C1C]/30 bg-[#FEF2F2] p-4">
                <p className="text-sm font-bold text-[#B91C1C]">
                  Renewal Needed — One or More System Lessons Expired
                </p>
                <p className="mt-1 text-xs text-[#5C586E]">
                  Module 3 is no longer complete because {module3Eval.expiredCount} assigned system lesson(s) have expired. Complete and renew each expired lesson above to restore Module 3 completion.
                </p>
              </div>
            ) : (
              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 text-sm text-[#0E0B1F]">
                <p className="font-semibold text-[#0E0B1F]">
                  Automatic Derived Completion
                </p>
                <p className="mt-1 text-xs text-[#5C586E]">
                  Module 3 does not use a signature pad. Complete each assigned system orientation lesson listed above ({module3Eval?.completedCount ?? 0} of {module3Eval?.totalAssigned ?? 0} completed).
                </p>
              </div>
            )}
          </div>
        ) : driverCertified ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border border-[#15803D]/30 bg-[#F0FDF4] p-4">
            <div>
              <p className="text-sm font-bold text-[#15803D]">
                Certified on {progress?.driver_certified_at ? new Date(progress.driver_certified_at).toLocaleString() : 'record'}
              </p>
              <p className="mt-1 text-xs text-[#5C586E]">
                {status === 'verified' && progress?.management_verified_at
                  ? `Verified by authorized management on ${new Date(progress.management_verified_at).toLocaleString()}.`
                  : 'Your electronic certification is saved in your Acknowledgements ledger.'}
              </p>
            </div>
            <Link
              href="/portal/acknowledgements"
              className="inline-flex min-h-[40px] items-center border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
            >
              View Signed Record
            </Link>
          </div>
        ) : (
          <div className="mt-4">
            <SignaturePadField
              statement={
                version?.acknowledgement_statement?.trim() ||
                `I certify that I have reviewed ${module.title} and completed all required exercises honestly.`
              }
              defaultName={defaultSignerName}
              submitLabel="Certify Module Completion"
              disabled={!module.eligibility.completable || !contentReviewed || (hasQuiz && !quizPassed)}
              onSubmit={handleCertify}
            />
          </div>
        )}
      </section>

      {/* Module 6: Authorized Management Verification & Reset Queue */}
      {module.module_number === 6 && isVerifier && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="border-b border-[#DDD9CF] pb-4">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0E0B1F]">
              <ShieldCheck className="h-5 w-5 text-[#200C78]" aria-hidden="true" />
              <span>Authorized Management Verification Queue</span>
            </h2>
            <p className="mt-1 text-sm text-[#5C586E]">
              Verify driver onboarding once all digital modules and required offline steps are confirmed, or reset a module with an audited reason.
            </p>
          </div>

          <div className="mt-4">
            <label htmlFor="offline-steps-note" className="block text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
              Optional Offline Steps Summary (Included in Onboarding Verification Record)
            </label>
            <input
              id="offline-steps-note"
              type="text"
              value={offlineNote}
              onChange={(e) => setOfflineNote(e.target.value)}
              placeholder="e.g., Gate badge issued; Motive ELD verified on tractor 529064"
              className="mt-1.5 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
            />
          </div>

          {verificationQueue.length === 0 ? (
            <p className="mt-4 text-sm text-[#5C586E]">No active drivers in roster yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-[#DDD9CF]">
              {verificationQueue.map((row) => (
                <div key={row.driverId} className="space-y-3 py-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-[#0E0B1F]">
                        {row.driverName}{' '}
                        <span className="font-mono text-xs font-normal text-[#5C586E]">
                          ({row.driverEmail})
                        </span>
                      </p>
                      <p className="font-mono text-xs text-[#5C586E] tabular-nums">
                        {row.terminal} · Completed Modules: {row.completedCount}/6 · Status: {MODULE_STATUS_LABELS[row.moduleStatus]}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        row.moduleStatus === 'verified' ||
                        !row.certifiedAt ||
                        busyAction === `verify:${row.driverId}`
                      }
                      onClick={() => handleManagementVerify(row.driverId)}
                      className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap bg-[#15803D] px-4 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {row.moduleStatus === 'verified'
                        ? 'Verified'
                        : busyAction === `verify:${row.driverId}`
                          ? 'Verifying...'
                          : 'Verify Onboarding'}
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={resetReasonByDriver[row.driverId] || ''}
                      onChange={(e) =>
                        setResetReasonByDriver((prev) => ({
                          ...prev,
                          [row.driverId]: e.target.value,
                        }))
                      }
                      placeholder="Audit reason to reset Module 6..."
                      aria-label={`Reset reason for ${row.driverName}`}
                      className="min-h-[38px] flex-1 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleManagementReset(row.driverId)}
                      disabled={busyAction === `reset:${row.driverId}`}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap border border-[#DDD9CF] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:border-[#B91C1C] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset Module</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
