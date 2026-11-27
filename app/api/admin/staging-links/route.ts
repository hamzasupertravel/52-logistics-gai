import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getRequestSiteUrl, hasSmtpConfig, isStaging } from '@/lib/env';
import { generateSecureToken, hashToken } from '@/lib/security/tokens';
import { recordAuditEvent } from '@/lib/audit';
import {
  renderAndSendTemplateEmail,
  sendPlatformEmail,
  SMTP_NOT_CONFIGURED_REASON,
} from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';

const portalInviteSchema = z.object({
  action: z.literal('portal_invite'),
  email: z.string().trim().email('Enter a valid recipient email address.'),
  fullName: z.string().trim().min(2, 'Enter the recipient full name.').max(120),
  targetRole: z.enum(['driver', 'recruiter', 'content_manager', 'admin']).default('driver'),
  authorizedManagement: z.boolean().default(false),
  expiresInHours: z.coerce.number().int().min(1).max(168).default(72),
});

const passwordResetSchema = z.object({
  action: z.literal('password_reset'),
  email: z.string().trim().email('Enter a valid account email address.'),
});

const requestSchema = z.discriminatedUnion('action', [
  portalInviteSchema,
  passwordResetSchema,
]);

export async function POST(request: NextRequest) {
  // Hard environment gate: staging link generation must NEVER work in production
  if (!isStaging()) {
    return NextResponse.json(
      { error: 'Staging test link generation is disabled in production.' },
      { status: 403 }
    );
  }

  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid link generation parameters.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Supabase admin client is unavailable.' },
      { status: 503 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const siteUrl = getRequestSiteUrl(request);

  if (parsed.data.action === 'portal_invite') {
    const email = parsed.data.email.toLowerCase();
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + parsed.data.expiresInHours * 60 * 60 * 1000
    ).toISOString();

    const { data: invite, error: insertError } = await admin
      .from('user_invitations')
      .insert({
        token_hash: tokenHash,
        email,
        full_name: parsed.data.fullName,
        target_role: parsed.data.targetRole,
        authorized_management: parsed.data.authorizedManagement,
        invited_by: session.userId,
        expires_at: expiresAt,
      })
      .select('id, expires_at')
      .single();

    if (insertError || !invite) {
      return NextResponse.json(
        { error: insertError?.message || 'Unable to create invitation token.' },
        { status: 500 }
      );
    }

    const inviteUrl = `${siteUrl}/auth/setup?token=${rawToken}`;
    const templateDef = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'portal_invitation')!;

    // Audit log records generation metadata ONLY — NEVER store the raw token or link
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_generated_staging_invite_link',
      entityType: 'user_invitations',
      entityId: invite.id,
      metadata: {
        recipientEmail: email,
        targetRole: parsed.data.targetRole,
        expiresAt: invite.expires_at,
        stagingFallback: true,
        singleUse: true,
      },
      ip,
    });

    const mailResult = await renderAndSendTemplateEmail({
      eventKey: 'portal_invitation',
      to: email,
      recipientRef: invite.id,
      fallbackSubject: templateDef.defaultSubject,
      fallbackBody: templateDef.defaultBody,
      variables: {
        expires_at: invite.expires_at,
        setup_url: hasSmtpConfig() ? inviteUrl : '[DEFERRED_SMTP]',
        support_email: 'office@52logisticsinc.com',
      },
      isStagingTestRecipient: true,
    });

    return NextResponse.json({
      ok: true,
      action: 'portal_invite',
      link: inviteUrl,
      expiresAt: invite.expires_at,
      singleUse: true,
      emailDelivered: mailResult.ok,
      emailNotice: mailResult.ok
        ? 'Invitation email delivered.'
        : mailResult.error || SMTP_NOT_CONFIGURED_REASON,
    });
  }

  // action === 'password_reset'
  const email = parsed.data.email.toLowerCase();
  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, account_status')
    .eq('email', email)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json(
      { error: 'No user profile exists for that email address yet. Issue a Portal Invitation first.' },
      { status: 404 }
    );
  }

  if (profile.account_status !== 'active') {
    return NextResponse.json(
      {
        error:
          'Account is not active (status: ' +
          profile.account_status +
          '). Issue a Portal Invitation instead of a password reset.',
      },
      { status: 400 }
    );
  }

  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: {
      redirectTo: `${siteUrl}/auth/reset-password`,
    },
  });

  const tokenHash = linkData?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    return NextResponse.json(
      { error: linkError?.message || 'Unable to generate password recovery token.' },
      { status: 500 }
    );
  }

  const resetUrl = `${siteUrl}/auth/reset-password?token_hash=${encodeURIComponent(
    tokenHash
  )}&type=recovery`;

  // Audit log records generation metadata ONLY — NEVER store the raw token or link
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_generated_staging_reset_link',
    entityType: 'profiles',
    entityId: profile.id,
    metadata: {
      targetEmail: email,
      stagingFallback: true,
      singleUse: true,
    },
    ip,
  });

  let emailDelivered = false;
  let emailNotice = SMTP_NOT_CONFIGURED_REASON;
  if (!hasSmtpConfig()) {
    await sendPlatformEmail({
      eventKey: 'password_reset',
      to: email,
      recipientRef: profile.id,
      subject: 'Reset your 52 Logistics password',
      text: 'SMTP not configured.',
      isStagingTestRecipient: true,
    });
  } else {
    emailNotice = 'Generated recovery link in Staging Testing Panel (email delivery skipped).';
    emailDelivered = false;
  }

  return NextResponse.json({
    ok: true,
    action: 'password_reset',
    link: resetUrl,
    singleUse: true,
    emailDelivered,
    emailNotice,
  });
}
