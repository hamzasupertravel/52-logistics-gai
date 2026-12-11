import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getRequestSiteUrl, hasSmtpConfig, hasSupabaseAdminConfig } from '@/lib/env';
import { sendPlatformEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { recordAuditEvent } from '@/lib/audit';
import { type AccountStatus, type AppRole, isProfileActive } from '@/lib/domain/rules';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

export async function POST(request: NextRequest) {
  if (!hasSupabaseAdminConfig()) {
    return NextResponse.json(
      { error: 'Password recovery requires Supabase server configuration in Secrets.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  }

  const email = parsed.data.email.toLowerCase();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const admin = createSupabaseAdminClient()!;

  const { data: allowed } = await admin.rpc('check_rate_limit', {
    p_key: `pwreset:${ip}`,
    p_max: 5,
    p_window_seconds: 900,
  });
  if (allowed === false) {
    return NextResponse.json(
      { error: 'Too many reset requests. Wait 15 minutes and try again.' },
      { status: 429 }
    );
  }

  // Do NOT rely on Supabase built-in email; check active profile and generate link server-side
  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, role, account_status, authorized_management, expires_at')
    .eq('email', email)
    .maybeSingle();

  if (!hasSmtpConfig()) {
    // Log attempt as 'Not sent: SMTP not configured' without exposing link or leaking account existence
    await sendPlatformEmail({
      eventKey: 'password_reset',
      to: email,
      recipientRef: profile?.id ?? 'unmatched',
      subject: 'Reset your 52 Logistics password',
      text: 'SMTP not configured.',
    });

    await recordAuditEvent({
      actorEmail: email,
      action: 'password_reset_deferred_no_smtp',
      entityType: 'auth',
      entityId: profile?.id ?? null,
      ip,
    });

    return NextResponse.json(
      {
        ok: false,
        emailDelivered: false,
        message:
          'Automated email delivery is not configured yet (Not sent: SMTP not configured). Ask an administrator to generate a recovery link or contact office@52logisticsinc.com.',
      },
      { status: 200 }
    );
  }

  const siteUrl = getRequestSiteUrl(request);
  const canRecover =
    profile &&
    isProfileActive({
      role: profile.role as AppRole,
      accountStatus: profile.account_status as AccountStatus,
      authorizedManagement: Boolean(profile.authorized_management),
      expiresAt: (profile.expires_at as string | null) ?? null,
    });
  if (canRecover) {
    const { data: linkData } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: {
        redirectTo: `${siteUrl}/auth/reset-password`,
      },
    });

    const tokenHash = linkData?.properties?.hashed_token;
    if (tokenHash) {
      const resetUrl = `${siteUrl}/auth/reset-password?token_hash=${encodeURIComponent(
        tokenHash
      )}&type=recovery`;

      const mailResult = await sendPlatformEmail({
        eventKey: 'password_reset',
        to: email,
        recipientRef: profile.id,
        subject: 'Reset your 52 Logistics password',
        text: `Use this link to set a new password for your 52 Logistics account (click the confirmation button on the page to complete the reset):\n\n${resetUrl}\n\nIf you did not request this reset, ignore this message or contact office@52logisticsinc.com.`,
      });

      await recordAuditEvent({
        actorId: profile.id,
        actorEmail: email,
        action: mailResult.ok ? 'password_reset_emailed' : 'password_reset_email_failed',
        entityType: 'auth',
        entityId: profile.id,
        metadata: { status: mailResult.status },
        ip,
      });

      if (!mailResult.ok) {
        return NextResponse.json({
          ok: false,
          emailDelivered: false,
          message:
            mailResult.error === SMTP_NOT_CONFIGURED_REASON
              ? 'Not sent: SMTP not configured.'
              : 'Unable to deliver recovery email right now. Please contact office@52logisticsinc.com.',
        });
      }
    }
  }

  return NextResponse.json({
    ok: true,
    emailDelivered: true,
    message:
      'If an active account matches that email address, a password recovery email has been delivered.',
  });
}
