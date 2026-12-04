import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  ensureDriverRecord,
  getDriverReleaseStatus,
  type PortalSystemResource,
} from '@/lib/portal/data';
import { gradeQuizSubmission } from '@/lib/portal/academy';
import {
  ensureCurrentLessonVersionProgress,
  mapSystemLessonRow,
} from '@/lib/portal/system-lessons';
import {
  isQuizUnlocked,
  lessonVisibleToDriver,
  nextStatusAfterEvent,
} from '@/lib/domain/system-lessons';
import { recordAuditEvent } from '@/lib/audit';

const quizSubmitSchema = z
  .object({
    answers: z.record(z.string(), z.union([z.number().int().min(0).max(20), z.string()])),
  })
  .strict();

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (session.role !== 'driver') {
    return NextResponse.json(
      { error: 'Staff preview mode cannot submit driver quiz attempts.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = quizSubmitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid quiz answers payload.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { slug } = await context.params;
  const [{ data: sysRow }, driverRecord, driverReleaseStatus] = await Promise.all([
    admin
      .from('system_resources')
      .select('id, slug, name, is_restricted, owner_approved, terminal_ids')
      .eq('slug', slug)
      .maybeSingle(),
    ensureDriverRecord(session),
    getDriverReleaseStatus(admin, session.userId),
  ]);

  if (!sysRow) {
    return NextResponse.json({ error: 'System lesson not found.' }, { status: 404 });
  }
  const system = sysRow as Pick<
    PortalSystemResource,
    'id' | 'slug' | 'name' | 'is_restricted' | 'owner_approved' | 'terminal_ids'
  >;

  const { data: lessonRow } = await admin
    .from('system_lessons')
    .select('*')
    .eq('system_resource_id', system.id)
    .maybeSingle();

  if (!lessonRow) {
    return NextResponse.json({ error: 'System lesson not found.' }, { status: 404 });
  }
  const lesson = mapSystemLessonRow(lessonRow as Record<string, unknown>);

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
    return NextResponse.json({ error: 'System lesson not found.' }, { status: 404 });
  }

  // Drivers may only submit quizzes for lessons that have been assigned to them
  const { data: assignedRows } = await admin
    .from('system_lesson_progress')
    .select('id')
    .eq('driver_id', session.userId)
    .eq('system_lesson_id', lesson.id)
    .limit(1);

  if (!assignedRows || assignedRows.length === 0) {
    return NextResponse.json({ error: 'System lesson not found.' }, { status: 404 });
  }

  const currentProgress = await ensureCurrentLessonVersionProgress(
    admin,
    session.userId,
    lesson
  );

  const unlock = isQuizUnlocked(lesson, currentProgress);
  if (!unlock.unlocked) {
    return NextResponse.json(
      { error: unlock.reason || 'Knowledge Check is locked.' },
      { status: 409 }
    );
  }

  const { data: quiz } = await admin
    .from('quizzes')
    .select('id, passing_score, questions')
    .eq('system_lesson_id', lesson.id)
    .maybeSingle();

  if (!quiz) {
    return NextResponse.json(
      { error: 'No Knowledge Check quiz is configured for this lesson.' },
      { status: 404 }
    );
  }

  const maxAttempts = lesson.max_attempts || 5;
  const passingScore = Number(quiz.passing_score || lesson.passing_score || 80);
  const grade = gradeQuizSubmission({
    rawQuestions: quiz.questions,
    submittedAnswers: parsed.data.answers,
    passingScore,
    previousAttempts: currentProgress.quiz_attempts_used,
    maxAttempts,
  });

  if (!grade.allowed) {
    return NextResponse.json({ error: grade.reason }, { status: 409 });
  }

  const { error: attemptErr } = await admin.from('quiz_attempts').insert({
    user_id: session.userId,
    quiz_id: quiz.id,
    answers: parsed.data.answers,
    score: grade.score,
    passed: grade.passed,
    attempt_number: grade.attemptNumber,
  });

  if (attemptErr) {
    return NextResponse.json({ error: attemptErr.message }, { status: 500 });
  }

  const transition = nextStatusAfterEvent(lesson, currentProgress, {
    type: grade.passed ? 'quiz_passed' : 'quiz_failed',
  });

  if (!transition.allowed) {
    return NextResponse.json(
      { error: transition.reason || 'Unable to update lesson status.' },
      { status: 409 }
    );
  }

  const { data: updatedProgress, error: progErr } = await admin
    .from('system_lesson_progress')
    .update({
      status: transition.nextProgress.status,
      quiz_attempts_used: transition.nextProgress.quiz_attempts_used,
      quiz_passed_at: transition.nextProgress.quiz_passed_at,
      completed_at: transition.nextProgress.completed_at,
      expires_at: transition.nextProgress.expires_at,
    })
    .eq('driver_id', session.userId)
    .eq('system_lesson_id', lesson.id)
    .eq('lesson_version', lesson.version_number)
    .select('*')
    .single();

  if (progErr) {
    return NextResponse.json({ error: progErr.message }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'system_lesson_quiz_submitted',
    entityType: 'system_lesson_progress',
    entityId: updatedProgress?.id ?? currentProgress.id ?? lesson.id,
    // Never log quiz answers or lesson content in audit metadata!
    metadata: {
      slug: system.slug,
      lessonVersion: lesson.version_number,
      score: grade.score,
      passed: grade.passed,
      attemptNumber: grade.attemptNumber,
      nextStatus: transition.status,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    score: grade.score,
    passed: grade.passed,
    passingScore: grade.passingScore,
    correctCount: grade.correctCount,
    totalQuestions: grade.totalQuestions,
    attemptNumber: grade.attemptNumber,
    maxAttempts,
    status: transition.status,
    progress: updatedProgress ?? transition.nextProgress,
  });
}
