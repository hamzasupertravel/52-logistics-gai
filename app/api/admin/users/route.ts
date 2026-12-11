import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  assertOwnerSafeguards,
  disableUserAccess,
  type DisabledProfileRow,
} from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import {
  adminUserBulkDisableSchema,
  adminUserInviteSchema,
  adminUserRevokeInviteSchema,
  adminUserUpdateSchema,
} from '@/lib/admin/validation';
import { generateSecureToken, hashToken } from '@/lib/security/tokens';
import { getRequestSiteUrl, hasSmtpConfig, isStaging } from '@/lib/env';
import { renderAndSendTemplateEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';

export interface BulkDisableUserResult {
  userId: string;
  status: 'disabled' | 'already_disabled' | 'failed';
  error?: string;
}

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

  const action =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).action
      : undefined;

  if (action === 'bulk_disable') {
    if (!session.authorizedManagement) {
      return NextResponse.json(
        { error: 'Only authorized management can disable users in bulk.' },
        { status: 403 }
      );
    }

    const parsedBulk = adminUserBulkDisableSchema.safeParse(body);
    if (!parsedBulk.success) {
      return NextResponse.json(
        { error: parsedBulk.error.issues[0]?.message || 'Invalid bulk disable payload.' },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
    }

    const { data: allowed } = await admin.rpc('check_rate_limit', {
      p_key: `bulk_disable:${session.userId}`,
      p_max: 5,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json(
        { error: 'Bulk deactivation rate limit exceeded (max 5 requests per hour). Try again later.' },
        { status: 429 }
      );
    }

    const { userIds, reason } = parsedBulk.data;
    const safeguard = await assertOwnerSafeguards(admin, {
      targetUserIds: userIds,
      actorId: session.userId,
    });
    if (!safeguard.ok) {
      return NextResponse.json({ error: safeguard.error }, { status: safeguard.status });
    }

    const { data: existingProfiles, error: fetchErr } = await admin
      .from('profiles')
      .select('id, email, full_name, role, account_status, authorized_management, expires_at')
      .in('id', userIds);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    const profileMap = new Map<string, DisabledProfileRow>();
    for (const row of (existingProfiles ?? []) as DisabledProfileRow[]) {
      profileMap.set(row.id, row);
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const results: BulkDisableUserResult[] = [];

    for (const targetUserId of userIds) {
      const existing = profileMap.get(targetUserId);
      if (!existing) {
        results.push({
          userId: targetUserId,
          status: 'failed',
          error: 'User profile not found.',
        });
        continue;
      }

      if (existing.account_status === 'inactive_disabled') {
        results.push({
          userId: targetUserId,
          status: 'already_disabled',
        });
        continue;
      }

      const disableRes = await disableUserAccess(admin, {
        userId: targetUserId,
        disabledReason: reason,
      });

      if (!disableRes.ok || !disableRes.user) {
        results.push({
          userId: targetUserId,
          status: 'failed',
          error: disableRes.ok ? 'Unable to disable user.' : disableRes.error,
        });
        continue;
      }

      await recordAuditEvent({
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin_user_access_disabled',
        entityType: 'profiles',
        entityId: disableRes.user.id,
        reason,
        metadata: {
          targetEmail: disableRes.user.email,
          previousStatus: existing.account_status,
          role: disableRes.user.role,
          accountStatus: disableRes.user.account_status,
          authorizedManagement: disableRes.user.authorized_management,
          expiresAt: disableRes.user.expires_at,
          bulk: true,
        },
        ip,
      });

      results.push({
        userId: targetUserId,
        status: 'disabled',
      });
    }

    const disabledCount = results.filter((r) => r.status === 'disabled').length;
    const alreadyDisabledCount = results.filter((r) => r.status === 'already_disabled').length;
    const failedCount = results.filter((r) => r.status === 'failed').length;

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_users_bulk_disabled',
      entityType: 'profiles',
      entityId: null,
      reason,
      metadata: {
        count: disabledCount,
        requestedCount: userIds.length,
        alreadyDisabledCount,
        failedCount,
        userIds,
      },
      ip,
    });

    return NextResponse.json({
      ok: failedCount === 0,
      results,
    });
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

  const { data: existingProfile } = await admin
    .from('profiles')
    .select('id, role, account_status, authorized_management')
    .eq('id', d.userId)
    .maybeSingle();

  if (!existingProfile) {
    return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
  }

  const shouldCheckOwnerSafeguards =
    d.accountStatus === 'inactive_disabled' ||
    d.role !== 'admin' ||
    (d.userId === session.userId && d.accountStatus !== 'active') ||
    (existingProfile.role === 'admin' &&
      Boolean(existingProfile.authorized_management) &&
      !d.authorizedManagement);

  if (shouldCheckOwnerSafeguards) {
    const safeguard = await assertOwnerSafeguards(admin, {
      targetUserIds: [d.userId],
      actorId: session.userId,
    });
    if (!safeguard.ok) {
      return NextResponse.json({ error: safeguard.error }, { status: safeguard.status });
    }
  }

  if (d.accountStatus === 'active' && existingProfile.account_status === 'inactive_disabled') {
    if (!session.authorizedManagement) {
      return NextResponse.json(
        { error: 'Only authorized management can re-enable a user' },
        { status: 403 }
      );
    }
  }

  let updated: DisabledProfileRow | null = null;

  if (d.accountStatus === 'inactive_disabled') {
    const disabledRes = await disableUserAccess(admin, {
      userId: d.userId,
      disabledReason: d.reason,
      profileUpdates: {
        role: d.role,
        authorized_management: d.authorizedManagement,
        expires_at: d.expiresAt ?? null,
      },
    });
    if (!disabledRes.ok || !disabledRes.user) {
      return NextResponse.json(
        { error: disabledRes.ok ? 'Unable to update user.' : disabledRes.error },
        { status: disabledRes.ok ? 500 : disabledRes.status }
      );
    }
    updated = disabledRes.user;
  } else {
    if (d.accountStatus === 'active' && existingProfile.account_status === 'inactive_disabled') {
      const { error: unbanErr } = await admin.auth.admin.updateUserById(d.userId, {
        ban_duration: 'none',
      });
      if (unbanErr) {
        return NextResponse.json(
          { error: `Failed to restore user sign-in access: ${unbanErr.message}` },
          { status: 500 }
        );
      }
    }

    const { data: updProfile, error } = await admin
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

    if (error || !updProfile) {
      return NextResponse.json({ error: error?.message || 'Unable to update user.' }, { status: 500 });
    }
    updated = updProfile as DisabledProfileRow;

    // Ensure driver row exists if active driver; preserve terminal assignment on restore
    if (d.role === 'driver' && d.accountStatus === 'active') {
      const { data: existingDriver } = await admin
        .from('drivers')
        .select('id')
        .eq('id', d.userId)
        .maybeSingle();

      if (existingDriver) {
        const { error: drvUpdErr } = await admin
          .from('drivers')
          .update({ disabled_at: null, disabled_reason: null })
          .eq('id', d.userId);
        if (drvUpdErr) {
          return NextResponse.json({ error: drvUpdErr.message }, { status: 500 });
        }
      } else {
        const { data: t170 } = await admin
          .from('terminals')
          .select('id, name')
          .eq('code', '170')
          .eq('is_active', true)
          .maybeSingle();
        const { error: drvInsErr } = await admin.from('drivers').insert({
          id: d.userId,
          terminal_id: t170?.id ?? null,
          terminal: t170?.name ?? 'Terminal not assigned yet',
          disabled_at: null,
          disabled_reason: null,
        });
        if (drvInsErr) {
          return NextResponse.json({ error: drvInsErr.message }, { status: 500 });
        }
      }
    } else if (existingProfile.account_status === 'inactive_disabled' && d.accountStatus === 'active') {
      await admin
        .from('drivers')
        .update({ disabled_at: null, disabled_reason: null })
        .eq('id', d.userId);
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const auditAction =
    d.accountStatus === 'inactive_disabled'
      ? 'admin_user_access_disabled'
      : existingProfile.account_status === 'inactive_disabled' && d.accountStatus === 'active'
      ? 'admin_user_access_restored'
      : 'admin_user_role_or_status_updated';

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: auditAction,
    entityType: 'profiles',
    entityId: updated.id,
    reason: d.reason,
    metadata: {
      targetEmail: updated.email,
      previousStatus: existingProfile.account_status,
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
