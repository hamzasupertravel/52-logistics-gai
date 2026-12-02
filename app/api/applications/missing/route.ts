import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken } from '@/lib/security/tokens';
import { getRequestSiteUrl } from '@/lib/env';
import { recordAuditEvent } from '@/lib/audit';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { assertNoProhibitedPayloadKeys } from '@/lib/recruiting/validation';
import { checkApplicationRequiredDocuments } from '@/lib/recruiting/config';
import { APPLICATION_STATUSES, type ApplicationStatus } from '@/lib/domain/rules';

const TERMINAL_NO_MISSING_ITEM_STATUSES = new Set<ApplicationStatus>([
  'hired',
  'rejected',
  'withdrawn',
  'archived',
]);

const missingResponseSchema = z.object({
  token: z.string().min(32),
  applicantNote: z.string().trim().max(2000).default(''),
  confirmItemsAddressed: z.literal(true, {
    message: 'Check the confirmation box before submitting your requested items.',
  }),
});

export async function POST(request: NextRequest) {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Application service unavailable.' }, { status: 503 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { data: allowed } = await admin.rpc('check_rate_limit', {
      p_key: `app_missing:${ip}`,
      p_max: 20,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json({ error: 'Too many requests.' }, { status: 429 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const prohibited = assertNoProhibitedPayloadKeys(body);
    if (prohibited.length > 0) {
      return NextResponse.json(
        { error: 'Prohibited identity or screening fields cannot be submitted here.' },
        { status: 400 }
      );
    }

    const parsed = missingResponseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Check your entries before submitting.' },
        { status: 400 }
      );
    }

    const tokenHash = hashToken(parsed.data.token);
    const { data: tokenRow } = await admin
      .from('resume_tokens')
      .select('id, application_id, requested_items, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('purpose', 'missing_item')
      .maybeSingle();

    if (
      !tokenRow ||
      tokenRow.revoked_at ||
      new Date(tokenRow.expires_at).getTime() <= Date.now()
    ) {
      return NextResponse.json(
        { error: 'This missing-item link is expired, invalid, or already completed.' },
        { status: 401 }
      );
    }

    const { data: app } = await admin
      .from('applications')
      .select('id, reference_number, applicant_name, status, answers, job_id')
      .eq('id', tokenRow.application_id)
      .maybeSingle();

    if (!app) {
      return NextResponse.json({ error: 'Application record not found.' }, { status: 404 });
    }

    const currentStatus = app.status as ApplicationStatus;
    if (TERMINAL_NO_MISSING_ITEM_STATUSES.has(currentStatus)) {
      return NextResponse.json(
        {
          error:
            'This application has already reached a final status and can no longer be updated.',
        },
        { status: 409 }
      );
    }

    const docCheck = await checkApplicationRequiredDocuments(admin, app.id);
    if (!docCheck.ok) {
      return NextResponse.json(
        {
          error: docCheck.message,
          field: docCheck.missingKinds[0],
          missingDocuments: docCheck.missingLabels,
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const existingAnswers = (app.answers as Record<string, unknown>) || {};
    const updatedAnswers = {
      ...existingAnswers,
      missingItemSubmittedAt: nowIso,
      missingItemApplicantNote: parsed.data.applicantNote,
    };

    const updatePayload: {
      answers: Record<string, unknown>;
      has_missing_items: boolean;
      status?: ApplicationStatus;
    } = {
      answers: updatedAnswers,
      has_missing_items: false,
    };

    let restoredStatus: ApplicationStatus | null = null;
    if (currentStatus === 'additional_info_required') {
      const { data: priorTransition } = await admin
        .from('status_history')
        .select('from_status')
        .eq('application_id', app.id)
        .eq('to_status', 'additional_info_required')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const candidate = priorTransition?.from_status as ApplicationStatus | null | undefined;
      restoredStatus =
        candidate &&
        candidate !== 'additional_info_required' &&
        (APPLICATION_STATUSES as readonly string[]).includes(candidate)
          ? candidate
          : 'ready_for_review';

      updatePayload.status = restoredStatus;
    }

    await admin.from('applications').update(updatePayload).eq('id', app.id);

    if (currentStatus === 'additional_info_required' && restoredStatus) {
      await admin.from('status_history').insert({
        application_id: app.id,
        from_status: 'additional_info_required',
        to_status: restoredStatus,
        reason: 'Applicant submitted requested missing items.',
      });
    }

    // Consume single-use missing_item link
    await admin
      .from('resume_tokens')
      .update({ revoked_at: nowIso, last_used_at: nowIso })
      .eq('id', tokenRow.id);

    await recordAuditEvent({
      action: 'applicant_completed_missing_items',
      entityType: 'applications',
      entityId: app.id,
      metadata: {
        referenceNumber: app.reference_number,
        requestedItems: tokenRow.requested_items,
      },
      ip,
    });

    const siteUrl = getRequestSiteUrl(request);
    const recruiterTpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'recruiter_alert')!;
    const { data: contactsSetting } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'contact_emails')
      .maybeSingle();
    const recruitingEmail = String(
      (contactsSetting?.value as Record<string, unknown> | undefined)?.recruiting ||
        'recruiting@52logisticsinc.com'
    );

    await renderAndSendTemplateEmail({
      eventKey: 'recruiter_alert',
      to: recruitingEmail,
      recipientRef: app.id,
      fallbackSubject: `Missing items updated: ${app.reference_number}`,
      fallbackBody: recruiterTpl.defaultBody,
      variables: {
        reference_number: app.reference_number,
        position_title: 'Requested Missing Item Follow-Up',
        applicant_name: app.applicant_name || 'Applicant',
        dashboard_url: `${siteUrl}/recruiter/applications/${app.id}`,
      },
      isStagingTestRecipient: true,
    });

    return NextResponse.json({
      ok: true,
      referenceNumber: app.reference_number,
    });
  } catch (err) {
    console.error('Missing item submission error:', err);
    return NextResponse.json({ error: 'Unable to submit requested items.' }, { status: 500 });
  }
}
