import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminMeetingSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { getSiteUrl } from '@/lib/env';
import { validateTerminalIdsExist } from '@/lib/admin/terminals';
import { terminalApplies } from '@/lib/domain/terminals';

const reminderSchema = z.object({
  action: z.literal('send_reminders'),
  meetingId: z.string().uuid(),
});

async function saveMeeting(body: unknown, request: NextRequest, isCreate: boolean) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const parsed = adminMeetingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid safety meeting payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    title: d.title,
    agenda: d.agenda,
    materialsMarkdown: d.materialsMarkdown,
    acknowledgementStatement: d.acknowledgementStatement,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if (d.status === 'approved' && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may publish/approve Safety Meetings.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const termCheck = await validateTerminalIdsExist(admin, d.terminalIds);
  if (!termCheck.ok) {
    return NextResponse.json({ error: termCheck.error }, { status: 400 });
  }

  const payload = {
    title: d.title,
    scheduled_at: d.scheduledAt || null,
    audience: d.audience,
    delivery_mode: d.deliveryMode,
    agenda: d.agenda,
    materials_url: d.materialsUrl ?? null,
    materials_markdown: d.materialsMarkdown,
    attendance_method: d.attendanceMethod,
    acknowledgement_statement: d.acknowledgementStatement,
    due_date: d.dueDate || null,
    owner_id: session.userId,
    status: d.status,
    requires_quiz: d.requiresQuiz,
    terminal_ids: termCheck.terminalIds,
  };

  const query =
    !isCreate && d.id
      ? admin.from('safety_meetings').update(payload).eq('id', d.id).select('*').single()
      : admin.from('safety_meetings').insert(payload).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json({ error: error?.message || 'Unable to save safety meeting.' }, { status: 500 });
  }

  if (d.requiresQuiz && d.quizQuestions && d.quizQuestions.length > 0) {
    const { data: existingQuiz } = await admin
      .from('quizzes')
      .select('id')
      .eq('safety_meeting_id', saved.id)
      .maybeSingle();

    if (existingQuiz) {
      await admin
        .from('quizzes')
        .update({ title: d.quizTitle || 'Safety Meeting Verification', questions: d.quizQuestions })
        .eq('id', existingQuiz.id);
    } else {
      await admin.from('quizzes').insert({
        safety_meeting_id: saved.id,
        title: d.quizTitle || 'Safety Meeting Verification',
        passing_score: 80,
        questions: d.quizQuestions,
      });
    }
  }

  let assignedCount = 0;
  if (d.assignAllDrivers && saved.status === 'approved') {
    const { data: activeDrivers } = await admin
      .from('drivers')
      .select('id, terminal_id')
      .is('disabled_at', null);

    const savedTerminalIds = (saved.terminal_ids as string[] | null) ?? termCheck.terminalIds;
    const attendanceRows = (activeDrivers ?? [])
      .filter((dr) => terminalApplies(savedTerminalIds, dr.terminal_id))
      .map((dr) => ({
        meeting_id: saved.id,
        driver_id: dr.id,
        state: 'assigned',
      }));

    if (attendanceRows.length > 0) {
      await admin
        .from('meeting_attendance')
        .upsert(attendanceRows, { onConflict: 'meeting_id,driver_id', ignoreDuplicates: true });
      assignedCount = attendanceRows.length;
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_safety_meeting_created' : 'admin_safety_meeting_updated',
    entityType: 'safety_meetings',
    entityId: saved.id,
    metadata: {
      status: saved.status,
      deliveryMode: saved.delivery_mode,
      assignedCount,
      terminalIds: termCheck.terminalIds,
    },
    ip,
  });

  return NextResponse.json({ ok: true, meeting: saved, assignedCount });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const rem = reminderSchema.safeParse(body);
  if (rem.success) {
    const guard = await requireApiRole(['admin'], { requireMfa: true });
    if (!guard.ok) return guard.response;
    const { session } = guard;

    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
    }

    const { data: meeting } = await admin
      .from('safety_meetings')
      .select('id, title, scheduled_at, delivery_mode, due_date, status, terminal_ids')
      .eq('id', rem.data.meetingId)
      .maybeSingle();

    if (!meeting || meeting.status !== 'approved') {
      return NextResponse.json({ error: 'Approved safety meeting not found.' }, { status: 404 });
    }

    const meetingTerminalIds = (meeting.terminal_ids as string[] | null) ?? [];

    const { data: pendingRows } = await admin
      .from('meeting_attendance')
      .select('id, driver_id, drivers(terminal_id, profiles(email, account_status))')
      .eq('meeting_id', meeting.id)
      .in('state', ['assigned', 'viewed', 'overdue']);

    const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'safety_meeting')!;
    const portalUrl = `${getSiteUrl()}/portal/meetings`;
    let processed = 0;

    for (const row of pendingRows ?? []) {
      const drRaw = row.drivers as unknown as
        | { terminal_id?: string | null; profiles?: { email?: string; account_status?: string } }
        | Array<{ terminal_id?: string | null; profiles?: { email?: string; account_status?: string } }>
        | null;
      const dr = Array.isArray(drRaw) ? drRaw[0] : drRaw;
      if (!terminalApplies(meetingTerminalIds, dr?.terminal_id)) continue;
      const pRaw = dr?.profiles as unknown as
        | { email?: string; account_status?: string }
        | Array<{ email?: string; account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      if (!prof?.email || prof.account_status !== 'active') continue;

      await renderAndSendTemplateEmail({
        eventKey: 'safety_meeting',
        to: prof.email,
        recipientRef: row.driver_id,
        fallbackSubject: tpl.defaultSubject,
        fallbackBody: tpl.defaultBody,
        variables: {
          meeting_title: meeting.title,
          scheduled_date: meeting.scheduled_at ? meeting.scheduled_at.slice(0, 10) : 'Self-paced',
          delivery_mode: meeting.delivery_mode,
          due_date: meeting.due_date ? meeting.due_date.slice(0, 10) : 'Promptly',
          portal_url: portalUrl,
        },
      });

      await admin
        .from('meeting_attendance')
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq('id', row.id);

      processed += 1;
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_safety_meeting_reminders_triggered',
      entityType: 'safety_meetings',
      entityId: meeting.id,
      metadata: { recipientsProcessed: processed },
      ip,
    });

    return NextResponse.json({ ok: true, recipientsProcessed: processed });
  }

  return saveMeeting(body, request, true);
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }
  return saveMeeting(body, request, false);
}
