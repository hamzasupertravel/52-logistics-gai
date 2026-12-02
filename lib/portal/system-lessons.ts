import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { SessionContext } from '@/lib/auth/guards';
import { ensureDriverRecord, type PortalSystemResource } from '@/lib/portal/data';
import { sanitizeQuizForDriver, type QuizQuestionDriver } from '@/lib/portal/academy';
import { recordAuditEvent } from '@/lib/audit';
import {
  COMPLETION_EVIDENCE_TYPES,
  createInitialProgressRecord,
  lessonVisibleToDriver,
  SYSTEM_LESSON_STATUSES,
  type CompletionEvidenceType,
  type SystemLessonProgressRecord,
  type SystemLessonRecord,
  type SystemLessonStatus,
} from '@/lib/domain/system-lessons';

export interface SystemLessonDirectorySummary {
  systemResourceId: string;
  lessonId: string;
  approvalState: string;
  versionNumber: number;
  estimatedMinutes: number | null;
  status: SystemLessonStatus;
  dueAt: string | null;
  expiresAt: string | null;
  isRestricted: boolean;
}

export interface PortalSystemLessonDetail {
  system: PortalSystemResource;
  lesson: SystemLessonRecord;
  progress: SystemLessonProgressRecord | null;
  isStaffPreview: boolean;
  quiz: {
    id: string;
    title: string;
    passingScore: number;
    questions: QuizQuestionDriver[];
    attemptsUsed: number;
    maxAttempts: number;
  } | null;
}

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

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

/**
 * Ensures the driver has a progress row for `lesson.version_number`.
 * If the lesson bumped to a higher version_number, creates a fresh `not_started` row
 * for the new version while keeping prior version rows intact.
 */
export async function ensureCurrentLessonVersionProgress(
  admin: AdminClient,
  driverId: string,
  lesson: SystemLessonRecord
): Promise<SystemLessonProgressRecord> {
  const { data: existingRows } = await admin
    .from('system_lesson_progress')
    .select('*')
    .eq('driver_id', driverId)
    .eq('system_lesson_id', lesson.id)
    .order('lesson_version', { ascending: false });

  const mapped = (existingRows ?? []).map((row) =>
    mapSystemLessonProgressRow(row as Record<string, unknown>)
  );
  const currentVersionRow = mapped.find((r) => r.lesson_version === lesson.version_number);
  if (currentVersionRow) {
    return currentVersionRow;
  }

  const initial = createInitialProgressRecord(driverId, lesson);
  const { data: inserted } = await admin
    .from('system_lesson_progress')
    .upsert(
      {
        driver_id: initial.driver_id,
        system_lesson_id: initial.system_lesson_id,
        lesson_version: initial.lesson_version,
        status: initial.status,
        links_opened: initial.links_opened,
        due_at: initial.due_at,
      },
      { onConflict: 'driver_id,system_lesson_id,lesson_version' }
    )
    .select('*')
    .maybeSingle();

  if (inserted) {
    return mapSystemLessonProgressRow(inserted as Record<string, unknown>);
  }
  return initial;
}

export async function getSystemLessonsDirectoryMap(
  session: SessionContext,
  systems: PortalSystemResource[]
): Promise<Record<string, SystemLessonDirectorySummary>> {
  const admin = createSupabaseAdminClient();
  if (!admin || systems.length === 0) return {};

  const isDriverViewer = session.role === 'driver';
  const driverRecord = isDriverViewer ? await ensureDriverRecord(session) : null;

  const { data: rawLessons, error: lessonsErr } = await admin
    .from('system_lessons')
    .select('*');

  if (lessonsErr || !rawLessons || rawLessons.length === 0) {
    return {};
  }

  const systemById = new Map(systems.map((s) => [s.id, s]));
  const visibleLessons: SystemLessonRecord[] = [];
  for (const row of rawLessons) {
    const lesson = mapSystemLessonRow(row as Record<string, unknown>);
    const sys = systemById.get(lesson.system_resource_id);
    if (!sys) continue;

    if (isDriverViewer) {
      if (
        !lessonVisibleToDriver(
          lesson,
          driverRecord
            ? {
                id: driverRecord.id,
                terminal_id: driverRecord.terminal_id,
                disabled_at: driverRecord.disabled_at,
                account_status: session.accountStatus,
              }
            : null,
          sys
        )
      ) {
        continue;
      }
    }
    visibleLessons.push(lesson);
  }

  const progressByLessonVersion = new Map<string, SystemLessonProgressRecord>();
  if (isDriverViewer && driverRecord && visibleLessons.length > 0) {
    const { data: progRows } = await admin
      .from('system_lesson_progress')
      .select('*')
      .eq('driver_id', session.userId)
      .in(
        'system_lesson_id',
        visibleLessons.map((l) => l.id)
      );

    for (const p of progRows ?? []) {
      const mapped = mapSystemLessonProgressRow(p as Record<string, unknown>);
      progressByLessonVersion.set(
        `${mapped.system_lesson_id}:${mapped.lesson_version}`,
        mapped
      );
    }
  }

  const out: Record<string, SystemLessonDirectorySummary> = {};
  for (const lesson of visibleLessons) {
    const prog = progressByLessonVersion.get(`${lesson.id}:${lesson.version_number}`);
    out[lesson.system_resource_id] = {
      systemResourceId: lesson.system_resource_id,
      lessonId: lesson.id,
      approvalState: lesson.approval_state,
      versionNumber: lesson.version_number,
      estimatedMinutes: lesson.estimated_minutes,
      status: prog?.status ?? 'not_started',
      dueAt: prog?.due_at ?? null,
      expiresAt: prog?.expires_at ?? null,
      isRestricted: lesson.is_restricted,
    };
  }

  return out;
}

export async function getSystemLessonDetail(
  session: SessionContext,
  slug: string,
  options: { ensureProgressRow?: boolean; ip?: string; auditStaffRestrictedView?: boolean } = {}
): Promise<PortalSystemLessonDetail | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data: sysRow } = await admin
    .from('system_resources')
    .select(
      'id, slug, name, resource_type, purpose, account_creator, ios_url, android_url, web_url, phone_number, training_video_url, first_login_steps, company_config, support_contact, privacy_warning, is_restricted, is_required, owner_approved, sort_order, terminal_ids'
    )
    .eq('slug', slug)
    .maybeSingle();

  if (!sysRow) return null;
  const system = sysRow as PortalSystemResource;

  const { data: lessonRow } = await admin
    .from('system_lessons')
    .select('*')
    .eq('system_resource_id', system.id)
    .maybeSingle();

  if (!lessonRow) return null;
  const lesson = mapSystemLessonRow(lessonRow as Record<string, unknown>);

  const isStaffPreview = session.role === 'admin' || session.role === 'content_manager';
  let progress: SystemLessonProgressRecord | null = null;

  if (session.role === 'driver') {
    const driverRecord = await ensureDriverRecord(session);
    const visible = lessonVisibleToDriver(
      lesson,
      driverRecord
        ? {
            id: driverRecord.id,
            terminal_id: driverRecord.terminal_id,
            disabled_at: driverRecord.disabled_at,
            account_status: session.accountStatus,
          }
        : null,
      system
    );
    if (!visible) {
      return null;
    }

    if (options.ensureProgressRow !== false) {
      progress = await ensureCurrentLessonVersionProgress(admin, session.userId, lesson);
    } else {
      const { data: progRow } = await admin
        .from('system_lesson_progress')
        .select('*')
        .eq('driver_id', session.userId)
        .eq('system_lesson_id', lesson.id)
        .eq('lesson_version', lesson.version_number)
        .maybeSingle();
      progress = progRow
        ? mapSystemLessonProgressRow(progRow as Record<string, unknown>)
        : createInitialProgressRecord(session.userId, lesson);
    }
  } else if (!isStaffPreview) {
    return null;
  } else if ((lesson.is_restricted || system.is_restricted) && options.auditStaffRestrictedView !== false) {
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'restricted_lesson_viewed',
      entityType: 'system_lessons',
      entityId: lesson.id,
      metadata: {
        slug: system.slug,
        versionNumber: lesson.version_number,
        approvalState: lesson.approval_state,
      },
      ip: options.ip ?? null,
    });
  }

  const { data: quizRow } = await admin
    .from('quizzes')
    .select('id, title, passing_score, questions')
    .eq('system_lesson_id', lesson.id)
    .maybeSingle();

  let quiz: PortalSystemLessonDetail['quiz'] = null;
  if (quizRow) {
    const sanitized = sanitizeQuizForDriver(quizRow.questions);
    if (sanitized.length > 0) {
      quiz = {
        id: String(quizRow.id),
        title: String(quizRow.title || 'Knowledge Check'),
        passingScore: Number(quizRow.passing_score || lesson.passing_score || 80),
        questions: sanitized,
        attemptsUsed: progress?.quiz_attempts_used ?? 0,
        maxAttempts: lesson.max_attempts || 5,
      };
    }
  }

  return {
    system,
    lesson,
    progress,
    isStaffPreview,
    quiz,
  };
}
