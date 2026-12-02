import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canMakeHiringDecision, isMfaRequiredForRole } from '@/lib/domain/rules';
import {
  gradeQuizSubmission,
  sanitizeQuizForDriver,
  SIGNATURE_INPUT_SCHEMA,
} from '@/lib/portal/academy';
import { ensureDriverRecord } from '@/lib/portal/data';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';

const driverMeetingActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('view') }),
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

const rosterPatchSchema = z
  .object({
    driverId: z.string().uuid(),
    state: z.enum([
      'assigned',
      'viewed',
      'attended',
      'acknowledged',
      'overdue',
      'excused',
      'not_applicable',
    ]),
    excusedReason: z.string().trim().max(400).optional().default(''),
  })
  .strict();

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

  const parsed = driverMeetingActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid safety meeting action.' },
      { status: 400 }
    );
  }

  const driverRecord = await ensureDriverRecord(session);
  if (!driverRecord) {
    return NextResponse.json(
      { error: 'Staff preview mode cannot record driver meeting actions.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: meeting } = await admin
    .from('safety_meetings')
    .select('id, title, status, requires_quiz, acknowledgement_statement, terminal_ids')
    .eq('id', id)
    .maybeSingle();

  if (!meeting) {
    return NextResponse.json({ error: 'Safety meeting not found.' }, { status: 404 });
  }

  if (
    session.role === 'driver' &&
    !terminalApplies(meeting.terminal_ids as string[] | null, driverRecord.terminal_id)
  ) {
    return NextResponse.json({ error: 'Safety meeting not found.' }, { status: 404 });
  }

  if (meeting.status !== 'approved') {
    return NextResponse.json(
      { error: 'Draft / Pending Approval meetings cannot be acknowledged.' },
      { status: 409 }
    );
  }

  const { data: existingAttendance } = await admin
    .from('meeting_attendance')
    .select('id, state, viewed_at, attended_at, acknowledged_at')
    .eq('meeting_id', meeting.id)
    .eq('driver_id', driverRecord.id)
    .maybeSingle();

  const { data: quiz } = await admin
    .from('quizzes')
    .select('id, passing_score, questions')
    .eq('safety_meeting_id', meeting.id)
    .maybeSingle();

  const nowIso = new Date().toISOString();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const payload = parsed.data;

  if (payload.action === 'view') {
    const keepHigherState =
      existingAttendance?.state === 'attended' ||
      existingAttendance?.state === 'acknowledged' ||
      existingAttendance?.state === 'excused' ||
      existingAttendance?.state === 'not_applicable';

    await admin.from('meeting_attendance').upsert(
      {
        meeting_id: meeting.id,
        driver_id: driverRecord.id,
        state: keepHigherState ? existingAttendance.state : 'viewed',
        viewed_at: existingAttendance?.viewed_at || nowIso,
      },
      { onConflict: 'meeting_id,driver_id' }
    );

    return NextResponse.json({ ok: true, state: keepHigherState ? existingAttendance?.state : 'viewed' });
  }

  if (payload.action === 'submit_quiz') {
    if (!quiz) {
      return NextResponse.json({ error: 'No quiz configured for this safety meeting.' }, { status: 404 });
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
      action: 'safety_meeting_quiz_submitted',
      entityType: 'quiz_attempts',
      entityId: quiz.id,
      metadata: { meetingId: meeting.id, score: result.score, passed: result.passed },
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

  // acknowledge action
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

  const hasQuestions = Boolean(quiz && sanitizeQuizForDriver(quiz.questions).length > 0);
  if (meeting.requires_quiz && hasQuestions && quiz) {
    const { data: passedAttempt } = await admin
      .from('quiz_attempts')
      .select('id')
      .eq('user_id', session.userId)
      .eq('quiz_id', quiz.id)
      .eq('passed', true)
      .limit(1);

    if (!passedAttempt || passedAttempt.length === 0) {
      return NextResponse.json(
        { error: 'Pass the required safety meeting quiz before signing acknowledgement.' },
        { status: 409 }
      );
    }
  }

  const exactStatement =
    meeting.acknowledgement_statement?.trim() ||
    `I confirm I reviewed the materials for safety meeting: ${meeting.title}.`;

  const { data: ack, error: ackError } = await admin
    .from('acknowledgements')
    .insert({
      user_id: session.userId,
      object_type: 'safety_meeting',
      object_id: meeting.id,
      object_version: '1',
      exact_statement: exactStatement,
      signature_name: sigCheck.data.signatureName,
      signature_data: sigCheck.data.signatureData ?? null,
      source_metadata: { title: meeting.title },
      status: 'recorded',
    })
    .select('id, signed_at')
    .single();

  if (ackError || !ack) {
    return NextResponse.json(
      { error: ackError?.message || 'Unable to record meeting acknowledgement.' },
      { status: 500 }
    );
  }

  await admin.from('meeting_attendance').upsert(
    {
      meeting_id: meeting.id,
      driver_id: driverRecord.id,
      state: 'acknowledged',
      viewed_at: existingAttendance?.viewed_at || nowIso,
      acknowledged_at: nowIso,
    },
    { onConflict: 'meeting_id,driver_id' }
  );

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'safety_meeting_acknowledged',
    entityType: 'acknowledgements',
    entityId: ack.id,
    metadata: { meetingId: meeting.id },
    ip,
  });

  return NextResponse.json({
    ok: true,
    acknowledgementId: ack.id,
    signedAt: ack.signed_at,
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await context.params;

  const allowedRosterManager = canMakeHiringDecision({
    role: session.role,
    accountStatus: session.accountStatus,
    authorizedManagement: session.authorizedManagement,
    expiresAt: session.expiresAt,
  });

  if (!allowedRosterManager) {
    return NextResponse.json(
      { error: 'Only authorized management or administrators may update meeting attendance rosters.' },
      { status: 403 }
    );
  }

  if ((isMfaRequiredForRole(session.role) || session.mfaEnrolled) && session.aal !== 'aal2') {
    return NextResponse.json(
      { error: 'Multi-factor authentication (AAL2) is required to update meeting rosters.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = rosterPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid roster payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const nowIso = new Date().toISOString();
  const { error } = await admin.from('meeting_attendance').upsert(
    {
      meeting_id: id,
      driver_id: parsed.data.driverId,
      state: parsed.data.state,
      attended_at: parsed.data.state === 'attended' ? nowIso : null,
      attended_marked_by: parsed.data.state === 'attended' ? session.userId : null,
      excused_reason: parsed.data.state === 'excused' ? parsed.data.excusedReason || 'Excused by management' : null,
    },
    { onConflict: 'meeting_id,driver_id' }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'safety_meeting_roster_updated',
    entityType: 'meeting_attendance',
    entityId: id,
    metadata: {
      driverId: parsed.data.driverId,
      state: parsed.data.state,
    },
    ip,
  });

  return NextResponse.json({ ok: true, message: 'Meeting attendance updated.' });
}
