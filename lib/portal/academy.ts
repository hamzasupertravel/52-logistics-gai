import { z } from 'zod';

export type ApprovalStatus =
  | 'draft'
  | 'under_review'
  | 'approved'
  | 'retired';

export type ModuleProgressStatus =
  | 'not_started'
  | 'in_progress'
  | 'completed'
  | 'verified'
  | 'reset';

export type MeetingDriverState =
  | 'assigned'
  | 'viewed'
  | 'attended'
  | 'acknowledged'
  | 'overdue'
  | 'excused'
  | 'not_applicable';

export type AnnouncementCategory =
  | 'company'
  | 'safety'
  | 'terminal_fedex_communication'
  | 'operations'
  | 'training'
  | 'urgent';

export type AnnouncementPriority = 'normal' | 'high' | 'critical';

export interface QuizQuestionDriver {
  id: string;
  prompt: string;
  options: string[];
}

export interface QuizQuestionServer extends QuizQuestionDriver {
  correctIndex: number;
}

export interface QuizGradeResult {
  allowed: boolean;
  reason?: string;
  score: number;
  passed: boolean;
  passingScore: number;
  correctCount: number;
  totalQuestions: number;
  attemptNumber: number;
}

export type ModuleLockReason =
  | 'pending_owner_approval'
  | 'prerequisite_incomplete'
  | 'staff_preview_only'
  | null;

export interface ModuleEligibility {
  completable: boolean;
  lockReason: ModuleLockReason;
  lockMessage: string | null;
}

export interface MarkdownBlock {
  type: 'h2' | 'h3' | 'p' | 'ul' | 'ol';
  text?: string;
  items?: string[];
}

export const PROFILE_UPDATE_SCHEMA = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full legal name.').max(140),
    preferredName: z.string().trim().max(80).default(''),
    phone: z
      .string()
      .trim()
      .min(7, 'Enter a valid phone number.')
      .max(30)
      .regex(/^[0-9+()\-.\s]+$/, 'Phone number contains unsupported characters.'),
    emergencyContact: z
      .object({
        name: z.string().trim().min(2, 'Emergency contact name is required.').max(120),
        relationship: z.string().trim().min(2, 'Relationship is required.').max(80),
        phone: z
          .string()
          .trim()
          .min(7, 'Emergency contact phone is required.')
          .max(30)
          .regex(/^[0-9+()\-.\s]+$/, 'Emergency contact phone contains unsupported characters.'),
      })
      .strict(),
  })
  .strict();

export const SIGNATURE_INPUT_SCHEMA = z
  .object({
    signatureName: z.string().trim().min(2, 'Type your full legal name to sign.').max(140),
    confirmedStatement: z.literal(true, {
      error: 'You must confirm the acknowledgement statement before signing.',
    }),
    signatureData: z
      .string()
      .max(220_000, 'Signature drawing payload is too large.')
      .optional()
      .nullable()
      .refine(
        (val) => !val || val.startsWith('data:image/png;base64,'),
        'Drawn signature must be a valid PNG image.'
      ),
  })
  .strict();

export function isApprovalApproved(state: string | null | undefined): boolean {
  return state === 'approved';
}

export function normalizeQuizQuestions(raw: unknown): QuizQuestionServer[] {
  if (!Array.isArray(raw)) return [];

  const normalized: QuizQuestionServer[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const prompt = String(obj.prompt ?? obj.question ?? '').trim();
    const options = Array.isArray(obj.options)
      ? obj.options.map((opt) => String(opt ?? '').trim()).filter(Boolean)
      : [];

    if (!prompt || options.length < 2) return;

    let correctIndex = -1;
    if (typeof obj.correctIndex === 'number' && Number.isInteger(obj.correctIndex)) {
      correctIndex = obj.correctIndex;
    } else if (typeof obj.correctOption === 'number' && Number.isInteger(obj.correctOption)) {
      correctIndex = obj.correctOption;
    } else if (typeof obj.correct_index === 'number' && Number.isInteger(obj.correct_index)) {
      correctIndex = obj.correct_index;
    } else if (typeof obj.answer === 'number' && Number.isInteger(obj.answer)) {
      correctIndex = obj.answer;
    } else if (typeof obj.answer === 'string') {
      correctIndex = options.findIndex((opt) => opt === obj.answer);
    }

    if (correctIndex < 0 || correctIndex >= options.length) return;

    normalized.push({
      id: String(obj.id || `q_${index + 1}`),
      prompt,
      options,
      correctIndex,
    });
  });

  return normalized;
}

/**
 * Strips correct answer keys and explanations before sending quiz questions to browser clients.
 */
export function sanitizeQuizForDriver(raw: unknown): QuizQuestionDriver[] {
  return normalizeQuizQuestions(raw).map(({ id, prompt, options }) => ({
    id,
    prompt,
    options,
  }));
}

export function gradeQuizSubmission(params: {
  rawQuestions: unknown;
  submittedAnswers: Record<string, unknown>;
  passingScore: number;
  previousAttempts: number;
  maxAttempts: number;
}): QuizGradeResult {
  const { rawQuestions, submittedAnswers, passingScore, previousAttempts, maxAttempts } = params;
  const safePassingScore = Number.isFinite(passingScore)
    ? Math.max(1, Math.min(100, Math.round(passingScore)))
    : 80;
  const safeMaxAttempts = Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : 5;

  if (previousAttempts >= safeMaxAttempts) {
    return {
      allowed: false,
      reason: `Maximum quiz attempts (${safeMaxAttempts}) reached. Ask administration to reset your module if another attempt is required.`,
      score: 0,
      passed: false,
      passingScore: safePassingScore,
      correctCount: 0,
      totalQuestions: 0,
      attemptNumber: previousAttempts,
    };
  }

  const questions = normalizeQuizQuestions(rawQuestions);
  if (questions.length === 0) {
    return {
      allowed: false,
      reason: 'Quiz questions have not been finalized for this module yet.',
      score: 0,
      passed: false,
      passingScore: safePassingScore,
      correctCount: 0,
      totalQuestions: 0,
      attemptNumber: previousAttempts,
    };
  }

  let correctCount = 0;
  for (const question of questions) {
    const rawSelection = submittedAnswers[question.id];
    const selectedIndex =
      typeof rawSelection === 'number'
        ? rawSelection
        : typeof rawSelection === 'string' && /^\d+$/.test(rawSelection)
          ? Number.parseInt(rawSelection, 10)
          : -1;

    if (selectedIndex === question.correctIndex) {
      correctCount += 1;
    }
  }

  const score = Math.round((correctCount / questions.length) * 100);
  const passed = score >= safePassingScore;

  return {
    allowed: true,
    score,
    passed,
    passingScore: safePassingScore,
    correctCount,
    totalQuestions: questions.length,
    attemptNumber: previousAttempts + 1,
  };
}

export function evaluateModuleEligibility(params: {
  moduleApprovalState: string | null | undefined;
  currentVersionId: string | null | undefined;
  versionApprovalState: string | null | undefined;
  prerequisiteModuleId: string | null | undefined;
  prerequisiteTitle?: string | null;
  prerequisiteStatus?: ModuleProgressStatus | null;
  isDriverAccount: boolean;
}): ModuleEligibility {
  if (
    !isApprovalApproved(params.moduleApprovalState) ||
    !params.currentVersionId ||
    !isApprovalApproved(params.versionApprovalState)
  ) {
    return {
      completable: false,
      lockReason: 'pending_owner_approval',
      lockMessage:
        'Pending Owner Approval: This module has not been finalized and approved by 52 Logistics administration yet. It cannot be completed until official approved content is published.',
    };
  }

  if (
    params.prerequisiteModuleId &&
    params.prerequisiteStatus !== 'completed' &&
    params.prerequisiteStatus !== 'verified'
  ) {
    const label = params.prerequisiteTitle
      ? `"${params.prerequisiteTitle}"`
      : 'the required prerequisite module';
    return {
      completable: false,
      lockReason: 'prerequisite_incomplete',
      lockMessage: `Complete ${label} first before finishing this module.`,
    };
  }

  if (!params.isDriverAccount) {
    return {
      completable: false,
      lockReason: 'staff_preview_only',
      lockMessage:
        'Staff Preview Mode: Module completion and driver electronic signatures are recorded only on active driver accounts.',
    };
  }

  return {
    completable: true,
    lockReason: null,
    lockMessage: null,
  };
}

export function canDriverCertifyModule(params: {
  eligibility: ModuleEligibility;
  contentReviewedAt: string | null | undefined;
  hasQuiz: boolean;
  quizPassedAt: string | null | undefined;
  linksOpened?: unknown[];
}): { allowed: boolean; reason?: string } {
  if (!params.eligibility.completable) {
    return {
      allowed: false,
      reason: params.eligibility.lockMessage || 'This module is currently locked.',
    };
  }

  // Opening external links alone NEVER counts as reviewing content or completing training.
  if (!params.contentReviewedAt) {
    return {
      allowed: false,
      reason: 'Confirm that you have reviewed the module training materials before certifying.',
    };
  }

  if (params.hasQuiz && !params.quizPassedAt) {
    return {
      allowed: false,
      reason: 'Pass the Knowledge Check quiz before submitting your electronic certification.',
    };
  }

  return { allowed: true };
}

export function canDownloadHandbook(params: {
  approvalState: string | null | undefined;
  hasSignedAcknowledgement: boolean;
}): { allowed: boolean; reason?: string } {
  if (!isApprovalApproved(params.approvalState)) {
    return {
      allowed: false,
      reason: 'This handbook version is Draft / Pending Approval and cannot be signed or downloaded as final policy.',
    };
  }
  if (!params.hasSignedAcknowledgement) {
    return {
      allowed: false,
      reason: 'Submit your electronic signature acknowledgement before downloading the official handbook.',
    };
  }
  return { allowed: true };
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  if (!markdown || !markdown.trim()) return [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let paragraphBuffer: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      blocks.push({ type: 'p', text: paragraphBuffer.join(' ').trim() });
      paragraphBuffer = [];
    }
  };

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push({ type: listType, items: [...listItems] });
    }
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    if (line.startsWith('### ')) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'h3', text: line.slice(4).trim() });
      continue;
    }

    if (line.startsWith('## ') || line.startsWith('# ')) {
      flushParagraph();
      flushList();
      const text = line.startsWith('## ') ? line.slice(3).trim() : line.slice(2).trim();
      blocks.push({ type: 'h2', text });
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      flushParagraph();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(line.slice(2).trim());
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(line);
    if (orderedMatch) {
      flushParagraph();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(orderedMatch[1].trim());
      continue;
    }

    flushList();
    paragraphBuffer.push(line);
  }

  flushParagraph();
  flushList();

  return blocks;
}

export const MODULE_STATUS_LABELS: Record<ModuleProgressStatus, string> = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  completed: 'Completed (Awaiting Verification)',
  verified: 'Verified by Management',
  reset: 'Reset — Retake Required',
};

export const MEETING_STATE_LABELS: Record<MeetingDriverState, string> = {
  assigned: 'Assigned',
  viewed: 'Viewed',
  attended: 'Attended',
  acknowledged: 'Acknowledged',
  overdue: 'Overdue',
  excused: 'Excused',
  not_applicable: 'Not Applicable',
};

export const ANNOUNCEMENT_CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  company: 'Company',
  safety: 'Safety',
  terminal_fedex_communication: 'Terminal / FedEx',
  operations: 'Operations',
  training: 'Training',
  urgent: 'Urgent',
};
