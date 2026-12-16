import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  APPLICATION_STATUS_LABELS,
  canTransitionApplicationStatus,
  isManagementOnlyStatus,
  type ApplicationStatus,
} from '@/lib/domain/rules';
import { isValidApplicationStatus } from '@/lib/recruiting/validation';
import { recordAuditEvent } from '@/lib/audit';

const statusUpdateSchema = z.object({
  toStatus: z
    .string()
    .refine((val): val is ApplicationStatus => isValidApplicationStatus(val), {
      message: 'Unsupported application status.',
    }),
  reason: z.string().trim().max(500).default(''),
});

export async function PATCH(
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

  const parsed = statusUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid status update payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const { data: app } = await admin
    .from('applications')
    .select('id, reference_number, status')
    .eq('id', id)
    .maybeSingle();

  if (!app) {
    return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  }

  const fromStatus = app.status as ApplicationStatus;
  const { toStatus, reason } = parsed.data;

  const transitionCheck = canTransitionApplicationStatus(
    {
      role: session.role,
      accountStatus: session.accountStatus,
      authorizedManagement: session.authorizedManagement,
      expiresAt: session.expiresAt,
    },
    fromStatus,
    toStatus
  );

  if (!transitionCheck.allowed) {
    return NextResponse.json(
      { error: transitionCheck.reason || 'Status transition forbidden.' },
      { status: 403 }
    );
  }

  const isFadvPackageSkipOverride =
    fromStatus === 'ready_to_invite_fadv' && toStatus === 'fadv_invitation_sent';

  if ((isManagementOnlyStatus(toStatus) || isFadvPackageSkipOverride) && reason.length < 3) {
    return NextResponse.json(
      {
        error: isFadvPackageSkipOverride
          ? 'Enter a brief management override reason before marking First Advantage Initiated without preparing a package first.'
          : 'Enter a brief management reason when recording this hiring decision.',
      },
      { status: 400 }
    );
  }

  const { error: updateErr } = await admin
    .from('applications')
    .update({ status: toStatus })
    .eq('id', id);

  if (updateErr) {
    return NextResponse.json(
      { error: updateErr.message || 'Unable to update application status.' },
      { status: 500 }
    );
  }

  const toLabel = APPLICATION_STATUS_LABELS[toStatus];
  const fromLabel = APPLICATION_STATUS_LABELS[fromStatus] || fromStatus;

  await admin.from('status_history').insert({
    application_id: id,
    from_status: fromStatus,
    to_status: toStatus,
    changed_by: session.userId,
    reason: reason || `Status updated from ${fromLabel} to ${toLabel}.`,
  });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_changed_application_status',
    entityType: 'applications',
    entityId: id,
    reason: reason || undefined,
    metadata: {
      referenceNumber: app.reference_number,
      fromStatus,
      toStatus,
      toLabel,
      fadvPackageOverride: isFadvPackageSkipOverride || undefined,
      portalAccountAutoCreated: false,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    status: toStatus,
    label: toLabel,
    fromStatus,
    fromLabel,
    portalAccountNotice:
      toStatus === 'hired'
        ? `Marked ${APPLICATION_STATUS_LABELS.hired}. Driver Portal access is NOT automatically provisioned; an authorized administrator must issue a portal invitation separately.`
        : undefined,
  });
}
