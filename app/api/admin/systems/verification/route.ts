import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canMakeHiringDecision } from '@/lib/domain/rules';
import {
  mapSystemLessonProgressRow,
  mapSystemLessonRow,
} from '@/lib/portal/system-lessons';
import { nextStatusAfterEvent } from '@/lib/domain/system-lessons';
import { recordAuditEvent } from '@/lib/audit';

const verificationActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('verify'),
    progressId: z.string().uuid(),
    notes: z
      .string()
      .trim()
      .min(3, 'Enter a short note confirming what was verified.')
      .max(500),
  }),
  z.object({
    action: z.literal('not_yet'),
    progressId: z.string().uuid(),
    notes: z
      .string()
      .trim()
      .min(3, 'Enter a short note explaining what the driver still needs.')
      .max(500),
  }),
  z.object({
    action: z.literal('confirm_vendor_evidence'),
    progressId: z.string().uuid(),
    notes: z.string().trim().max(500).optional().default(''),
  }),
  z.object({
    action: z.literal('reset'),
    progressId: z.string().uuid(),
    reason: z
      .string()
      .trim()
      .min(5, 'Enter an audit reason (at least 5 characters) to reset this lesson.')
      .max(500),
  }),
]);

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (
    !canMakeHiringDecision({
      role: session.role,
      accountStatus: session.accountStatus,
      authorizedManagement: session.authorizedManagement,
      expiresAt: session.expiresAt,
    })
  ) {
    return NextResponse.json(
      { error: 'Only authorized management administrators may verify or reset system lessons.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = verificationActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid verification action payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const payload = parsed.data;
  const { data: progRow } = await admin
    .from('system_lesson_progress')
    .select('*')
    .eq('id', payload.progressId)
    .maybeSingle();

  if (!progRow) {
    return NextResponse.json(
      { error: 'Driver system lesson progress record not found.' },
      { status: 404 }
    );
  }

  const progress = mapSystemLessonProgressRow(progRow as Record<string, unknown>);

  const { data: lessonRow } = await admin
    .from('system_lessons')
    .select('*')
    .eq('id', progress.system_lesson_id)
    .maybeSingle();

  if (!lessonRow) {
    return NextResponse.json({ error: 'System lesson not found.' }, { status: 404 });
  }

  const lesson = mapSystemLessonRow(lessonRow as Record<string, unknown>);

  const eventInput =
    payload.action === 'verify'
      ? {
          type: 'practical_verified' as const,
          verifiedBy: session.userId,
          notes: payload.notes,
        }
      : payload.action === 'not_yet'
        ? {
            type: 'practical_rejected' as const,
            notes: payload.notes,
          }
        : payload.action === 'confirm_vendor_evidence'
          ? {
              type: 'vendor_evidence_confirmed' as const,
              verifiedBy: session.userId,
              notes: payload.notes || 'Vendor completion evidence confirmed by management',
            }
          : {
              type: 'reset' as const,
              resetReason: payload.reason,
            };

  const transition = nextStatusAfterEvent(lesson, progress, eventInput);
  if (!transition.allowed) {
    return NextResponse.json(
      { error: transition.reason || 'Action not allowed for current lesson status.' },
      { status: 409 }
    );
  }

  const { data: updated, error: updateErr } = await admin
    .from('system_lesson_progress')
    .update({
      status: transition.nextProgress.status,
      links_opened: transition.nextProgress.links_opened,
      content_reviewed_at: transition.nextProgress.content_reviewed_at,
      driver_confirmed_access_at: transition.nextProgress.driver_confirmed_access_at,
      quiz_attempts_used: transition.nextProgress.quiz_attempts_used,
      quiz_passed_at: transition.nextProgress.quiz_passed_at,
      vendor_evidence_confirmed_at: transition.nextProgress.vendor_evidence_confirmed_at,
      practical_verified_by: transition.nextProgress.practical_verified_by,
      practical_verified_at: transition.nextProgress.practical_verified_at,
      practical_notes: transition.nextProgress.practical_notes ?? '',
      completed_at: transition.nextProgress.completed_at,
      expires_at: transition.nextProgress.expires_at,
      reset_reason: transition.nextProgress.reset_reason,
    })
    .eq('id', payload.progressId)
    .select('*')
    .single();

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const auditAction =
    payload.action === 'verify'
      ? 'system_lesson_practical_verified'
      : payload.action === 'not_yet'
        ? 'system_lesson_practical_rejected'
        : payload.action === 'confirm_vendor_evidence'
          ? 'system_lesson_vendor_evidence_confirmed'
          : 'system_lesson_reset';

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: auditAction,
    entityType: 'system_lesson_progress',
    entityId: payload.progressId,
    reason: payload.action === 'reset' ? payload.reason : undefined,
    metadata: {
      driverId: progress.driver_id,
      systemLessonId: lesson.id,
      lessonVersion: progress.lesson_version,
      nextStatus: transition.status,
      hasNotes:
        payload.action === 'reset'
          ? Boolean(payload.reason)
          : Boolean(payload.notes),
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    status: transition.status,
    progress: updated ?? transition.nextProgress,
  });
}
