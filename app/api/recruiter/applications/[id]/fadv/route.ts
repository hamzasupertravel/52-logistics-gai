import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { assertNoProhibitedPayloadKeys } from '@/lib/recruiting/validation';

const FADV_HANDOFF_STATUSES = [
  'not_started',
  'ready_to_invite',
  'invitation_sent',
  'candidate_completing',
  'screening_complete_review',
  'closed',
] as const;

const fadvUpdateSchema = z.object({
  handoffStatus: z.enum(FADV_HANDOFF_STATUSES),
  externalCaseId: z.string().trim().max(120).nullable().optional(),
  invitedAt: z.string().trim().max(40).nullable().optional(),
  completedAt: z.string().trim().max(40).nullable().optional(),
  fedexApprovalConfirmedAt: z.string().trim().max(40).nullable().optional(),
  lastCheckAt: z.string().trim().max(40).nullable().optional(),
  nextCheckDate: z.string().trim().max(20).nullable().optional(),
  checklist: z
    .object({
      applicationReviewed: z.boolean().default(false),
      qualificationFlagsChecked: z.boolean().default(false),
      readyNoticeSent: z.boolean().default(false),
      fadvPortalInvitationSentManually: z.boolean().default(false),
      candidateReminderSentIfNeeded: z.boolean().default(false),
      screeningCompleteConfirmedInFadv: z.boolean().default(false),
      managementReviewRecorded: z.boolean().default(false),
    })
    .default({
      applicationReviewed: false,
      qualificationFlagsChecked: false,
      readyNoticeSent: false,
      fadvPortalInvitationSentManually: false,
      candidateReminderSentIfNeeded: false,
      screeningCompleteConfirmedInFadv: false,
      managementReviewRecorded: false,
    }),
  notes: z.string().trim().max(2000).default(''),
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

  if (assertNoProhibitedPayloadKeys(body).length > 0) {
    return NextResponse.json(
      { error: 'Prohibited MVR, Clearinghouse, DL, or screening result fields are blocked.' },
      { status: 400 }
    );
  }

  const parsed = fadvUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid First Advantage handoff fields.' },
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

  const d = parsed.data;
  const toIsoOrNull = (val?: string | null) => {
    if (!val) return null;
    const dt = new Date(val);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  };

  const payload = {
    application_id: id,
    handoff_status: d.handoffStatus,
    recruiter_id: session.userId,
    external_case_id: d.externalCaseId || null,
    invited_at: toIsoOrNull(d.invitedAt),
    completed_at: toIsoOrNull(d.completedAt),
    fedex_approval_confirmed_at: toIsoOrNull(d.fedexApprovalConfirmedAt),
    last_check_at: toIsoOrNull(d.lastCheckAt),
    next_check_date: d.nextCheckDate && /^\d{4}-\d{2}-\d{2}$/.test(d.nextCheckDate) ? d.nextCheckDate : null,
    checklist: d.checklist,
    notes: d.notes,
  };

  const { data: saved, error } = await admin
    .from('fadv_handoffs')
    .upsert(payload, { onConflict: 'application_id' })
    .select('*')
    .single();

  if (error || !saved) {
    return NextResponse.json(
      { error: error?.message || 'Unable to update First Advantage handoff.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_updated_fadv_handoff',
    entityType: 'fadv_handoffs',
    entityId: saved.id,
    metadata: {
      applicationId: id,
      referenceNumber: app.reference_number,
      handoffStatus: d.handoffStatus,
      hasExternalCaseId: Boolean(d.externalCaseId),
      hasCompletedAt: Boolean(payload.completed_at),
      hasFedexApprovalConfirmedAt: Boolean(payload.fedex_approval_confirmed_at),
    },
    ip,
  });

  return NextResponse.json({ ok: true, handoff: saved });
}
