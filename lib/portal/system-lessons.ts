import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { SessionContext } from '@/lib/auth/guards';
import {
  ensureDriverRecord,
  getDriverReleaseStatus,
  type PortalSystemResource,
} from '@/lib/portal/data';
import {
  sanitizeQuizForDriver,
  type QuizQuestionDriver,
} from '@/lib/portal/academy';
import { recordAuditEvent } from '@/lib/audit';
import {
  createInitialProgressRecord,
  lessonVisibleToDriver,
  mapSystemLessonProgressRow,
  mapSystemLessonRow,
  resolveEffectiveLessonStatus,
  type SystemLessonProgressRecord,
  type SystemLessonRecord,
  type SystemLessonStatus,
} from '@/lib/domain/system-lessons';

export { mapSystemLessonRow, mapSystemLessonProgressRow };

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
  const [driverRecord, driverReleaseStatus] = isDriverViewer
    ? await Promise.all([
        ensureDriverRecord(session),
        getDriverReleaseStatus(admin, session.userId),
      ])
    : [null, null];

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
                release_status: driverReleaseStatus,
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

  const assignedLessonIds = new Set<string>();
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
      assignedLessonIds.add(mapped.system_lesson_id);
      progressByLessonVersion.set(
        `${mapped.system_lesson_id}:${mapped.lesson_version}`,
        mapped
      );
    }
  }

  const out: Record<string, SystemLessonDirectorySummary> = {};
  for (const lesson of visibleLessons) {
    // Drivers only see lessons that are approved/visible AND assigned to them.
    if (isDriverViewer && !assignedLessonIds.has(lesson.id)) {
      continue;
    }

    const prog = progressByLessonVersion.get(`${lesson.id}:${lesson.version_number}`);
    out[lesson.system_resource_id] = {
      systemResourceId: lesson.system_resource_id,
      lessonId: lesson.id,
      approvalState: lesson.approval_state,
      versionNumber: lesson.version_number,
      estimatedMinutes: lesson.estimated_minutes,
      status: resolveEffectiveLessonStatus(prog),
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
    const [driverRecord, driverReleaseStatus] = await Promise.all([
      ensureDriverRecord(session),
      getDriverReleaseStatus(admin, session.userId),
    ]);
    const visible = lessonVisibleToDriver(
      lesson,
      driverRecord
        ? {
            id: driverRecord.id,
            terminal_id: driverRecord.terminal_id,
            disabled_at: driverRecord.disabled_at,
            account_status: session.accountStatus,
            release_status: driverReleaseStatus,
          }
        : null,
      system
    );
    if (!visible) {
      return null;
    }

    // Drivers may only access lessons that have been assigned to them.
    const { data: assignedRows } = await admin
      .from('system_lesson_progress')
      .select('id')
      .eq('driver_id', session.userId)
      .eq('system_lesson_id', lesson.id)
      .limit(1);

    if (!assignedRows || assignedRows.length === 0) {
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

    if (progress) {
      const effectiveStatus = resolveEffectiveLessonStatus(progress);
      if (effectiveStatus !== progress.status) {
        progress = { ...progress, status: effectiveStatus };
      }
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
