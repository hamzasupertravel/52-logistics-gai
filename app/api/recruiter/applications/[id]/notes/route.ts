import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { assertNoProhibitedPayloadKeys } from '@/lib/recruiting/validation';

const noteSchema = z.object({
  noteBody: z.string().trim().min(2, 'Enter a note before saving.').max(2000),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (assertNoProhibitedPayloadKeys(body).length > 0) {
    return NextResponse.json(
      { error: 'Prohibited identity or screening fields cannot be saved in notes.' },
      { status: 400 }
    );
  }

  const parsed = noteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid note content.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const { data: app } = await admin
    .from('applications')
    .select('id, reference_number')
    .eq('id', id)
    .maybeSingle();

  if (!app) {
    return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  }

  const { data: note, error } = await admin
    .from('application_notes')
    .insert({
      application_id: id,
      author_id: session.userId,
      note_body: parsed.data.noteBody,
    })
    .select('id, note_body, created_at')
    .single();

  if (error || !note) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save internal note.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_added_internal_note',
    entityType: 'application_notes',
    entityId: note.id,
    metadata: {
      applicationId: id,
      referenceNumber: app.reference_number,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    note: {
      ...note,
      authorName: session.fullName || session.email,
      authorRole: session.role,
    },
  });
}
