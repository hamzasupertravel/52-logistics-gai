import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { generateSecureToken, hashToken } from '@/lib/security/tokens';
import { getRequestSiteUrl, hasSmtpConfig, isStaging } from '@/lib/env';
import { recordAuditEvent } from '@/lib/audit';
import { renderAndSendTemplateEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import {
  assertNoProhibitedPayloadKeys,
  deriveLegacyExperienceFields,
  evaluateQualificationFlags,
  FLEX_JOB_SLUG,
  SAVE_APPLICATION_SCHEMA,
} from '@/lib/recruiting/validation';
import { getMinDoublesTriplesYears } from '@/lib/recruiting/config';
import { generateApplicationReference } from '@/lib/recruiting/files';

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
    const { data: allowed } = await admin.rpc('check_rate_limit', {
      p_key: `app_save:${ip}`,
      p_max: 40,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json(
        { error: 'Too many save requests from this connection. Please wait and try again.' },
        { status: 429 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const {
      resumeToken: suppliedToken,
      explicitResumeRequest = false,
      answers: rawAnswers,
    } = rawBody as {
      resumeToken?: unknown;
      explicitResumeRequest?: unknown;
      answers?: unknown;
    };

    const prohibited = assertNoProhibitedPayloadKeys(rawAnswers);
    if (prohibited.length > 0) {
      return NextResponse.json(
        { error: 'Prohibited identity or screening fields cannot be submitted here.' },
        { status: 400 }
      );
    }

    const parsed = SAVE_APPLICATION_SCHEMA.safeParse(rawAnswers);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Check your entries before saving.' },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Resolve published job & active terminal safely from jobs table
    const { data: jobRow } = await admin
      .from('jobs')
      .select('id, slug, title, status, terminal_id, terminals(id, is_active)')
      .eq('slug', data.jobSlug)
      .eq('status', 'published')
      .maybeSingle();

    if (!jobRow) {
      return NextResponse.json(
        { error: 'Selected position is closed or unavailable. Choose one of the active openings.' },
        { status: 400 }
      );
    }

    const linkedTerminal = Array.isArray(jobRow.terminals) ? jobRow.terminals[0] : jobRow.terminals;
    if (jobRow.terminal_id && linkedTerminal && !linkedTerminal.is_active) {
      return NextResponse.json(
        { error: 'Selected terminal is currently inactive and not accepting applications.' },
        { status: 400 }
      );
    }

    // Derive Flex strictly from the selected job on the server (ignore client isFlex flag on other jobs)
    const isFlexApplication = jobRow.slug === FLEX_JOB_SLUG;
    let resolvedTerminalId: string | null = jobRow.terminal_id ?? null;

    if (isFlexApplication && data.flexPreferredTerminal) {
      if (data.flexPreferredTerminal === 'either') {
        const { data: activeTerms } = await admin
          .from('terminals')
          .select('id')
          .eq('is_active', true);
        if (!activeTerms || activeTerms.length === 0) {
          return NextResponse.json(
            { error: 'No active terminals are currently accepting Flex applications.' },
            { status: 400 }
          );
        }
      } else {
        const { data: prefTerm } = await admin
          .from('terminals')
          .select('id, is_active')
          .eq('code', data.flexPreferredTerminal)
          .maybeSingle();
        if (!prefTerm || !prefTerm.is_active) {
          return NextResponse.json(
            { error: 'Selected preferred terminal is currently inactive and not accepting applications.' },
            { status: 400 }
          );
        }
        if (!resolvedTerminalId) {
          resolvedTerminalId = prefTerm.id;
        }
      }
    }

    const allowFedexIdNumber =
      isFlexApplication &&
      (data.fedexIdStatus === 'active' || data.fedexIdStatus === 'expired_or_former');
    const cleanFedexIdNumber =
      allowFedexIdNumber && data.fedexIdNumber.trim().length > 0
        ? data.fedexIdNumber.trim()
        : null;

    const flexColumns = {
      terminal_id: resolvedTerminalId,
      is_flex: isFlexApplication,
      flex_preferred_terminal: isFlexApplication && data.flexPreferredTerminal ? data.flexPreferredTerminal : null,
      flex_days_available: isFlexApplication ? data.flexDaysAvailable : [],
      flex_preferred_hours: isFlexApplication && data.flexPreferredHours ? data.flexPreferredHours : null,
      flex_restrictions: isFlexApplication && data.flexRestrictions ? data.flexRestrictions : null,
      flex_notes: isFlexApplication && data.flexNotes ? data.flexNotes : null,
      fedex_id_status: isFlexApplication && data.fedexIdStatus ? data.fedexIdStatus : null,
      fedex_id_number: cleanFedexIdNumber,
    };

    const derivedLegacy = deriveLegacyExperienceFields(data);
    const normalizedAnswers = {
      ...data,
      ...derivedLegacy,
      isFlex: isFlexApplication,
      flexPreferredTerminal: isFlexApplication ? data.flexPreferredTerminal : '',
      flexDaysAvailable: isFlexApplication ? data.flexDaysAvailable : [],
      flexPreferredHours: isFlexApplication ? data.flexPreferredHours : '',
      flexRestrictions: isFlexApplication ? data.flexRestrictions : '',
      flexNotes: isFlexApplication ? data.flexNotes : '',
      fedexIdStatus: isFlexApplication ? data.fedexIdStatus : '',
      fedexIdNumber: cleanFedexIdNumber ?? '',
    };
    const minDoublesTriplesYears = await getMinDoublesTriplesYears(admin);
    const qualificationFlags = evaluateQualificationFlags(normalizedAnswers, new Date(), {
      minDoublesTriplesYears,
    });

    let applicationId: string | null = null;
    let referenceNumber: string | null = null;
    let activeResumeToken: string | null =
      typeof suppliedToken === 'string' && suppliedToken.length >= 32 ? suppliedToken : null;
    let expiresAtIso: string | null = null;

    if (activeResumeToken) {
      const tokenHash = hashToken(activeResumeToken);
      const { data: tokenRow } = await admin
        .from('resume_tokens')
        .select('id, application_id, purpose, expires_at, revoked_at')
        .eq('token_hash', tokenHash)
        .eq('purpose', 'resume')
        .maybeSingle();

      if (
        !tokenRow ||
        tokenRow.revoked_at ||
        new Date(tokenRow.expires_at).getTime() <= Date.now()
      ) {
        return NextResponse.json(
          { error: 'Your save-and-resume session has expired or was already submitted.' },
          { status: 401 }
        );
      }

      const { data: existingApp } = await admin
        .from('applications')
        .select('id, reference_number, status')
        .eq('id', tokenRow.application_id)
        .maybeSingle();

      if (!existingApp || existingApp.status !== 'incomplete') {
        return NextResponse.json(
          { error: 'This application has already been submitted and cannot be modified.' },
          { status: 409 }
        );
      }

      applicationId = existingApp.id;
      referenceNumber = existingApp.reference_number;
      expiresAtIso = tokenRow.expires_at;

      const { error: updateErr } = await admin
        .from('applications')
        .update({
          job_id: jobRow.id,
          ...flexColumns,
          applicant_name: data.legalName,
          preferred_name: data.preferredName,
          email: data.email.toLowerCase(),
          mobile_phone: data.mobilePhone,
          city: data.city,
          state: data.state.toUpperCase(),
          zip: data.zip,
          preferred_contact: data.preferredContact,
          age_18_confirmed: data.age21Confirmed,
          age_21_confirmed: data.age21Confirmed,
          answers: normalizedAnswers,
          qualification_flags: qualificationFlags,
        })
        .eq('id', applicationId);

      if (updateErr) {
        return NextResponse.json(
          { error: 'Unable to update saved application draft.' },
          { status: 500 }
        );
      }
    } else {
      // Create new incomplete application + expiring hashed resume token
      referenceNumber = generateApplicationReference();

      const { data: insertedApp, error: insertErr } = await admin
        .from('applications')
        .insert({
          reference_number: referenceNumber,
          job_id: jobRow.id,
          ...flexColumns,
          applicant_name: data.legalName,
          preferred_name: data.preferredName,
          email: data.email.toLowerCase(),
          mobile_phone: data.mobilePhone,
          city: data.city,
          state: data.state.toUpperCase(),
          zip: data.zip,
          preferred_contact: data.preferredContact,
          age_18_confirmed: data.age21Confirmed,
          age_21_confirmed: data.age21Confirmed,
          answers: normalizedAnswers,
          qualification_flags: qualificationFlags,
          status: 'incomplete',
          source: 'website',
        })
        .select('id, reference_number')
        .single();

      if (insertErr || !insertedApp) {
        return NextResponse.json(
          { error: insertErr?.message || 'Unable to save application draft.' },
          { status: 500 }
        );
      }

      applicationId = insertedApp.id;

      // Read configurable expiry days (default 14)
      const { data: retentionRow } = await admin
        .from('settings')
        .select('value')
        .eq('key', 'retention_policy')
        .maybeSingle();
      const expiryDaysRaw = Number(
        (retentionRow?.value as Record<string, unknown> | undefined)?.resume_token_expiry_days ?? 14
      );
      const expiryDays = Number.isFinite(expiryDaysRaw) && expiryDaysRaw >= 1 ? expiryDaysRaw : 14;
      expiresAtIso = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString();

      activeResumeToken = generateSecureToken(32);
      const tokenHash = hashToken(activeResumeToken);

      const { error: tokenErr } = await admin.from('resume_tokens').insert({
        application_id: applicationId,
        token_hash: tokenHash,
        purpose: 'resume',
        expires_at: expiresAtIso,
      });

      if (tokenErr) {
        return NextResponse.json(
          { error: 'Unable to generate secure resume link.' },
          { status: 500 }
        );
      }
    }

    const siteUrl = getRequestSiteUrl(request);
    const resumeUrl = `${siteUrl}/apply/resume/${activeResumeToken}`;

    let emailDelivered = false;
    let emailNotice = '';

    if (explicitResumeRequest === true) {
      // Audit log generation metadata ONLY — NEVER store raw token or resume link!
      await recordAuditEvent({
        action: 'applicant_saved_resume_link_generated',
        entityType: 'applications',
        entityId: applicationId,
        metadata: {
          referenceNumber,
          expiresAt: expiresAtIso,
          stagingFallback: isStaging(),
        },
        ip,
      });

      if (data.email) {
        const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'incomplete_application')!;
        const missingCategories: string[] = [];
        if (!data.legalName || !data.streetAddress || !data.mobilePhone) {
          missingCategories.push('Identity & Contact');
        }
        if (!data.cdlStatus) missingCategories.push('CDL & Eligibility');
        if (!data.dotMedicalCardStatus) missingCategories.push('Safety & Availability');
        if (!data.currentEmployerName) missingCategories.push('Employment History');
        if (!data.certificationAccepted) missingCategories.push('Certification & Signature');

        const mailRes = await renderAndSendTemplateEmail({
          eventKey: 'incomplete_application',
          to: data.email.toLowerCase(),
          recipientRef: applicationId ?? undefined,
          fallbackSubject: tpl.defaultSubject,
          fallbackBody: tpl.defaultBody,
          variables: {
            resume_url: hasSmtpConfig() ? resumeUrl : '[DEFERRED_SMTP]',
            missing_categories:
              missingCategories.length > 0 ? missingCategories.join(', ') : 'Final Review & Sign',
          },
        });
        emailDelivered = mailRes.ok;
        emailNotice = mailRes.ok
          ? 'Your private resume link was emailed to you.'
          : mailRes.error || SMTP_NOT_CONFIGURED_REASON;
      }
    }

    return NextResponse.json({
      ok: true,
      referenceNumber,
      resumeToken: activeResumeToken,
      // Deferred SMTP Rule 4: Show own resume link on screen ONLY when APP_ENV=staging
      resumeUrl: isStaging() ? resumeUrl : undefined,
      expiresAt: expiresAtIso,
      emailDelivered,
      emailNotice,
    });
  } catch (err) {
    console.error('Error saving application draft:', err);
    return NextResponse.json(
      { error: 'Unexpected error while saving your progress.' },
      { status: 500 }
    );
  }
}
