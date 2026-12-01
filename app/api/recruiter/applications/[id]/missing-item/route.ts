import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { generateSecureToken, hashToken } from '@/lib/security/tokens';
import { getRequestSiteUrl, hasSmtpConfig, isStaging } from '@/lib/env';
import { recordAuditEvent } from '@/lib/audit';
import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '@/lib/domain/rules';
import { renderAndSendTemplateEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';

const TERMINAL_NO_MISSING_ITEM_STATUSES = new Set<ApplicationStatus>([
  'hired',
  'rejected',
  'withdrawn',
  'archived',
]);

const STATUSES_TRANSITIONING_TO_ADDITIONAL_INFO = new Set<ApplicationStatus>([
  'new',
  'incomplete',
  'ready_for_review',
]);

const missingItemSchema = z.object({
  requestedItems: z
    .array(z.string().trim().min(2).max(200))
    .min(1, 'Select or enter at least one requested item.')
    .max(10),
  expiresInDays: z.coerce.number().int().min(1).max(30).default(14),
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

  const parsed = missingItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid missing-item request.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const { data: app } = await admin
    .from('applications')
    .select('id, reference_number, email, applicant_name, status')
    .eq('id', id)
    .maybeSingle();

  if (!app) {
    return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  }

  const fromStatus = app.status as ApplicationStatus;
  if (TERMINAL_NO_MISSING_ITEM_STATUSES.has(fromStatus)) {
    return NextResponse.json(
      {
        error: `Cannot request missing items for an application with status "${APPLICATION_STATUS_LABELS[fromStatus] || fromStatus}".`,
      },
      { status: 409 }
    );
  }

  const rawToken = generateSecureToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: tokenRow, error: tokenErr } = await admin
    .from('resume_tokens')
    .insert({
      application_id: id,
      token_hash: tokenHash,
      purpose: 'missing_item',
      requested_items: parsed.data.requestedItems,
      expires_at: expiresAt,
    })
    .select('id, expires_at')
    .single();

  if (tokenErr || !tokenRow) {
    return NextResponse.json(
      { error: tokenErr?.message || 'Unable to create missing-item token.' },
      { status: 500 }
    );
  }

  const shouldTransitionStatus = STATUSES_TRANSITIONING_TO_ADDITIONAL_INFO.has(fromStatus);
  const updatePayload: {
    has_missing_items: boolean;
    missing_items: string[];
    status?: ApplicationStatus;
  } = {
    has_missing_items: true,
    missing_items: parsed.data.requestedItems,
  };

  if (shouldTransitionStatus) {
    updatePayload.status = 'additional_info_required';
  }

  await admin.from('applications').update(updatePayload).eq('id', id);

  if (shouldTransitionStatus) {
    await admin.from('status_history').insert({
      application_id: id,
      from_status: fromStatus,
      to_status: 'additional_info_required',
      changed_by: session.userId,
      reason: `Requested additional information: ${parsed.data.requestedItems.join('; ')}`.slice(0, 500),
    });
  }

  const actionUrl = `${getRequestSiteUrl(request)}/apply/missing/${rawToken}`;

  // Audit log records generation metadata ONLY — NEVER store raw token or actionUrl!
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_generated_missing_item_link',
    entityType: 'resume_tokens',
    entityId: tokenRow.id,
    metadata: {
      applicationId: id,
      referenceNumber: app.reference_number,
      requestedItemsCount: parsed.data.requestedItems.length,
      expiresAt: tokenRow.expires_at,
      singleUse: true,
      stagingFallback: isStaging(),
    },
    ip,
  });

  let emailDelivered = false;
  let emailNotice = SMTP_NOT_CONFIGURED_REASON;
  if (app.email) {
    const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'missing_item')!;
    const mailRes = await renderAndSendTemplateEmail({
      eventKey: 'missing_item',
      to: app.email,
      recipientRef: id,
      fallbackSubject: tpl.defaultSubject,
      fallbackBody: tpl.defaultBody,
      variables: {
        reference_number: app.reference_number,
        requested_items: parsed.data.requestedItems.join('; '),
        action_url: hasSmtpConfig() ? actionUrl : '[DEFERRED_SMTP]',
      },
    });
    emailDelivered = mailRes.ok;
    emailNotice = mailRes.ok
      ? 'Missing-item link emailed to applicant.'
      : mailRes.error || SMTP_NOT_CONFIGURED_REASON;
  }

  return NextResponse.json({
    ok: true,
    // Deferred SMTP Rule 4: Let authorized recruiter generate & copy missing-item link ONLY in staging
    actionUrl: isStaging() ? actionUrl : undefined,
    expiresAt: tokenRow.expires_at,
    singleUse: true,
    emailDelivered,
    emailNotice,
  });
}
