import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { evaluateModuleEligibility, gradeQuizSubmission } from '@/lib/portal/academy';
import { ensureDriverRecord } from '@/lib/portal/data';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';

const quizSubmitSchema = z
  .object({
    answers: z.record(z.string(), z.union([z.number().int().min(0).max(20), z.string()])),
  })
  .strict();

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ module: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { module: moduleParam } = await context.params;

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

  const driverRecord = await ensureDriverRecord(session);
  if (!driverRecord) {
    return NextResponse.json(
      { error: 'Staff preview mode cannot submit driver quiz attempts.' },
      { status: 403 }
    );
  }

  const isNumeric = /^\d+$/.test(moduleParam);
  const modQuery = admin
    .from('modules')
    .select('id, slug, module_number, approval_state, current_version_id, terminal_ids');
  const { data: mod } = isNumeric
    ? await modQuery.eq('module_number', Number.parseInt(moduleParam, 10)).maybeSingle()
    : await modQuery.eq('slug', moduleParam).maybeSingle();

  if (!mod) {
    return NextResponse.json({ error: 'Academy module not found.' }, { status: 404 });
  }

  if (
    session.role === 'driver' &&
    !terminalApplies(mod.terminal_ids as string[] | null, driverRecord.terminal_id)
  ) {
    return NextResponse.json({ error: 'Academy module not found.' }, { status: 404 });
  }

  if (!mod.current_version_id) {
    return NextResponse.json(
      { error: 'Pending Owner Approval: Module quiz is unavailable until approved.' },
      { status: 409 }
    );
  }

  const { data: currentVersion } = await admin
    .from('module_versions')
    .select('id, passing_score, max_attempts, prerequisite_module_id, approval_state')
    .eq('id', mod.current_version_id)
    .maybeSingle();

  let prereqStatus: 'not_started' | 'in_progress' | 'completed' | 'verified' | 'reset' | null = null;
  if (currentVersion?.prerequisite_module_id) {
    const { data: prereqProg } = await admin
      .from('progress')
      .select('status')
      .eq('driver_id', driverRecord.id)
      .eq('module_id', currentVersion.prerequisite_module_id)
      .maybeSingle();
    prereqStatus = (prereqProg?.status as typeof prereqStatus) ?? 'not_started';
  }

  const eligibility = evaluateModuleEligibility({
    moduleApprovalState: mod.approval_state,
    currentVersionId: mod.current_version_id,
    versionApprovalState: currentVersion?.approval_state ?? null,
    prerequisiteModuleId: currentVersion?.prerequisite_module_id ?? null,
    prerequisiteStatus: prereqStatus,
    isDriverAccount: true,
  });

  if (!eligibility.completable || !currentVersion) {
    return NextResponse.json(
      { error: eligibility.lockMessage || 'This module is currently locked.' },
      { status: 409 }
    );
  }

  const { data: quiz } = await admin
    .from('quizzes')
    .select('id, passing_score, questions')
    .eq('module_version_id', currentVersion.id)
    .maybeSingle();

  if (!quiz) {
    return NextResponse.json({ error: 'No quiz is configured for this module.' }, { status: 404 });
  }

  const { count: previousAttempts } = await admin
    .from('quiz_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', session.userId)
    .eq('quiz_id', quiz.id);

  const maxAttempts = currentVersion.max_attempts || 5;
  const passingScore = Number(quiz.passing_score || currentVersion.passing_score || 80);
  const result = gradeQuizSubmission({
    rawQuestions: quiz.questions,
    submittedAnswers: parsed.data.answers,
    passingScore,
    previousAttempts: previousAttempts ?? 0,
    maxAttempts,
  });

  if (!result.allowed) {
    return NextResponse.json({ error: result.reason }, { status: 409 });
  }

  const { error: insertErr } = await admin.from('quiz_attempts').insert({
    user_id: session.userId,
    quiz_id: quiz.id,
    answers: parsed.data.answers,
    score: result.score,
    passed: result.passed,
    attempt_number: result.attemptNumber,
  });

  if (insertErr) {
    return NextResponse.json({ error: insertErr.message }, { status: 500 });
  }

  const nowIso = new Date().toISOString();
  if (result.passed) {
    const { data: existingProgress } = await admin
      .from('progress')
      .select('status, started_at')
      .eq('driver_id', driverRecord.id)
      .eq('module_id', mod.id)
      .maybeSingle();

    await admin.from('progress').upsert(
      {
        driver_id: driverRecord.id,
        module_id: mod.id,
        module_version_id: currentVersion.id,
        status:
          existingProgress?.status === 'completed' || existingProgress?.status === 'verified'
            ? existingProgress.status
            : 'in_progress',
        started_at: existingProgress?.started_at || nowIso,
        quiz_passed_at: nowIso,
      },
      { onConflict: 'driver_id,module_id' }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'academy_quiz_submitted',
    entityType: 'quiz_attempts',
    entityId: quiz.id,
    metadata: {
      moduleSlug: mod.slug,
      score: result.score,
      passed: result.passed,
      attemptNumber: result.attemptNumber,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    score: result.score,
    passed: result.passed,
    passingScore: result.passingScore,
    correctCount: result.correctCount,
    totalQuestions: result.totalQuestions,
    attemptNumber: result.attemptNumber,
    maxAttempts,
  });
}
