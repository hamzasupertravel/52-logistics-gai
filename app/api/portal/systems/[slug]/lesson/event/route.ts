import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  ensureDriverRecord,
  getDriverReleaseStatus,
  type PortalSystemResource,
} from '@/lib/portal/data';
import {
  ensureCurrentLessonVersionProgress,
  mapSystemLessonRow,
} from '@/lib/portal/system-lessons';
import { lessonVisibleToDriver, nextStatusAfterEvent } from '@/lib/domain/system-lessons';
import { recordAuditEvent } from '@/lib/audit';

const lessonEventSchema = z
  .object({
    event: z.enum(['opened', 'content_reviewed', 'driver_confirmed_access']),
    linkSlug: z
      .string()
      .trim()
      .max(80)
      .regex(/^[a-z0-9_-]+$/i, 'Invalid link identifier.')
      .optional(),
    acknowledged: z.boolean().optional(),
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
      { error: 'Staff preview mode cannot mutate driver lesson progress.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = lessonEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid lesson event payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { slug } = await context.params;
  const [{ data: sysRow }, driverRecord, driverReleaseStatus] = await Promise.all([
    admin
      .from('system_resources')
      .select(
        'id, slug, name, is_restricted, owner_approved, terminal_ids'
      )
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

  // Drivers may only post events for lessons that have been assigned to them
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

  const transition = nextStatusAfterEvent(lesson, currentProgress, {
    type: parsed.data.event,
    linkSlug: parsed.data.linkSlug,
    acknowledged: parsed.data.acknowledged,
  });

  if (!transition.allowed) {
    return NextResponse.json(
      { error: transition.reason || 'Event not allowed in current lesson state.' },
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
      completed_at: transition.nextProgress.completed_at,
      expires_at: transition.nextProgress.expires_at,
    })
    .eq('driver_id', session.userId)
    .eq('system_lesson_id', lesson.id)
    .eq('lesson_version', lesson.version_number)
    .select('*')
    .single();

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: `system_lesson_${parsed.data.event}`,
    entityType: 'system_lesson_progress',
    entityId: updated?.id ?? currentProgress.id ?? lesson.id,
    metadata: {
      slug: system.slug,
      lessonVersion: lesson.version_number,
      status: transition.status,
      linkSlug: parsed.data.linkSlug ?? null,
    },
    ip,
  });

  if (
    lesson.completion_evidence === 'acknowledgement_and_practical' &&
    parsed.data.event === 'driver_confirmed_access' &&
    parsed.data.acknowledged !== false
  ) {
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'system_lesson_acknowledged',
      entityType: 'system_lessons',
      entityId: lesson.id,
      metadata: {
        slug: system.slug,
        lessonVersion: lesson.version_number,
      },
      ip,
    });
  }

  return NextResponse.json({
    ok: true,
    status: transition.status,
    progress: updated ?? transition.nextProgress,
  });
}
