import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { assertNoForbiddenLocations } from '@/lib/domain/rules';
import { recordAuditEvent } from '@/lib/audit';

const updateSchema = z.object({
  eventKey: z.string().min(2).max(64),
  subject: z.string().trim().min(3, 'Subject is required.').max(200),
  bodyMarkdown: z.string().trim().min(10, 'Template body is required.').max(4000),
  isActive: z.boolean(),
});

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid template update.' },
      { status: 400 }
    );
  }

  try {
    assertNoForbiddenLocations(parsed.data.subject, 'Email subject');
    assertNoForbiddenLocations(parsed.data.bodyMarkdown, 'Email body');
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Forbidden location detected.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Supabase admin client unavailable.' }, { status: 503 });
  }

  const { data: updated, error } = await admin
    .from('email_templates')
    .upsert(
      {
        event_key: parsed.data.eventKey,
        subject: parsed.data.subject,
        body_markdown: parsed.data.bodyMarkdown,
        is_active: parsed.data.isActive,
        updated_by: session.userId,
      },
      { onConflict: 'event_key' }
    )
    .select('id, event_key, subject, body_markdown, is_active, owner_approved, updated_at')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save email template.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'email_template_updated',
    entityType: 'email_templates',
    entityId: updated.id,
    metadata: { eventKey: updated.event_key, isActive: updated.is_active },
    ip,
  });

  return NextResponse.json({ ok: true, template: updated });
}
