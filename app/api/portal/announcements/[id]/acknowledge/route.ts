import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { SIGNATURE_INPUT_SCHEMA } from '@/lib/portal/academy';
import { ensureDriverRecord } from '@/lib/portal/data';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';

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

  if (session.role !== 'driver') {
    return NextResponse.json(
      { error: 'Staff preview mode cannot submit driver announcement acknowledgements.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = SIGNATURE_INPUT_SCHEMA.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Valid signature is required.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: announcement } = await admin
    .from('announcements')
    .select('id, title, version, status, publish_at, expire_at, acknowledgement_statement, terminal_ids')
    .eq('id', id)
    .maybeSingle();

  if (!announcement || announcement.status !== 'approved') {
    return NextResponse.json({ error: 'Published announcement not found.' }, { status: 404 });
  }

  const driverRecord = await ensureDriverRecord(session);
  if (
    !terminalApplies(announcement.terminal_ids as string[] | null, driverRecord?.terminal_id)
  ) {
    return NextResponse.json({ error: 'Published announcement not found.' }, { status: 404 });
  }

  const nowIso = new Date().toISOString();
  if (announcement.publish_at && announcement.publish_at > nowIso) {
    return NextResponse.json({ error: 'This announcement is not published yet.' }, { status: 403 });
  }
  if (announcement.expire_at && announcement.expire_at <= nowIso) {
    return NextResponse.json({ error: 'This announcement has expired.' }, { status: 410 });
  }

  const exactStatement =
    announcement.acknowledgement_statement?.trim() ||
    `I acknowledge receipt and review of announcement: ${announcement.title} (v${announcement.version}).`;

  const { data: ack, error } = await admin
    .from('acknowledgements')
    .insert({
      user_id: session.userId,
      object_type: 'announcement',
      object_id: announcement.id,
      object_version: String(announcement.version),
      exact_statement: exactStatement,
      signature_name: parsed.data.signatureName,
      signature_data: parsed.data.signatureData ?? null,
      source_metadata: { title: announcement.title },
      status: 'recorded',
    })
    .select('id, signed_at')
    .single();

  if (error || !ack) {
    return NextResponse.json(
      { error: error?.message || 'Unable to record acknowledgement.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'announcement_acknowledged',
    entityType: 'acknowledgements',
    entityId: ack.id,
    metadata: { announcementId: announcement.id, version: announcement.version },
    ip,
  });

  return NextResponse.json({ ok: true, acknowledgementId: ack.id, signedAt: ack.signed_at });
}
