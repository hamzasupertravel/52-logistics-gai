import { terminalApplies } from '@/lib/domain/terminals';
import { isAccessRestrictedStatus, type ReleaseStatus } from '@/lib/domain/release-gate';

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

export const SYSTEM_LESSON_SOURCE_VALUES = [
  'official_provider_instruction',
  'company_requirement',
  'restricted_fedex_terminal',
  'troubleshooting_escalation',
] as const;

export type SystemLessonSourceValue = (typeof SYSTEM_LESSON_SOURCE_VALUES)[number];

export const SYSTEM_LESSON_SOURCE_LABELS: Record<SystemLessonSourceValue, string> = {
  official_provider_instruction: 'Official provider instruction',
  company_requirement: '52 Logistics requirement',
  restricted_fedex_terminal: 'FedEx/terminal-restricted instruction',
  troubleshooting_escalation: 'Troubleshooting and escalation',
};

export const RESTRICTED_SYSTEM_BANNER_TEXT =
  'Restricted: only for approved, assigned, active drivers; excluded from search, email and downloads.';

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
  restricted_fedex_terminal: 'FedEx/terminal-restricted instruction',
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

const CANONICAL_SOURCE_VALUE_BY_LABEL: Record<(typeof SOURCE_LABELS)[number], SystemLessonSourceValue> = {
  'Official provider instruction': 'official_provider_instruction',
  '52 Logistics requirement': 'company_requirement',
  'FedEx/terminal-restricted instruction': 'restricted_fedex_terminal',
  'Troubleshooting and escalation': 'troubleshooting_escalation',
};

export function normalizeSystemLessonSourceValue(
  raw: string | null | undefined
): SystemLessonSourceValue {
  const trimmed = (raw ?? '').trim();
  if ((SYSTEM_LESSON_SOURCE_VALUES as readonly string[]).includes(trimmed)) {
    return trimmed as SystemLessonSourceValue;
  }
  const formatted = formatSourceLabel(trimmed) as (typeof SOURCE_LABELS)[number];
  return CANONICAL_SOURCE_VALUE_BY_LABEL[formatted] ?? 'official_provider_instruction';
}

export interface SystemLessonQuizQuestionInput {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

export function getSystemLessonApprovalUnmetRequirements(
  lesson: Pick<
    SystemLessonRecord,
    | 'owner_id'
    | 'backup_owner_id'
    | 'source_url'
    | 'source_title'
    | 'effective_date'
    | 'written_steps_markdown'
    | 'completion_evidence'
  >,
  quizQuestions: readonly SystemLessonQuizQuestionInput[]
): string[] {
  const unmet: string[] = [];
  if (!lesson.owner_id || !lesson.owner_id.trim()) {
    unmet.push('An owner must be assigned.');
  }
  if (!lesson.backup_owner_id || !lesson.backup_owner_id.trim()) {
    unmet.push('A backup owner must be assigned.');
  }
  if (!(lesson.source_url && lesson.source_url.trim()) && !(lesson.source_title && lesson.source_title.trim())) {
    unmet.push('A source URL or source title is required.');
  }
  if (!lesson.effective_date || !lesson.effective_date.trim()) {
    unmet.push('An effective date is required.');
  }
  if (/content\s+pending/i.test(lesson.written_steps_markdown || '')) {
    unmet.push('Written steps cannot contain "Content pending".');
  }
  if (lessonRequiresQuiz(lesson.completion_evidence) && quizQuestions.length < 1) {
    unmet.push('At least one quiz question is required when completion evidence uses a quiz.');
  }
  return unmet;
}

function normalizeQuizQuestionsForDiff(
  questions: readonly SystemLessonQuizQuestionInput[]
): string {
  return JSON.stringify(
    questions.map((q) => ({
      id: q.id.trim(),
      prompt: q.prompt.trim(),
      options: q.options.map((o) => o.trim()),
      correctIndex: q.correctIndex,
    }))
  );
}

export function shouldBumpSystemLessonVersion(params: {
  existingLesson: Pick<
    SystemLessonRecord,
    'approval_state' | 'written_steps_markdown' | 'troubleshooting_markdown' | 'version_number'
  > | null;
  incomingWrittenSteps: string;
  incomingTroubleshooting: string;
  existingQuizQuestions: readonly SystemLessonQuizQuestionInput[];
  incomingQuizQuestions: readonly SystemLessonQuizQuestionInput[];
}): boolean {
  const { existingLesson } = params;
  if (!existingLesson || existingLesson.approval_state !== 'approved') {
    return false;
  }

  const stepsChanged =
    (existingLesson.written_steps_markdown || '').trim() !==
    (params.incomingWrittenSteps || '').trim();
  const troubleshootingChanged =
    (existingLesson.troubleshooting_markdown || '').trim() !==
    (params.incomingTroubleshooting || '').trim();
  const quizChanged =
    normalizeQuizQuestionsForDiff(params.existingQuizQuestions) !==
    normalizeQuizQuestionsForDiff(params.incomingQuizQuestions);

  return stepsChanged || troubleshootingChanged || quizChanged;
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
  started_at?: string | null;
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

export function resolveEffectiveLessonStatus(
  progress: Pick<SystemLessonProgressRecord, 'status' | 'expires_at'> | null | undefined,
  now: Date = new Date()
): SystemLessonStatus {
  if (!progress) return 'not_started';
  if (
    progress.status === 'complete' &&
    progress.expires_at &&
    new Date(progress.expires_at).getTime() <= now.getTime()
  ) {
    return 'expired';
  }
  return progress.status;
}

export function mapSystemLessonRow(raw: Record<string, unknown>): SystemLessonRecord {
  const evidenceRaw = String(raw.completion_evidence || 'quiz');
  const completionEvidence: CompletionEvidenceType = (
    COMPLETION_EVIDENCE_TYPES as readonly string[]
  ).includes(evidenceRaw)
    ? (evidenceRaw as CompletionEvidenceType)
    : 'quiz';

  return {
    id: String(raw.id),
    system_resource_id: String(raw.system_resource_id),
    audience: String(raw.audience ?? ''),
    device_requirements: String(raw.device_requirements ?? ''),
    estimated_minutes:
      typeof raw.estimated_minutes === 'number' ? raw.estimated_minutes : null,
    prerequisites: String(raw.prerequisites ?? ''),
    help_contact: String(raw.help_contact ?? ''),
    privacy_notice: String(raw.privacy_notice ?? ''),
    written_steps_markdown: String(raw.written_steps_markdown ?? ''),
    visual_walkthrough_url: (raw.visual_walkthrough_url as string | null) ?? null,
    visual_transcript_markdown: String(raw.visual_transcript_markdown ?? ''),
    troubleshooting_markdown: String(raw.troubleshooting_markdown ?? ''),
    before_operate_markdown: String(raw.before_operate_markdown ?? ''),
    parked_use_warning: String(raw.parked_use_warning ?? ''),
    source_label: String(raw.source_label ?? 'Official provider instruction'),
    source_title: String(raw.source_title ?? ''),
    source_url: (raw.source_url as string | null) ?? null,
    source_publisher: String(raw.source_publisher ?? ''),
    source_checked_at: (raw.source_checked_at as string | null) ?? null,
    company_policy_overlay: String(raw.company_policy_overlay ?? ''),
    owner_id: (raw.owner_id as string | null) ?? null,
    backup_owner_id: (raw.backup_owner_id as string | null) ?? null,
    effective_date: (raw.effective_date as string | null) ?? null,
    change_summary: String(raw.change_summary ?? ''),
    completion_evidence: completionEvidence,
    passing_score: Number(raw.passing_score ?? 80) || 80,
    max_attempts: Number(raw.max_attempts ?? 5) || 5,
    due_days: typeof raw.due_days === 'number' ? raw.due_days : null,
    renewal_days: typeof raw.renewal_days === 'number' ? raw.renewal_days : null,
    is_restricted: Boolean(raw.is_restricted),
    terminal_ids: Array.isArray(raw.terminal_ids)
      ? raw.terminal_ids.map((id) => String(id))
      : [],
    approval_state: String(raw.approval_state ?? 'draft'),
    version_number: Number(raw.version_number ?? 1) || 1,
  };
}

export function mapSystemLessonProgressRow(
  raw: Record<string, unknown>
): SystemLessonProgressRecord {
  const statusRaw = String(raw.status || 'not_started');
  const status: SystemLessonStatus = (SYSTEM_LESSON_STATUSES as readonly string[]).includes(
    statusRaw
  )
    ? (statusRaw as SystemLessonStatus)
    : 'not_started';

  return {
    id: raw.id ? String(raw.id) : undefined,
    driver_id: String(raw.driver_id),
    system_lesson_id: String(raw.system_lesson_id),
    lesson_version: Number(raw.lesson_version ?? 1) || 1,
    status,
    started_at: (raw.started_at as string | null) ?? null,
    links_opened: Array.isArray(raw.links_opened)
      ? raw.links_opened.map((x) => String(x))
      : [],
    content_reviewed_at: (raw.content_reviewed_at as string | null) ?? null,
    driver_confirmed_access_at:
      (raw.driver_confirmed_access_at as string | null) ?? null,
    quiz_attempts_used: Number(raw.quiz_attempts_used ?? 0) || 0,
    quiz_passed_at: (raw.quiz_passed_at as string | null) ?? null,
    vendor_evidence_confirmed_at:
      (raw.vendor_evidence_confirmed_at as string | null) ?? null,
    practical_verified_by: (raw.practical_verified_by as string | null) ?? null,
    practical_verified_at: (raw.practical_verified_at as string | null) ?? null,
    practical_notes: (raw.practical_notes as string | null) ?? null,
    completed_at: (raw.completed_at as string | null) ?? null,
    due_at: (raw.due_at as string | null) ?? null,
    expires_at: (raw.expires_at as string | null) ?? null,
    reset_reason: (raw.reset_reason as string | null) ?? null,
  };
}

export interface DriverVisibilityContext {
  id?: string;
  terminal_id: string | null | undefined;
  disabled_at?: string | null;
  account_status?: string | null;
  release_status?: ReleaseStatus | string | null;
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
  if (restricted && isAccessRestrictedStatus(driver.release_status)) {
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
