import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';

const flexApproveSchema = z.object({
  approved: z.boolean().default(true),
  reason: z.string().trim().max(500).default(''),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (session.role !== 'admin' && !session.authorizedManagement) {
    return NextResponse.json(
      {
        error:
          'Only an Administrator or Authorized Management representative may approve or revoke Flex Driver pool eligibility.',
      },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = flexApproveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid approval payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const { data: app, error: fetchErr } = await admin
    .from('applications')
    .select('id, reference_number, status, submitted_at, is_flex, flex_approved_at')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }
  if (!app) {
    return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  }
  if (!app.is_flex) {
    return NextResponse.json(
      { error: 'This application is not a Flex Driver Program submission.' },
      { status: 400 }
    );
  }
  if (app.status === 'incomplete' || !app.submitted_at) {
    return NextResponse.json(
      { error: 'Only submitted applications can be approved for the Flex Driver Pool. Drafts are excluded.' },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const updatePayload = parsed.data.approved
    ? { flex_approved_at: nowIso, flex_approved_by: session.userId }
    : { flex_approved_at: null, flex_approved_by: null };

  const { error: updateErr } = await admin
    .from('applications')
    .update(updatePayload)
    .eq('id', id);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: parsed.data.approved ? 'recruiter_flex_driver_approved' : 'recruiter_flex_driver_revoked',
    entityType: 'applications',
    entityId: id,
    reason: parsed.data.reason || undefined,
    metadata: {
      referenceNumber: app.reference_number,
      approved: parsed.data.approved,
      flexApprovedAt: updatePayload.flex_approved_at,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    flexApprovedAt: updatePayload.flex_approved_at,
  });
}
