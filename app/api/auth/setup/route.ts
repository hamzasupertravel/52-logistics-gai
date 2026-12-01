import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hasSupabaseAdminConfig } from '@/lib/env';
import { hashToken } from '@/lib/security/tokens';
import { recordAuditEvent } from '@/lib/audit';

const setupSchema = z.object({
  token: z.string().min(20, 'Invalid setup token.'),
  fullName: z.string().trim().min(2, 'Enter your full legal name.'),
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters.')
    .regex(/[A-Z]/, 'Include at least one uppercase letter.')
    .regex(/[a-z]/, 'Include at least one lowercase letter.')
    .regex(/[0-9]/, 'Include at least one number.'),
});

export async function POST(request: NextRequest) {
  if (!hasSupabaseAdminConfig()) {
    return NextResponse.json(
      { error: 'Portal account activation requires Supabase server configuration in Secrets.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid setup input.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient()!;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  const { data: allowed } = await admin.rpc('check_rate_limit', {
    p_key: `setup:${ip}`,
    p_max: 10,
    p_window_seconds: 900,
  });
  if (allowed === false) {
    return NextResponse.json(
      { error: 'Too many setup attempts. Wait 15 minutes and try again.' },
      { status: 429 }
    );
  }

  const tokenHash = hashToken(parsed.data.token);

  const { data: invite, error: inviteError } = await admin
    .from('user_invitations')
    .select('*')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (inviteError || !invite) {
    return NextResponse.json(
      { error: 'This setup link is invalid or does not exist.' },
      { status: 404 }
    );
  }

  if (invite.revoked_at) {
    return NextResponse.json(
      { error: 'This invitation has been revoked. Contact 52 Logistics administration.' },
      { status: 410 }
    );
  }

  if (invite.consumed_at) {
    return NextResponse.json(
      { error: 'This single-use setup link has already been used. Sign in at /auth.' },
      { status: 410 }
    );
  }

  if (new Date(invite.expires_at) <= new Date()) {
    return NextResponse.json(
      { error: 'This invitation link has expired. Request a new invitation from administration.' },
      { status: 410 }
    );
  }

  // Atomically claim the single-use invitation BEFORE creating/updating the user to prevent concurrent replay
  const nowIso = new Date().toISOString();
  const { data: claimedInvite, error: claimError } = await admin
    .from('user_invitations')
    .update({ consumed_at: nowIso })
    .eq('id', invite.id)
    .is('consumed_at', null)
    .is('revoked_at', null)
    .select('*')
    .maybeSingle();

  if (claimError || !claimedInvite) {
    return NextResponse.json(
      { error: 'This single-use setup link has already been used. Sign in at /auth.' },
      { status: 410 }
    );
  }

  const releaseClaimOnFailure = async () => {
    await admin
      .from('user_invitations')
      .update({ consumed_at: null })
      .eq('id', invite.id)
      .eq('consumed_at', nowIso);
  };

  // Create or update auth user via secret admin client
  const { data: usersList } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const existingUser = usersList?.users.find(
    (u) => u.email?.toLowerCase() === String(invite.email).toLowerCase()
  );

  let userId: string;
  if (existingUser) {
    const { data: updated, error: updateErr } = await admin.auth.admin.updateUserById(
      existingUser.id,
      {
        password: parsed.data.password,
        email_confirm: true,
        ban_duration: 'none',
        user_metadata: { full_name: parsed.data.fullName },
      }
    );
    if (updateErr || !updated.user) {
      await releaseClaimOnFailure();
      return NextResponse.json(
        { error: updateErr?.message || 'Unable to update invited account.' },
        { status: 500 }
      );
    }
    userId = updated.user.id;
  } else {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: invite.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.fullName },
    });
    if (createErr || !created.user) {
      await releaseClaimOnFailure();
      return NextResponse.json(
        { error: createErr?.message || 'Unable to create invited account.' },
        { status: 500 }
      );
    }
    userId = created.user.id;
  }

  // Enforce explicit expiry for temp_developer accounts (never unbounded)
  let tempExpiresAt: string | null = null;
  if (invite.target_role === 'temp_developer') {
    const { data: existingProf } = await admin
      .from('profiles')
      .select('expires_at')
      .eq('id', userId)
      .maybeSingle();
    tempExpiresAt =
      existingProf?.expires_at ||
      new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }

  // Activate profile and assign invited role
  const { error: profileUpsertErr } = await admin.from('profiles').upsert({
    id: userId,
    email: String(invite.email).toLowerCase(),
    full_name: parsed.data.fullName,
    role: invite.target_role,
    account_status: 'active',
    authorized_management: Boolean(invite.authorized_management),
    ...(invite.target_role === 'temp_developer' ? { expires_at: tempExpiresAt } : {}),
  });

  if (profileUpsertErr) {
    await releaseClaimOnFailure();
    return NextResponse.json(
      { error: 'Unable to activate user profile.' },
      { status: 500 }
    );
  }

  if (invite.target_role === 'driver') {
    const { data: t170 } = await admin
      .from('terminals')
      .select('id, name, city, state')
      .eq('code', '170')
      .maybeSingle();

    await admin.from('drivers').upsert({
      id: userId,
      terminal_id: t170?.id ?? null,
      terminal: t170 ? `${t170.name} – ${t170.city}, ${t170.state}` : 'Terminal 170 – Lewisberry, PA',
      portal_invited_at: invite.created_at,
      portal_activated_at: nowIso,
      disabled_at: null,
      disabled_reason: null,
    });
  }

  await recordAuditEvent({
    actorId: userId,
    actorEmail: invite.email,
    actorRole: invite.target_role,
    action: 'invitation_setup_completed',
    entityType: 'user_invitations',
    entityId: invite.id,
    ip,
  });

  return NextResponse.json({
    ok: true,
    message: 'Your account is active. You may now sign in.',
    redirectTo: '/auth',
  });
}
