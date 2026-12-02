import { terminalApplies } from '@/lib/domain/terminals';

export const SYSTEM_LESSON_STATUSES = [
  'not_started',
  'in_progress',
  'passed',
  'failed',
  'awaiting_practical',
  'complete',
  'expired',
] as const;

export type SystemLessonStatus = (typeof SYSTEM_LESSON_STATUSES)[number];

export const SYSTEM_LESSON_STATUS_LABELS: Record<SystemLessonStatus, string> = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  passed: 'Passed',
  failed: 'Failed',
  awaiting_practical: 'Awaiting Practical Verification',
  complete: 'Complete',
  expired: 'Expired',
};

export const COMPLETION_EVIDENCE_TYPES = [
  'quiz',
  'quiz_and_practical',
  'practical_only',
  'acknowledgement_and_practical',
  'vendor_evidence',
  'checklist_only',
] as const;

export type CompletionEvidenceType = (typeof COMPLETION_EVIDENCE_TYPES)[number];

export const COMPLETION_EVIDENCE_LABELS: Record<CompletionEvidenceType, string> = {
  quiz: 'Knowledge Check Quiz',
  quiz_and_practical: 'Knowledge Check Quiz + Practical Verification',
  practical_only: 'Practical Verification Only',
  acknowledgement_and_practical: 'Policy Acknowledgement + Practical Verification',
  vendor_evidence: 'Management-Confirmed Vendor Evidence',
  checklist_only: 'Review & Access Confirmation Checklist',
};

export const SOURCE_LABELS = [
  'Official provider instruction',
  '52 Logistics requirement',
  'FedEx/terminal-restricted instruction',
  'Troubleshooting and escalation',
] as const;

const SOURCE_LABEL_ALIASES: Record<string, (typeof SOURCE_LABELS)[number]> = {
  official_provider: 'Official provider instruction',
  official_provider_instruction: 'Official provider instruction',
  'official provider instruction': 'Official provider instruction',
  '52_logistics_requirement': '52 Logistics requirement',
  company_requirement: '52 Logistics requirement',
  company_policy: '52 Logistics requirement',
  '52 logistics requirement': '52 Logistics requirement',
  fedex_restricted: 'FedEx/terminal-restricted instruction',
  fedex_terminal_restricted: 'FedEx/terminal-restricted instruction',
  'fedex/terminal-restricted instruction': 'FedEx/terminal-restricted instruction',
  troubleshooting_escalation: 'Troubleshooting and escalation',
  troubleshooting_and_escalation: 'Troubleshooting and escalation',
  'troubleshooting and escalation': 'Troubleshooting and escalation',
};

export function formatSourceLabel(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Official provider instruction';
  const normalized = trimmed.toLowerCase();
  return SOURCE_LABEL_ALIASES[normalized] ?? trimmed;
}

export interface SystemLessonRecord {
  id: string;
  system_resource_id: string;
  audience: string;
  device_requirements: string;
  estimated_minutes: number | null;
  prerequisites: string;
  help_contact: string;
  privacy_notice: string;
  written_steps_markdown: string;
  visual_walkthrough_url: string | null;
  visual_transcript_markdown: string;
  troubleshooting_markdown: string;
  before_operate_markdown: string;
  parked_use_warning: string;
  source_label: string;
  source_title: string;
  source_url: string | null;
  source_publisher: string;
  source_checked_at: string | null;
  company_policy_overlay: string;
  owner_id: string | null;
  backup_owner_id: string | null;
  effective_date: string | null;
  change_summary: string;
  completion_evidence: CompletionEvidenceType;
  passing_score: number;
  max_attempts: number;
  due_days: number | null;
  renewal_days: number | null;
  is_restricted: boolean;
  terminal_ids: string[];
  approval_state: string;
  version_number: number;
}

export interface SystemLessonProgressRecord {
  id?: string;
  driver_id: string;
  system_lesson_id: string;
  lesson_version: number;
  status: SystemLessonStatus;
  links_opened: string[];
  content_reviewed_at: string | null;
  driver_confirmed_access_at: string | null;
  quiz_attempts_used: number;
  quiz_passed_at: string | null;
  vendor_evidence_confirmed_at: string | null;
  practical_verified_by: string | null;
  practical_verified_at: string | null;
  practical_notes: string | null;
  completed_at: string | null;
  due_at: string | null;
  expires_at: string | null;
  reset_reason: string | null;
}

export interface DriverVisibilityContext {
  id?: string;
  terminal_id: string | null | undefined;
  disabled_at?: string | null;
  account_status?: string | null;
}

export interface SystemResourceVisibilityContext {
  is_restricted?: boolean | null;
  owner_approved?: boolean | null;
  terminal_ids?: readonly string[] | null;
}

export type SystemLessonEventType =
  | 'opened'
  | 'content_reviewed'
  | 'driver_confirmed_access'
  | 'quiz_passed'
  | 'quiz_failed'
  | 'vendor_evidence_confirmed'
  | 'practical_verified'
  | 'practical_rejected'
  | 'reset'
  | 'expire';

export interface SystemLessonEventPayload {
  type: SystemLessonEventType;
  now?: Date | string;
  linkSlug?: string | null;
  verifiedBy?: string | null;
  notes?: string | null;
  resetReason?: string | null;
  acknowledged?: boolean;
}

export interface NextStatusResult {
  allowed: boolean;
  status: SystemLessonStatus;
  reason?: string;
  nextProgress: SystemLessonProgressRecord;
}

function toNowDate(input?: Date | string): Date {
  if (input instanceof Date) return input;
  if (typeof input === 'string') {
    const parsed = new Date(input);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function calculateDueAt(dueDays: number | null | undefined, now: Date = new Date()): string | null {
  if (typeof dueDays !== 'number' || !Number.isFinite(dueDays) || dueDays <= 0) {
    return null;
  }
  return new Date(now.getTime() + dueDays * 24 * 60 * 60 * 1000).toISOString();
}

export function calculateExpiresAt(
  completedAt: Date | string,
  renewalDays: number | null | undefined
): string | null {
  if (typeof renewalDays !== 'number' || !Number.isFinite(renewalDays) || renewalDays <= 0) {
    return null;
  }
  const base = toNowDate(completedAt);
  return new Date(base.getTime() + renewalDays * 24 * 60 * 60 * 1000).toISOString();
}

export function createInitialProgressRecord(
  driverId: string,
  lesson: Pick<SystemLessonRecord, 'id' | 'version_number' | 'due_days'>,
  now: Date = new Date()
): SystemLessonProgressRecord {
  return {
    driver_id: driverId,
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
    due_at: calculateDueAt(lesson.due_days, now),
    expires_at: null,
    reset_reason: null,
  };
}

export function lessonVisibleToDriver(
  lesson: Pick<SystemLessonRecord, 'approval_state' | 'terminal_ids' | 'is_restricted'> | null | undefined,
  driver: DriverVisibilityContext | null | undefined,
  systemResource: SystemResourceVisibilityContext | null | undefined
): boolean {
  if (!lesson || !driver || !systemResource) return false;
  if (lesson.approval_state !== 'approved') return false;
  if (driver.disabled_at != null) return false;
  if (driver.account_status && driver.account_status !== 'active') return false;

  if (!terminalApplies(lesson.terminal_ids, driver.terminal_id)) return false;
  if (
    systemResource.terminal_ids &&
    !terminalApplies(systemResource.terminal_ids, driver.terminal_id)
  ) {
    return false;
  }

  const restricted = Boolean(lesson.is_restricted || systemResource.is_restricted);
  if (restricted && !systemResource.owner_approved) {
    return false;
  }

  return true;
}

export function lessonRequiresQuiz(evidence: CompletionEvidenceType): boolean {
  return evidence === 'quiz' || evidence === 'quiz_and_practical';
}

export function lessonRequiresPractical(evidence: CompletionEvidenceType): boolean {
  return (
    evidence === 'quiz_and_practical' ||
    evidence === 'practical_only' ||
    evidence === 'acknowledgement_and_practical'
  );
}

export function isQuizUnlocked(
  lesson: Pick<SystemLessonRecord, 'completion_evidence' | 'max_attempts'>,
  progress: Pick<
    SystemLessonProgressRecord,
    'status' | 'content_reviewed_at' | 'driver_confirmed_access_at' | 'quiz_attempts_used'
  >
): { unlocked: boolean; reason?: string } {
  if (progress.status === 'expired') {
    return {
      unlocked: false,
      reason: 'This lesson has expired and must be reset by administration before retaking.',
    };
  }

  if (!progress.content_reviewed_at || !progress.driver_confirmed_access_at) {
    return {
      unlocked: false,
      reason:
        'Review the written steps and confirm you have device/app access before starting the Knowledge Check quiz.',
    };
  }

  const safeMax = Number.isFinite(lesson.max_attempts) && lesson.max_attempts > 0 ? lesson.max_attempts : 5;
  if (progress.quiz_attempts_used >= safeMax && !lesson.completion_evidence.includes('practical')) {
    return {
      unlocked: false,
      reason: `Maximum quiz attempts (${safeMax}) reached. Contact administration to reset this lesson.`,
    };
  }
  if (progress.quiz_attempts_used >= safeMax) {
    return {
      unlocked: false,
      reason: `Maximum quiz attempts (${safeMax}) reached. Contact administration to reset this lesson.`,
    };
  }

  return { unlocked: true };
}

function finalizeCompletion(
  lesson: Pick<SystemLessonRecord, 'renewal_days'>,
  next: SystemLessonProgressRecord,
  nowDate: Date
): SystemLessonProgressRecord {
  const completedAt = next.completed_at ?? nowDate.toISOString();
  const expiresAt = calculateExpiresAt(completedAt, lesson.renewal_days);
  return {
    ...next,
    status: 'complete',
    completed_at: completedAt,
    expires_at: expiresAt,
  };
}

function evaluatePostConfirmationState(
  lesson: Pick<SystemLessonRecord, 'completion_evidence' | 'renewal_days'>,
  next: SystemLessonProgressRecord,
  nowDate: Date,
  acknowledged: boolean
): SystemLessonProgressRecord {
  if (next.status === 'complete' || next.status === 'expired') {
    return next;
  }

  const reviewedAndConfirmed = Boolean(next.content_reviewed_at && next.driver_confirmed_access_at);
  if (!reviewedAndConfirmed) {
    return {
      ...next,
      status: next.status === 'not_started' ? 'in_progress' : next.status,
    };
  }

  switch (lesson.completion_evidence) {
    case 'checklist_only':
      return finalizeCompletion(lesson, next, nowDate);
    case 'practical_only':
      return next.practical_verified_at
        ? finalizeCompletion(lesson, next, nowDate)
        : { ...next, status: 'awaiting_practical' };
    case 'acknowledgement_and_practical':
      if (!acknowledged) {
        return {
          ...next,
          status: next.status === 'not_started' ? 'in_progress' : next.status,
        };
      }
      return next.practical_verified_at
        ? finalizeCompletion(lesson, next, nowDate)
        : { ...next, status: 'awaiting_practical' };
    case 'vendor_evidence':
      return next.vendor_evidence_confirmed_at
        ? finalizeCompletion(lesson, next, nowDate)
        : { ...next, status: 'awaiting_practical' };
    case 'quiz':
    case 'quiz_and_practical':
    default:
      return {
        ...next,
        status:
          next.status === 'not_started'
            ? 'in_progress'
            : next.status,
      };
  }
}

export function nextStatusAfterEvent(
  lesson: Pick<
    SystemLessonRecord,
    'id' | 'version_number' | 'completion_evidence' | 'max_attempts' | 'due_days' | 'renewal_days'
  >,
  progress: SystemLessonProgressRecord,
  eventInput: SystemLessonEventType | SystemLessonEventPayload
): NextStatusResult {
  const event: SystemLessonEventPayload =
    typeof eventInput === 'string' ? { type: eventInput } : eventInput;
  const nowDate = toNowDate(event.now);
  const nowIso = nowDate.toISOString();

  const next: SystemLessonProgressRecord = {
    ...progress,
    links_opened: Array.isArray(progress.links_opened) ? [...progress.links_opened] : [],
  };

  if (event.type === 'reset') {
    const resetProgress: SystemLessonProgressRecord = {
      ...next,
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
      expires_at: null,
      reset_reason: event.resetReason ?? null,
    };
    return {
      allowed: true,
      status: resetProgress.status,
      nextProgress: resetProgress,
    };
  }

  if (event.type === 'expire') {
    if (
      next.status === 'complete' &&
      next.expires_at &&
      new Date(next.expires_at).getTime() <= nowDate.getTime()
    ) {
      next.status = 'expired';
      return { allowed: true, status: 'expired', nextProgress: next };
    }
    return {
      allowed: false,
      status: next.status,
      reason: 'Lesson is not past its expiration date.',
      nextProgress: next,
    };
  }

  if (next.status === 'expired') {
    return {
      allowed: false,
      status: 'expired',
      reason: 'This lesson has expired. An administrator must reset it before continuing.',
      nextProgress: next,
    };
  }

  switch (event.type) {
    case 'opened': {
      const slug = event.linkSlug?.trim();
      if (slug && !next.links_opened.includes(slug)) {
        next.links_opened.push(slug);
      }
      // Opening links NEVER marks complete, passed, or awaiting_practical.
      if (next.status === 'not_started') {
        next.status = 'in_progress';
      }
      return { allowed: true, status: next.status, nextProgress: next };
    }

    case 'content_reviewed': {
      next.content_reviewed_at = next.content_reviewed_at ?? nowIso;
      const evaluated = evaluatePostConfirmationState(
        lesson,
        next,
        nowDate,
        event.acknowledged !== false
      );
      return { allowed: true, status: evaluated.status, nextProgress: evaluated };
    }

    case 'driver_confirmed_access': {
      if (
        lesson.completion_evidence === 'acknowledgement_and_practical' &&
        event.acknowledged === false
      ) {
        return {
          allowed: false,
          status: next.status,
          reason: 'Policy acknowledgement confirmation is required before proceeding.',
          nextProgress: next,
        };
      }
      next.driver_confirmed_access_at = next.driver_confirmed_access_at ?? nowIso;
      const evaluated = evaluatePostConfirmationState(
        lesson,
        next,
        nowDate,
        event.acknowledged !== false
      );
      return { allowed: true, status: evaluated.status, nextProgress: evaluated };
    }

    case 'quiz_passed': {
      const unlock = isQuizUnlocked(lesson, next);
      if (!unlock.unlocked) {
        return {
          allowed: false,
          status: next.status,
          reason: unlock.reason,
          nextProgress: next,
        };
      }

      next.quiz_attempts_used += 1;
      next.quiz_passed_at = nowIso;

      if (lesson.completion_evidence === 'quiz') {
        const done = finalizeCompletion(lesson, next, nowDate);
        return { allowed: true, status: done.status, nextProgress: done };
      }

      if (lesson.completion_evidence === 'quiz_and_practical') {
        next.status = next.practical_verified_at ? 'complete' : 'awaiting_practical';
        if (next.status === 'complete') {
          const done = finalizeCompletion(lesson, next, nowDate);
          return { allowed: true, status: done.status, nextProgress: done };
        }
        return { allowed: true, status: 'awaiting_practical', nextProgress: next };
      }

      if (lesson.completion_evidence === 'vendor_evidence') {
        if (next.vendor_evidence_confirmed_at) {
          const done = finalizeCompletion(lesson, next, nowDate);
          return { allowed: true, status: done.status, nextProgress: done };
        }
        next.status = 'awaiting_practical';
        return { allowed: true, status: 'awaiting_practical', nextProgress: next };
      }

      next.status = 'passed';
      return { allowed: true, status: 'passed', nextProgress: next };
    }

    case 'quiz_failed': {
      const unlock = isQuizUnlocked(lesson, next);
      if (!unlock.unlocked) {
        return {
          allowed: false,
          status: next.status,
          reason: unlock.reason,
          nextProgress: next,
        };
      }

      next.quiz_attempts_used += 1;
      next.status = 'failed';
      return { allowed: true, status: 'failed', nextProgress: next };
    }

    case 'vendor_evidence_confirmed': {
      if (lesson.completion_evidence !== 'vendor_evidence') {
        return {
          allowed: false,
          status: next.status,
          reason: 'Vendor evidence confirmation applies only to vendor-evidence lessons.',
          nextProgress: next,
        };
      }
      next.vendor_evidence_confirmed_at = nowIso;
      if (event.notes) {
        next.practical_notes = event.notes;
      }
      if (event.verifiedBy) {
        next.practical_verified_by = event.verifiedBy;
        next.practical_verified_at = nowIso;
      }
      const done = finalizeCompletion(lesson, next, nowDate);
      return { allowed: true, status: done.status, nextProgress: done };
    }

    case 'practical_verified': {
      if (!lessonRequiresPractical(lesson.completion_evidence)) {
        return {
          allowed: false,
          status: next.status,
          reason: 'Practical verification is not used for this completion evidence type.',
          nextProgress: next,
        };
      }
      if (next.status !== 'awaiting_practical') {
        return {
          allowed: false,
          status: next.status,
          reason: 'Driver has not finished the prerequisites for practical verification.',
          nextProgress: next,
        };
      }
      if (lesson.completion_evidence === 'quiz_and_practical' && !next.quiz_passed_at) {
        return {
          allowed: false,
          status: next.status,
          reason: 'Driver must pass the Knowledge Check quiz before practical verification.',
          nextProgress: next,
        };
      }
      next.practical_verified_by = event.verifiedBy ?? next.practical_verified_by ?? null;
      next.practical_verified_at = nowIso;
      next.practical_notes = event.notes ?? next.practical_notes ?? null;
      const done = finalizeCompletion(lesson, next, nowDate);
      return { allowed: true, status: done.status, nextProgress: done };
    }

    case 'practical_rejected': {
      if (next.status !== 'awaiting_practical') {
        return {
          allowed: false,
          status: next.status,
          reason: 'Only lessons awaiting practical verification can be returned to In Progress.',
          nextProgress: next,
        };
      }
      next.status = 'in_progress';
      next.practical_verified_by = null;
      next.practical_verified_at = null;
      next.practical_notes = event.notes ?? null;
      return { allowed: true, status: 'in_progress', nextProgress: next };
    }
  }
}

export function getCompletionRequirementSummary(
  lesson: Pick<
    SystemLessonRecord,
    'completion_evidence' | 'max_attempts' | 'passing_score' | 'renewal_days'
  >,
  progress: Pick<
    SystemLessonProgressRecord,
    | 'status'
    | 'content_reviewed_at'
    | 'driver_confirmed_access_at'
    | 'quiz_attempts_used'
    | 'quiz_passed_at'
    | 'vendor_evidence_confirmed_at'
    | 'completed_at'
    | 'expires_at'
    | 'practical_notes'
    | 'reset_reason'
  >,
  hasQuiz: boolean
): string {
  if (progress.status === 'complete') {
    return progress.expires_at
      ? `Complete. Renewal due before ${new Date(progress.expires_at).toLocaleDateString()}.`
      : 'Complete. All required steps for this lesson have been verified.';
  }

  if (progress.status === 'expired') {
    return 'Expired. Contact management or administration to reset this lesson so you can renew it.';
  }

  if (progress.status === 'awaiting_practical') {
    if (lesson.completion_evidence === 'vendor_evidence') {
      return 'Waiting for management to confirm your vendor completion evidence.';
    }
    return 'Waiting for management to verify your supervised practical demonstration / sample inspection.';
  }

  const safeMax = Number.isFinite(lesson.max_attempts) && lesson.max_attempts > 0 ? lesson.max_attempts : 5;
  if (progress.status === 'failed' && progress.quiz_attempts_used >= safeMax) {
    return `Quiz attempts exhausted (${progress.quiz_attempts_used}/${safeMax}). Contact administration to reset your lesson before retrying.`;
  }

  if (!progress.content_reviewed_at) {
    return 'Required next step: Review the written steps above and confirm you reviewed this lesson.';
  }

  if (!progress.driver_confirmed_access_at) {
    return lesson.completion_evidence === 'acknowledgement_and_practical'
      ? 'Required next step: Confirm you have access and acknowledge the before-you-operate policy.'
      : 'Required next step: Confirm you have access to this system on your device.';
  }

  if ((lessonRequiresQuiz(lesson.completion_evidence) || hasQuiz) && !progress.quiz_passed_at) {
    return `Required next step: Pass the Knowledge Check quiz (${lesson.passing_score}% required; ${progress.quiz_attempts_used}/${safeMax} attempts used).`;
  }

  if (lesson.completion_evidence === 'vendor_evidence') {
    return 'Waiting for management to confirm your vendor completion evidence.';
  }

  if (lessonRequiresPractical(lesson.completion_evidence)) {
    return 'Waiting for management to verify your supervised sample inspection.';
  }

  return 'Complete all checklist confirmations above to finish this lesson.';
}
