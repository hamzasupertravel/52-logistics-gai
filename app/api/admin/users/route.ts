import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  adminUserInviteSchema,
  adminUserRevokeInviteSchema,
  adminUserUpdateSchema,
} from '@/lib/admin/validation';
import { generateSecureToken, hashToken } from '@/lib/security/tokens';
import { getRequestSiteUrl, hasSmtpConfig, isStaging } from '@/lib/env';
import { renderAndSendTemplateEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminUserInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid invitation payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.targetRole === 'temp_developer' && !d.expiresAt) {
    return NextResponse.json(
      { error: 'Temporary Developer accounts require an explicit expiration timestamp.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const email = d.email.toLowerCase();
  const rawToken = generateSecureToken(32);
  const tokenHash = hashToken(rawToken);
  const inviteExpiresAt = new Date(
    Date.now() + d.inviteExpiresInHours * 60 * 60 * 1000
  ).toISOString();

  const { data: invite, error } = await admin
    .from('user_invitations')
    .insert({
      token_hash: tokenHash,
      email,
      full_name: d.fullName,
      target_role: d.targetRole,
      authorized_management: d.authorizedManagement,
      invited_by: session.userId,
      expires_at: inviteExpiresAt,
    })
    .select('id, email, target_role, expires_at')
    .single();

  if (error || !invite) {
    return NextResponse.json(
      { error: error?.message || 'Unable to create user invitation.' },
      { status: 500 }
    );
  }

  const siteUrl = getRequestSiteUrl(request);
  const setupUrl = `${siteUrl}/auth/setup?token=${rawToken}`;
  const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'portal_invitation')!;

  const mailRes = await renderAndSendTemplateEmail({
    eventKey: 'portal_invitation',
    to: email,
    recipientRef: invite.id,
    fallbackSubject: tpl.defaultSubject,
    fallbackBody: tpl.defaultBody,
    variables: {
      expires_at: invite.expires_at,
      setup_url: hasSmtpConfig() ? setupUrl : '[DEFERRED_SMTP]',
      support_email: 'office@52logisticsinc.com',
    },
  });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_user_invited',
    entityType: 'user_invitations',
    entityId: invite.id,
    metadata: {
      recipientEmail: email,
      targetRole: d.targetRole,
      authorizedManagement: d.authorizedManagement,
      expiresAt: invite.expires_at,
      tempAccountExpiresAt: d.expiresAt ?? null,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    invitation: invite,
    // Only expose single-use link directly on screen in APP_ENV=staging
    stagingSetupUrl: isStaging() ? setupUrl : null,
    emailDelivered: mailRes.ok,
    emailNotice: mailRes.ok ? 'Invitation email sent.' : mailRes.error || SMTP_NOT_CONFIGURED_REASON,
  });
}

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminUserUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid user update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.userId === session.userId && (d.role !== 'admin' || d.accountStatus !== 'active')) {
    return NextResponse.json(
      { error: 'Administrators cannot demote or disable their own active admin account.' },
      { status: 400 }
    );
  }

  if (d.role === 'temp_developer' && !d.expiresAt) {
    return NextResponse.json(
      { error: 'Temporary Developer accounts require an expiration timestamp.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: updated, error } = await admin
    .from('profiles')
    .update({
      role: d.role,
      account_status: d.accountStatus,
      authorized_management: d.authorizedManagement,
      expires_at: d.expiresAt ?? null,
    })
    .eq('id', d.userId)
    .select('id, email, full_name, role, account_status, authorized_management, expires_at')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message || 'Unable to update user.' }, { status: 500 });
  }

  // Ensure driver row exists if promoted/assigned driver role; revoke sessions immediately if disabled
  if (d.role === 'driver' && d.accountStatus === 'active') {
    await admin
      .from('drivers')
      .upsert(
        { id: d.userId, terminal: 'FedEx – Harrisburg, Terminal 170', disabled_at: null, disabled_reason: null },
        { onConflict: 'id' }
      );
  }

  if (d.accountStatus === 'inactive_disabled') {
    await admin
      .from('drivers')
      .update({ disabled_at: new Date().toISOString(), disabled_reason: d.reason })
      .eq('id', d.userId);
    try {
      await admin.auth.admin.signOut(d.userId, 'global');
    } catch {
      // Guard & RLS enforce immediately
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_user_role_or_status_updated',
    entityType: 'profiles',
    entityId: updated.id,
    reason: d.reason,
    metadata: {
      targetEmail: updated.email,
      role: updated.role,
      accountStatus: updated.account_status,
      authorizedManagement: updated.authorized_management,
      expiresAt: updated.expires_at,
    },
    ip,
  });

  return NextResponse.json({ ok: true, user: updated });
}

export async function DELETE(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminUserRevokeInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid revoke payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: revoked, error } = await admin
    .from('user_invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', parsed.data.invitationId)
    .is('consumed_at', null)
    .select('id, email')
    .single();

  if (error || !revoked) {
    return NextResponse.json({ error: 'Pending invitation not found.' }, { status: 404 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_user_invitation_revoked',
    entityType: 'user_invitations',
    entityId: revoked.id,
    reason: parsed.data.reason || 'Revoked by administrator',
    metadata: { recipientEmail: revoked.email },
    ip,
  });

  return NextResponse.json({ ok: true });
}
