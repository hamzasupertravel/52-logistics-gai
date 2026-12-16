import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { generateSecureToken, hashToken } from '@/lib/security/tokens';
import { getRequestSiteUrl, hasSmtpConfig } from '@/lib/env';
import { recordAuditEvent } from '@/lib/audit';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';

const REQUEST_RESUME_LINK_SCHEMA = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  referenceNumber: z
    .string()
    .trim()
    .min(3, 'Enter your application reference number.')
    .max(64, 'Application reference number is too long.'),
});

const GENERIC_SUCCESS_MESSAGE =
  'If we found a saved application matching those details, we sent a private resume link to that email address.';

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export async function POST(request: NextRequest) {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json(
        { error: 'Application storage service is not configured.' },
        { status: 503 }
      );
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { data: ipAllowed } = await admin.rpc('check_rate_limit', {
      p_key: `resume_req_ip:${ip}`,
      p_max: 5,
      p_window_seconds: 3600,
    });
    if (ipAllowed === false) {
      return NextResponse.json(
        { error: 'Too many resume link requests from this connection. Please wait and try again later.' },
        { status: 429 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = REQUEST_RESUME_LINK_SCHEMA.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Enter your email and application reference number.' },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const referenceInput = parsed.data.referenceNumber.trim();
    const emailHash = crypto.createHash('sha256').update(normalizedEmail).digest('hex');

    const { data: emailAllowed } = await admin.rpc('check_rate_limit', {
      p_key: `resume_req_email:${emailHash}`,
      p_max: 3,
      p_window_seconds: 3600,
    });
    if (emailAllowed === false) {
      return NextResponse.json(
        { error: 'Too many resume link requests for this email address. Please wait and try again later.' },
        { status: 429 }
      );
    }

    const { data: candidateRows } = await admin
      .from('applications')
      .select('id, reference_number, email, status, answers')
      .ilike('reference_number', escapeIlikePattern(referenceInput))
      .ilike('email', escapeIlikePattern(normalizedEmail))
      .eq('status', 'incomplete')
      .limit(5);

    const matchedApp = (candidateRows ?? []).find(
      (row) =>
        typeof row.reference_number === 'string' &&
        typeof row.email === 'string' &&
        row.reference_number.trim().toLowerCase() === referenceInput.toLowerCase() &&
        row.email.trim().toLowerCase() === normalizedEmail &&
        row.status === 'incomplete'
    );

    if (!matchedApp) {
      await recordAuditEvent({
        action: 'resume_link_requested',
        entityType: 'applications',
        entityId: null,
        metadata: {
          matched: false,
          emailHash,
        },
        ip,
      });

      return NextResponse.json({
        ok: true,
        message: GENERIC_SUCCESS_MESSAGE,
      });
    }

    const { data: retentionRow } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'retention_policy')
      .maybeSingle();
    const expiryDaysRaw = Number(
      (retentionRow?.value as Record<string, unknown> | undefined)?.resume_token_expiry_days ?? 14
    );
    const expiryDays = Number.isFinite(expiryDaysRaw) && expiryDaysRaw >= 1 ? expiryDaysRaw : 14;
    const expiresAtIso = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString();

    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);

    const { error: tokenErr } = await admin.from('resume_tokens').insert({
      application_id: matchedApp.id,
      token_hash: tokenHash,
      purpose: 'resume',
      expires_at: expiresAtIso,
    });

    if (tokenErr) {
      console.error('[request-resume-link] failed to create resume token', {
        applicationId: matchedApp.id,
        code: tokenErr.code ?? null,
      });
      return NextResponse.json({
        ok: true,
        message: GENERIC_SUCCESS_MESSAGE,
      });
    }

    const nowIso = new Date().toISOString();
    await admin
      .from('resume_tokens')
      .update({ revoked_at: nowIso })
      .eq('application_id', matchedApp.id)
      .eq('purpose', 'resume')
      .is('revoked_at', null)
      .neq('token_hash', tokenHash);

    const siteUrl = getRequestSiteUrl(request);
    const resumeUrl = `${siteUrl}/apply/resume/${rawToken}`;
    const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'incomplete_application')!;
    const answers = (matchedApp.answers && typeof matchedApp.answers === 'object'
      ? matchedApp.answers
      : {}) as Record<string, unknown>;

    const missingCategories: string[] = [];
    if (!answers.legalName || !answers.streetAddress || !answers.mobilePhone) {
      missingCategories.push('Identity & Contact');
    }
    if (!answers.cdlStatus) missingCategories.push('CDL & Eligibility');
    if (!answers.dotMedicalCardStatus) missingCategories.push('Safety & Availability');
    if (!answers.currentEmployerName) missingCategories.push('Employment History');
    if (!answers.certificationAccepted) missingCategories.push('Certification & Signature');

    await renderAndSendTemplateEmail({
      eventKey: 'incomplete_application',
      to: matchedApp.email.toLowerCase(),
      recipientRef: matchedApp.id,
      fallbackSubject: tpl.defaultSubject,
      fallbackBody: tpl.defaultBody,
      variables: {
        resume_url: hasSmtpConfig() ? resumeUrl : '[DEFERRED_SMTP]',
        missing_categories:
          missingCategories.length > 0 ? missingCategories.join(', ') : 'Final Review & Sign',
      },
    });

    await recordAuditEvent({
      action: 'resume_link_requested',
      entityType: 'applications',
      entityId: matchedApp.id,
      metadata: {
        matched: true,
        expiresAt: expiresAtIso,
      },
      ip,
    });

    return NextResponse.json({
      ok: true,
      message: GENERIC_SUCCESS_MESSAGE,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unexpected error while processing resume link request.' },
      { status: 500 }
    );
  }
}
