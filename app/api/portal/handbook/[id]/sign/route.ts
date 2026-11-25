import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { SIGNATURE_INPUT_SCHEMA } from '@/lib/portal/academy';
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

  const { data: handbook } = await admin
    .from('handbook_versions')
    .select('id, version_label, title, approval_state, acknowledgement_statement')
    .eq('id', id)
    .maybeSingle();

  if (!handbook) {
    return NextResponse.json({ error: 'Handbook version not found.' }, { status: 404 });
  }

  if (handbook.approval_state !== 'approved') {
    return NextResponse.json(
      {
        error:
          'Draft / Pending Approval handbook versions cannot be electronically signed or treated as final policy.',
      },
      { status: 409 }
    );
  }

  if (session.role !== 'driver') {
    return NextResponse.json(
      { error: 'Staff preview mode cannot sign driver handbook acknowledgements.' },
      { status: 403 }
    );
  }

  const exactStatement =
    handbook.acknowledgement_statement?.trim() ||
    `I acknowledge receipt and review of ${handbook.title} (${handbook.version_label}).`;

  const { data: ack, error } = await admin
    .from('acknowledgements')
    .insert({
      user_id: session.userId,
      object_type: 'handbook_version',
      object_id: handbook.id,
      object_version: handbook.version_label,
      exact_statement: exactStatement,
      signature_name: parsed.data.signatureName,
      signature_data: parsed.data.signatureData ?? null,
      source_metadata: { handbookTitle: handbook.title },
      status: 'recorded',
    })
    .select('id, signature_name, signed_at, object_version')
    .single();

  if (error || !ack) {
    return NextResponse.json(
      { error: error?.message || 'Unable to record handbook signature.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'handbook_acknowledged',
    entityType: 'acknowledgements',
    entityId: ack.id,
    metadata: { handbookId: handbook.id, version: handbook.version_label },
    ip,
  });

  return NextResponse.json({
    ok: true,
    acknowledgement: ack,
    message: 'Handbook acknowledgement recorded. Official PDF download is now unlocked.',
  });
}
