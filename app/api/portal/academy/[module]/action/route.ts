import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canMakeHiringDecision, isMfaRequiredForRole } from '@/lib/domain/rules';
import {
  canDriverCertifyModule,
  evaluateModuleEligibility,
  sanitizeQuizForDriver,
  SIGNATURE_INPUT_SCHEMA,
} from '@/lib/portal/academy';
import { ensureDriverRecord, getDriverReleaseStatus } from '@/lib/portal/data';
import { isAccessRestrictedStatus } from '@/lib/domain/release-gate';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { getSiteUrl } from '@/lib/env';

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }),
  z.object({ action: z.literal('mark_reviewed') }),
  z.object({
    action: z.literal('record_link_open'),
    slug: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal('certify'),
    signatureName: z.string().trim().min(2).max(140),
    confirmedStatement: z.literal(true),
    signatureData: z.string().max(220_000).optional().nullable(),
  }),
  z.object({
    action: z.literal('verify'),
    driverId: z.string().uuid(),
    offlineStepsNote: z.string().trim().max(500).optional().default(''),
  }),
  z.object({
    action: z.literal('reset'),
    driverId: z.string().uuid(),
    reason: z.string().trim().min(5, 'Enter an audit reason for resetting this module.').max(500),
  }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ module: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { module: moduleParam } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid module action.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const isNumeric = /^\d+$/.test(moduleParam);
  const modQuery = admin
    .from('modules')
    .select('id, slug, module_number, title, approval_state, current_version_id, terminal_ids');
  const { data: mod } = isNumeric
    ? await modQuery.eq('module_number', Number.parseInt(moduleParam, 10)).maybeSingle()
    : await modQuery.eq('slug', moduleParam).maybeSingle();

  if (!mod) {
    return NextResponse.json({ error: 'Academy module not found.' }, { status: 404 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const payload = parsed.data;

  // Management verification & module reset actions
  if (payload.action === 'verify' || payload.action === 'reset') {
    const allowedVerifier = canMakeHiringDecision({
      role: session.role,
      accountStatus: session.accountStatus,
      authorizedManagement: session.authorizedManagement,
      expiresAt: session.expiresAt,
    });

    if (!allowedVerifier) {
      return NextResponse.json(
        { error: 'Only authorized management or administrators may perform this action.' },
        { status: 403 }
      );
    }

    if (
      (isMfaRequiredForRole(session.role) || session.mfaEnrolled) &&
      session.aal !== 'aal2'
    ) {
      return NextResponse.json(
        { error: 'Multi-factor authentication (AAL2) verification is required for management actions.' },
        { status: 403 }
      );
    }

    if (!mod.current_version_id) {
      return NextResponse.json(
        { error: 'This module does not have an approved version yet.' },
        { status: 409 }
      );
    }

    const { data: targetProgress } = await admin
      .from('progress')
      .select('id, status, driver_certified_at')
      .eq('driver_id', payload.driverId)
      .eq('module_id', mod.id)
      .maybeSingle();

    if (payload.action === 'reset') {
      if (targetProgress) {
        await admin
          .from('progress')
          .update({
            status: 'reset',
            content_reviewed_at: null,
            quiz_passed_at: null,
            driver_certified_at: null,
            management_verified_by: null,
            management_verified_at: null,
            reset_reason: payload.reason,
          })
          .eq('id', targetProgress.id);
      } else {
        await admin.from('progress').insert({
          driver_id: payload.driverId,
          module_id: mod.id,
          module_version_id: mod.current_version_id,
          status: 'reset',
          reset_reason: payload.reason,
        });
      }

      await recordAuditEvent({
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'academy_module_reset',
        entityType: 'progress',
        entityId: targetProgress?.id || mod.id,
        reason: payload.reason,
        metadata: { driverId: payload.driverId, moduleSlug: mod.slug },
        ip,
      });

      return NextResponse.json({ ok: true, message: 'Driver module progress reset and audited.' });
    }

    // verify action (Module 6 completion verification)
    if (mod.module_number !== 6) {
      return NextResponse.json(
        { error: 'Management verification applies to Module 6 completion.' },
        { status: 400 }
      );
    }

    if (!targetProgress || !targetProgress.driver_certified_at) {
      return NextResponse.json(
        { error: 'Driver must certify Module 6 before management verification.' },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const { error: verifyError } = await admin
      .from('progress')
      .update({
        status: 'verified',
        management_verified_by: session.userId,
        management_verified_at: nowIso,
      })
      .eq('id', targetProgress.id);

    if (verifyError) {
      return NextResponse.json({ error: verifyError.message }, { status: 500 });
    }

    const { data: driverProfile } = await admin
      .from('profiles')
      .select('email, full_name')
      .eq('id', payload.driverId)
      .maybeSingle();

    if (driverProfile?.email) {
      await renderAndSendTemplateEmail({
        eventKey: 'onboarding_completed',
        to: driverProfile.email,
        recipientRef: payload.driverId,
        fallbackSubject: '52 Logistics onboarding completed',
        fallbackBody:
          'Your digital Driver Academy onboarding has been verified by management. Summary: {{summary}}. Remaining offline steps (if any): {{offline_steps}}.',
        variables: {
          summary: `All digital Academy training verified at ${nowIso}`,
          offline_steps: payload.offlineStepsNote || 'None noted',
          portal_url: `${getSiteUrl()}/portal/academy`,
        },
      });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'academy_module_verified_by_management',
      entityType: 'progress',
      entityId: targetProgress.id,
      metadata: {
        driverId: payload.driverId,
        moduleSlug: mod.slug,
        offlineStepsNote: payload.offlineStepsNote || null,
      },
      ip,
    });

    return NextResponse.json({
      ok: true,
      message: 'Driver Academy completion verified by management.',
    });
  }

  // Driver progress actions
  const driverRecord = await ensureDriverRecord(session);
  if (!driverRecord) {
    return NextResponse.json(
      { error: 'Staff preview mode cannot mutate driver training progress.' },
      { status: 403 }
    );
  }

  if (
    session.role === 'driver' &&
    !terminalApplies(mod.terminal_ids as string[] | null, driverRecord.terminal_id)
  ) {
    return NextResponse.json({ error: 'Academy module not found.' }, { status: 404 });
  }

  const { data: currentVersion } = mod.current_version_id
    ? await admin
        .from('module_versions')
        .select('id, version_number, title, acknowledgement_statement, prerequisite_module_id, approval_state')
        .eq('id', mod.current_version_id)
        .maybeSingle()
    : { data: null };

  let prereqStatus: 'not_started' | 'in_progress' | 'completed' | 'verified' | 'reset' | null = null;
  let prereqTitle: string | null = null;
  if (currentVersion?.prerequisite_module_id) {
    const [{ data: prereqMod }, { data: prereqProg }] = await Promise.all([
      admin.from('modules').select('title').eq('id', currentVersion.prerequisite_module_id).maybeSingle(),
      admin
        .from('progress')
        .select('status')
        .eq('driver_id', driverRecord.id)
        .eq('module_id', currentVersion.prerequisite_module_id)
        .maybeSingle(),
    ]);
    prereqTitle = prereqMod?.title ?? null;
    prereqStatus = (prereqProg?.status as typeof prereqStatus) ?? 'not_started';
  }

  const eligibility = evaluateModuleEligibility({
    moduleApprovalState: mod.approval_state,
    currentVersionId: mod.current_version_id,
    versionApprovalState: currentVersion?.approval_state ?? null,
    prerequisiteModuleId: currentVersion?.prerequisite_module_id ?? null,
    prerequisiteTitle: prereqTitle,
    prerequisiteStatus: prereqStatus,
    isDriverAccount: true,
  });

  if (!eligibility.completable || !currentVersion) {
    return NextResponse.json(
      { error: eligibility.lockMessage || 'This module is currently locked.' },
      { status: 409 }
    );
  }

  const { data: existingProgress } = await admin
    .from('progress')
    .select('*')
    .eq('driver_id', driverRecord.id)
    .eq('module_id', mod.id)
    .maybeSingle();

  const nowIso = new Date().toISOString();

  if (payload.action === 'start') {
    const { error } = await admin.from('progress').upsert(
      {
        driver_id: driverRecord.id,
        module_id: mod.id,
        module_version_id: currentVersion.id,
        status:
          existingProgress?.status === 'completed' || existingProgress?.status === 'verified'
            ? existingProgress.status
            : 'in_progress',
        started_at: existingProgress?.started_at || nowIso,
      },
      { onConflict: 'driver_id,module_id' }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ ok: true });
  }

  if (payload.action === 'record_link_open') {
    const { data: targetSystem } = await admin
      .from('system_resources')
      .select('id, is_restricted, terminal_ids')
      .eq('slug', payload.slug)
      .maybeSingle();

    if (targetSystem && session.role === 'driver') {
      const releaseStatus = targetSystem.is_restricted
        ? await getDriverReleaseStatus(admin, session.userId)
        : 'not_released';
      if (
        !terminalApplies(targetSystem.terminal_ids as string[] | null, driverRecord.terminal_id) ||
        (Boolean(targetSystem.is_restricted) && isAccessRestrictedStatus(releaseStatus))
      ) {
        return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
      }
    }

    const existingLinks = Array.isArray(existingProgress?.links_opened)
      ? existingProgress.links_opened.map((x: unknown) => String(x))
      : [];
    const updatedLinks = existingLinks.includes(payload.slug)
      ? existingLinks
      : [...existingLinks, payload.slug];

    await admin.from('progress').upsert(
      {
        driver_id: driverRecord.id,
        module_id: mod.id,
        module_version_id: currentVersion.id,
        status:
          existingProgress?.status === 'completed' || existingProgress?.status === 'verified'
            ? existingProgress.status
            : 'in_progress',
        started_at: existingProgress?.started_at || nowIso,
        links_opened: updatedLinks,
      },
      { onConflict: 'driver_id,module_id' }
    );

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'academy_external_link_opened',
      entityType: 'modules',
      entityId: mod.id,
      metadata: { linkSlug: payload.slug },
      ip,
    });

    return NextResponse.json({ ok: true, linksOpened: updatedLinks });
  }

  if (payload.action === 'mark_reviewed') {
    if (mod.module_number === 3) {
      return NextResponse.json(
        {
          error:
            'Module 3 cannot be manually marked reviewed; complete each assigned System Orientation lesson instead.',
        },
        { status: 409 }
      );
    }

    const { error } = await admin.from('progress').upsert(
      {
        driver_id: driverRecord.id,
        module_id: mod.id,
        module_version_id: currentVersion.id,
        status:
          existingProgress?.status === 'completed' || existingProgress?.status === 'verified'
            ? existingProgress.status
            : 'in_progress',
        started_at: existingProgress?.started_at || nowIso,
        content_reviewed_at: existingProgress?.content_reviewed_at || nowIso,
      },
      { onConflict: 'driver_id,module_id' }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'academy_content_reviewed',
      entityType: 'module_versions',
      entityId: currentVersion.id,
      metadata: { moduleSlug: mod.slug },
      ip,
    });

    return NextResponse.json({ ok: true, contentReviewedAt: existingProgress?.content_reviewed_at || nowIso });
  }

  // action === 'certify'
  if (mod.module_number === 3) {
    return NextResponse.json(
      {
        error:
          'Module 3 completion is derived automatically once all assigned System Orientation lessons are complete and does not use manual certification signatures.',
      },
      { status: 409 }
    );
  }

  const sigCheck = SIGNATURE_INPUT_SCHEMA.safeParse({
    signatureName: payload.signatureName,
    confirmedStatement: payload.confirmedStatement,
    signatureData: payload.signatureData ?? null,
  });
  if (!sigCheck.success) {
    return NextResponse.json(
      { error: sigCheck.error.issues[0]?.message || 'Valid signature is required.' },
      { status: 400 }
    );
  }

  const { data: quizRow } = await admin
    .from('quizzes')
    .select('id, questions')
    .eq('module_version_id', currentVersion.id)
    .maybeSingle();

  const hasQuiz = Boolean(quizRow && sanitizeQuizForDriver(quizRow.questions).length > 0);
  const canCertify = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: existingProgress?.content_reviewed_at ?? null,
    hasQuiz,
    quizPassedAt: existingProgress?.quiz_passed_at ?? null,
    linksOpened: Array.isArray(existingProgress?.links_opened) ? existingProgress.links_opened : [],
    moduleNumber: mod.module_number,
  });

  if (!canCertify.allowed) {
    return NextResponse.json(
      { error: canCertify.reason || 'Module requirements are incomplete.' },
      { status: 409 }
    );
  }

  const exactStatement =
    currentVersion.acknowledgement_statement?.trim() ||
    `I certify that I have reviewed and understood ${currentVersion.title} (Version ${currentVersion.version_number}).`;

  const { data: ack, error: ackError } = await admin
    .from('acknowledgements')
    .insert({
      user_id: session.userId,
      object_type: 'module_version',
      object_id: currentVersion.id,
      object_version: String(currentVersion.version_number),
      exact_statement: exactStatement,
      signature_name: sigCheck.data.signatureName,
      signature_data: sigCheck.data.signatureData ?? null,
      source_metadata: {
        moduleSlug: mod.slug,
        moduleNumber: mod.module_number,
        ipHashPrefix: ip.slice(0, 8),
      },
      status: 'recorded',
    })
    .select('id, signed_at')
    .single();

  if (ackError || !ack) {
    return NextResponse.json(
      { error: ackError?.message || 'Unable to record acknowledgement signature.' },
      { status: 500 }
    );
  }

  const { error: progError } = await admin.from('progress').upsert(
    {
      driver_id: driverRecord.id,
      module_id: mod.id,
      module_version_id: currentVersion.id,
      status: existingProgress?.status === 'verified' ? 'verified' : 'completed',
      started_at: existingProgress?.started_at || nowIso,
      content_reviewed_at: existingProgress?.content_reviewed_at || nowIso,
      driver_certified_at: nowIso,
    },
    { onConflict: 'driver_id,module_id' }
  );

  if (progError) {
    return NextResponse.json({ error: progError.message }, { status: 500 });
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'academy_module_certified',
    entityType: 'acknowledgements',
    entityId: ack.id,
    metadata: { moduleSlug: mod.slug, moduleVersionId: currentVersion.id },
    ip,
  });

  return NextResponse.json({
    ok: true,
    acknowledgementId: ack.id,
    signedAt: ack.signed_at,
    message: 'Module completion and electronic signature recorded.',
  });
}
