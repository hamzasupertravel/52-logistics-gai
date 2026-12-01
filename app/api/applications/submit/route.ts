import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken, signConfirmationRef } from '@/lib/security/tokens';
import { getRequestSiteUrl } from '@/lib/env';
import { recordAuditEvent } from '@/lib/audit';
import { renderAndSendTemplateEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import {
  assertNoProhibitedPayloadKeys,
  BASE_APPLICATION_ANSWERS_SCHEMA,
  DEFAULT_APPLICATION_CERTIFICATION_TEXT,
  evaluateMissingRequiredDocuments,
  evaluateQualificationFlags,
  FLEX_JOB_SLUG,
  SUBMIT_APPLICATION_SCHEMA,
} from '@/lib/recruiting/validation';
import { generateApplicationReference } from '@/lib/recruiting/files';

export async function POST(request: NextRequest) {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Application service unavailable.' }, { status: 503 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { data: allowed } = await admin.rpc('check_rate_limit', {
      p_key: `app_submit:${ip}`,
      p_max: 20,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json(
        { error: 'Too many application submission attempts. Please wait and try again.' },
        { status: 429 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const {
      resumeToken,
      answers: rawAnswers,
      voluntaryDemographics,
    } = rawBody as {
      resumeToken?: unknown;
      answers?: unknown;
      voluntaryDemographics?: Record<string, unknown>;
    };

    const prohibited = assertNoProhibitedPayloadKeys(rawAnswers);
    if (prohibited.length > 0) {
      return NextResponse.json(
        { error: 'Prohibited identity or screening fields cannot be submitted here.' },
        { status: 400 }
      );
    }

    const preParsed = BASE_APPLICATION_ANSWERS_SCHEMA.safeParse(rawAnswers);
    if (!preParsed.success) {
      const firstIssue = preParsed.error.issues[0];
      return NextResponse.json(
        {
          error: firstIssue?.message || 'Invalid application fields.',
          field: firstIssue?.path?.[0] ? String(firstIssue.path[0]) : undefined,
        },
        { status: 400 }
      );
    }

    // Resolve published job & active terminal BEFORE Flex validation
    const { data: jobRow } = await admin
      .from('jobs')
      .select('id, slug, title, days_schedule, hours_schedule, status, terminal_id, terminals(id, is_active)')
      .eq('slug', preParsed.data.jobSlug)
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

    // Derive Flex strictly from selected job on the server (ignore client isFlex flag on other jobs)
    const isFlexApplication = jobRow.slug === FLEX_JOB_SLUG;
    const coercedPayload = {
      ...preParsed.data,
      isFlex: isFlexApplication,
      flexPreferredTerminal: isFlexApplication ? preParsed.data.flexPreferredTerminal : '',
      flexDaysAvailable: isFlexApplication ? preParsed.data.flexDaysAvailable : [],
      flexPreferredHours: isFlexApplication ? preParsed.data.flexPreferredHours : '',
      flexRestrictions: isFlexApplication ? preParsed.data.flexRestrictions : '',
      flexNotes: isFlexApplication ? preParsed.data.flexNotes : '',
      fedexIdStatus: isFlexApplication ? preParsed.data.fedexIdStatus : '',
      fedexIdNumber:
        isFlexApplication &&
        (preParsed.data.fedexIdStatus === 'active' ||
          preParsed.data.fedexIdStatus === 'expired_or_former')
          ? preParsed.data.fedexIdNumber
          : '',
    };

    const parsed = SUBMIT_APPLICATION_SCHEMA.safeParse(coercedPayload);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          error: firstIssue?.message || 'Complete all required fields before submitting.',
          field: firstIssue?.path?.[0] ? String(firstIssue.path[0]) : undefined,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const qualificationFlags = evaluateQualificationFlags(data);

    let resolvedTerminalId: string | null = jobRow.terminal_id ?? null;
    if (isFlexApplication && (data.flexPreferredTerminal === '170' || data.flexPreferredTerminal === '176')) {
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
    } else if (isFlexApplication && data.flexPreferredTerminal === 'either') {
      const { data: activeTerms } = await admin
        .from('terminals')
        .select('id')
        .in('code', ['170', '176'])
        .eq('is_active', true);
      if (!activeTerms || activeTerms.length === 0) {
        return NextResponse.json(
          { error: 'No active terminals are currently accepting Flex applications.' },
          { status: 400 }
        );
      }
    }

    const cleanFedexIdNumber =
      isFlexApplication &&
      (data.fedexIdStatus === 'active' || data.fedexIdStatus === 'expired_or_former') &&
      data.fedexIdNumber.trim().length > 0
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

    const normalizedAnswers = {
      ...data,
      isFlex: isFlexApplication,
      fedexIdNumber: cleanFedexIdNumber ?? '',
    };
    const jobTitleSnapshot = `${jobRow.title} (${jobRow.days_schedule} · ${jobRow.hours_schedule})`;
    const nowIso = new Date().toISOString();
    const ipHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
    const userAgent = (request.headers.get('user-agent') || '').slice(0, 240);

    let applicationId: string | null = null;
    let referenceNumber: string | null = null;

    if (typeof resumeToken === 'string' && resumeToken.length >= 32) {
      const tokenHash = hashToken(resumeToken);
      const { data: tokenRow } = await admin
        .from('resume_tokens')
        .select('id, application_id, expires_at, revoked_at')
        .eq('token_hash', tokenHash)
        .eq('purpose', 'resume')
        .maybeSingle();

      if (tokenRow) {
        const { data: existingApp } = await admin
          .from('applications')
          .select('id, reference_number, status')
          .eq('id', tokenRow.application_id)
          .maybeSingle();

        if (existingApp) {
          // Double-submit idempotency: if already submitted, return confirmation without duplicating!
          if (existingApp.status !== 'incomplete') {
            const sig = signConfirmationRef(existingApp.reference_number);
            return NextResponse.json({
              ok: true,
              alreadySubmitted: true,
              referenceNumber: existingApp.reference_number,
              confirmationUrl: `/apply/confirmation?ref=${encodeURIComponent(
                existingApp.reference_number
              )}&sig=${encodeURIComponent(sig)}`,
            });
          }
          applicationId = existingApp.id;
          referenceNumber = existingApp.reference_number;
        }
      }
    }

    // Enforce required Step 5 document uploads based on admin settings
    const { data: uploadSettings } = await admin
      .from('settings')
      .select('key, value, verified')
      .in('key', ['cdl_upload_enabled', 'dot_medical_upload_enabled']);

    let cdlUploadEnabled = false;
    let dotMedicalUploadEnabled = false;
    for (const row of uploadSettings ?? []) {
      const val = (row.value ?? {}) as Record<string, unknown>;
      if (row.key === 'cdl_upload_enabled') {
        cdlUploadEnabled = Boolean(val.enabled === true && row.verified);
      }
      if (row.key === 'dot_medical_upload_enabled') {
        dotMedicalUploadEnabled = Boolean(val.enabled === true && row.verified);
      }
    }

    let uploadedFileKinds: string[] = [];
    if (applicationId) {
      const { data: uploadedFiles } = await admin
        .from('application_files')
        .select('file_kind')
        .eq('application_id', applicationId);
      uploadedFileKinds = (uploadedFiles ?? []).map((f) => String(f.file_kind));
    }

    const docCheck = evaluateMissingRequiredDocuments({
      uploadedFileKinds,
      cdlUploadEnabled,
      dotMedicalUploadEnabled,
    });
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

    if (applicationId && referenceNumber) {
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
          has_missing_items: false,
          status: 'new',
          submitted_at: nowIso,
        })
        .eq('id', applicationId)
        .eq('status', 'incomplete');

      if (updateErr) {
        return NextResponse.json({ error: 'Unable to finalize submission.' }, { status: 500 });
      }
    } else {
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
          has_missing_items: false,
          status: 'new',
          source: 'website',
          submitted_at: nowIso,
        })
        .select('id, reference_number')
        .single();

      if (insertErr || !insertedApp) {
        return NextResponse.json(
          { error: insertErr?.message || 'Unable to submit application.' },
          { status: 500 }
        );
      }

      applicationId = insertedApp.id;
      referenceNumber = insertedApp.reference_number;
    }

    // Read editable certification text if customized by admin
    const { data: certBlock } = await admin
      .from('content_blocks')
      .select('body')
      .eq('page_slug', 'apply')
      .eq('block_key', 'certification_text')
      .maybeSingle();
    const certificationText = certBlock?.body || DEFAULT_APPLICATION_CERTIFICATION_TEXT;

    const finalReferenceNumber = referenceNumber ?? generateApplicationReference();
    // 1. Immutable application submission snapshot (append-only)
    const { error: subErr } = await admin.from('application_submissions').insert({
      application_id: applicationId,
      reference_number: finalReferenceNumber,
      job_id: jobRow.id,
      job_title_snapshot: jobTitleSnapshot,
      snapshot: normalizedAnswers,
      certification_text: certificationText,
      typed_signature: data.typedSignature.trim(),
      signed_at: nowIso,
      ip_hash: ipHash,
      user_agent: userAgent,
    });

    if (subErr) {
      // Handle race condition double-submit cleanly
      if (subErr.code === '23505') {
        const sig = signConfirmationRef(finalReferenceNumber);
        return NextResponse.json({
          ok: true,
          alreadySubmitted: true,
          referenceNumber: finalReferenceNumber,
          confirmationUrl: `/apply/confirmation?ref=${encodeURIComponent(
            finalReferenceNumber
          )}&sig=${encodeURIComponent(sig)}`,
        });
      }
      return NextResponse.json(
        { error: 'Unable to record immutable certification receipt.' },
        { status: 500 }
      );
    }

    // 2. Append status_history & revoke resume tokens so submitted application cannot be edited
    await Promise.all([
      admin.from('status_history').insert({
        application_id: applicationId,
        from_status: null,
        to_status: 'new',
        reason: 'Applicant submitted certified application.',
      }),
      admin
        .from('resume_tokens')
        .update({ revoked_at: nowIso })
        .eq('application_id', applicationId)
        .eq('purpose', 'resume')
        .is('revoked_at', null),
      admin.from('fadv_handoffs').upsert(
        {
          application_id: applicationId,
          handoff_status: 'not_started',
        },
        { onConflict: 'application_id' }
      ),
    ]);

    // 3. Segregated voluntary demographics ONLY when legal-approved & enabled
    if (voluntaryDemographics && typeof voluntaryDemographics === 'object') {
      const { data: demoSetting } = await admin
        .from('settings')
        .select('value, verified')
        .eq('key', 'voluntary_demographics_enabled')
        .maybeSingle();
      const demoEnabled = Boolean(
        demoSetting?.value &&
          (demoSetting.value as Record<string, unknown>).enabled === true &&
          demoSetting.verified
      );
      if (demoEnabled) {
        await admin.from('voluntary_demographics').upsert(
          {
            application_id: applicationId,
            responses: voluntaryDemographics,
          },
          { onConflict: 'application_id' }
        );
      }
    }

    // 4. Audit trail
    await recordAuditEvent({
      actorEmail: data.email.toLowerCase(),
      action: 'application_submitted',
      entityType: 'applications',
      entityId: applicationId,
      metadata: {
        referenceNumber,
        jobSlug: data.jobSlug,
        qualificationFlagCount: qualificationFlags.length,
      },
      ip,
    });

    // 5. Email notifications (gracefully deferred if SMTP unconfigured)
    const siteUrl = getRequestSiteUrl(request);
    const applicantTpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'application_received')!;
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

    const [applicantMail] = await Promise.all([
      renderAndSendTemplateEmail({
        eventKey: 'application_received',
        to: data.email.toLowerCase(),
        recipientRef: applicationId ?? undefined,
        fallbackSubject: applicantTpl.defaultSubject,
        fallbackBody: applicantTpl.defaultBody,
        variables: {
          position_title: jobTitleSnapshot,
          reference_number: finalReferenceNumber,
        },
      }),
      renderAndSendTemplateEmail({
        eventKey: 'recruiter_alert',
        to: recruitingEmail,
        recipientRef: applicationId ?? undefined,
        fallbackSubject: recruiterTpl.defaultSubject,
        fallbackBody: recruiterTpl.defaultBody,
        variables: {
          reference_number: finalReferenceNumber,
          position_title: jobTitleSnapshot,
          applicant_name: data.legalName,
          dashboard_url: `${siteUrl}/recruiter/applications/${applicationId}`,
        },
        isStagingTestRecipient: true,
      }),
    ]);

    const sig = signConfirmationRef(finalReferenceNumber);
    return NextResponse.json({
      ok: true,
      referenceNumber: finalReferenceNumber,
      confirmationUrl: `/apply/confirmation?ref=${encodeURIComponent(
        finalReferenceNumber
      )}&sig=${encodeURIComponent(sig)}`,
      emailDelivered: applicantMail.ok,
      emailNotice: applicantMail.ok
        ? 'Confirmation email delivered.'
        : applicantMail.error || SMTP_NOT_CONFIGURED_REASON,
    });
  } catch (err) {
    console.error('Error submitting application:', err);
    return NextResponse.json(
      { error: 'Unexpected error while submitting your application.' },
      { status: 500 }
    );
  }
}
