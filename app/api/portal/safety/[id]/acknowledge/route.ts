import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  gradeQuizSubmission,
  sanitizeQuizForDriver,
  SIGNATURE_INPUT_SCHEMA,
} from '@/lib/portal/academy';
import { ensureDriverRecord, getDriverReleaseStatus } from '@/lib/portal/data';
import { isAccessRestrictedStatus } from '@/lib/domain/release-gate';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';

const safetyActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('submit_quiz'),
    answers: z.record(z.string(), z.union([z.number().int().min(0).max(20), z.string()])),
  }),
  z.object({
    action: z.literal('acknowledge'),
    signatureName: z.string().trim().min(2).max(140),
    confirmedStatement: z.literal(true),
    signatureData: z.string().max(220_000).optional().nullable(),
  }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = safetyActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid safety acknowledgement request.' },
      { status: 400 }
    );
  }

  if (session.role !== 'driver') {
    return NextResponse.json(
      { error: 'Staff preview mode cannot submit driver acknowledgements or quizzes.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: resource } = await admin
    .from('safety_resources')
    .select('id, slug, topic, version_label, status, is_restricted, acknowledgement_statement, terminal_ids')
    .eq('id', id)
    .maybeSingle();

  if (!resource) {
    return NextResponse.json({ error: 'Safety resource not found.' }, { status: 404 });
  }

  const [driverRecord, driverReleaseStatus] = await Promise.all([
    ensureDriverRecord(session),
    getDriverReleaseStatus(admin, session.userId),
  ]);
  if (
    !terminalApplies(resource.terminal_ids as string[] | null, driverRecord?.terminal_id) ||
    (Boolean(resource.is_restricted) && isAccessRestrictedStatus(driverReleaseStatus))
  ) {
    return NextResponse.json({ error: 'Safety resource not found.' }, { status: 404 });
  }

  if (resource.status !== 'approved') {
    return NextResponse.json(
      { error: 'Draft / Pending Approval safety topics cannot be acknowledged as final policy.' },
      { status: 409 }
    );
  }

  const { data: quiz } = await admin
    .from('quizzes')
    .select('id, passing_score, questions')
    .eq('safety_resource_id', resource.id)
    .maybeSingle();

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const payload = parsed.data;

  if (payload.action === 'submit_quiz') {
    if (!quiz) {
      return NextResponse.json({ error: 'No quiz configured for this topic.' }, { status: 404 });
    }

    const { count: previousAttempts } = await admin
      .from('quiz_attempts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', session.userId)
      .eq('quiz_id', quiz.id);

    const result = gradeQuizSubmission({
      rawQuestions: quiz.questions,
      submittedAnswers: payload.answers,
      passingScore: Number(quiz.passing_score || 80),
      previousAttempts: previousAttempts ?? 0,
      maxAttempts: 5,
    });

    if (!result.allowed) {
      return NextResponse.json({ error: result.reason }, { status: 409 });
    }

    await admin.from('quiz_attempts').insert({
      user_id: session.userId,
      quiz_id: quiz.id,
      answers: payload.answers,
      score: result.score,
      passed: result.passed,
      attempt_number: result.attemptNumber,
    });

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'safety_quiz_submitted',
      entityType: 'quiz_attempts',
      entityId: quiz.id,
      metadata: { slug: resource.slug, score: result.score, passed: result.passed },
      ip,
    });

    return NextResponse.json({
      ok: true,
      score: result.score,
      passed: result.passed,
      passingScore: result.passingScore,
      attemptNumber: result.attemptNumber,
    });
  }

  const sigCheck = SIGNATURE_INPUT_SCHEMA.safeParse({
    signatureName: payload.signatureName,
    confirmedStatement: payload.confirmedStatement,
    signatureData: payload.signatureData ?? null,
  });
  if (!sigCheck.success) {
    return NextResponse.json(
      { error: sigCheck.error.issues[0]?.message || 'Valid signature is required.' },
      { status: 400 }
    );
  }

  if (quiz && sanitizeQuizForDriver(quiz.questions).length > 0) {
    const { data: attempts } = await admin
      .from('quiz_attempts')
      .select('passed')
      .eq('user_id', session.userId)
      .eq('quiz_id', quiz.id)
      .eq('passed', true)
      .limit(1);

    if (!attempts || attempts.length === 0) {
      return NextResponse.json(
        { error: 'Pass the safety knowledge check before submitting your acknowledgement.' },
        { status: 409 }
      );
    }
  }

  const exactStatement =
    resource.acknowledgement_statement?.trim() ||
    `I have reviewed and acknowledge ${resource.topic} (${resource.version_label}).`;

  const { data: ack, error } = await admin
    .from('acknowledgements')
    .insert({
      user_id: session.userId,
      object_type: 'safety_resource',
      object_id: resource.id,
      object_version: resource.version_label,
      exact_statement: exactStatement,
      signature_name: sigCheck.data.signatureName,
      signature_data: sigCheck.data.signatureData ?? null,
      source_metadata: { topic: resource.topic, slug: resource.slug },
      status: 'recorded',
    })
    .select('id, signature_name, signed_at')
    .single();

  if (error || !ack) {
    return NextResponse.json(
      { error: error?.message || 'Unable to record safety acknowledgement.' },
      { status: 500 }
    );
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'safety_resource_acknowledged',
    entityType: 'acknowledgements',
    entityId: ack.id,
    metadata: { safetyResourceId: resource.id, slug: resource.slug },
    ip,
  });

  return NextResponse.json({ ok: true, acknowledgement: ack });
}
