import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hasSupabaseConfig } from '@/lib/env';
import { type AccountStatus, type AppRole, isProfileActive } from '@/lib/domain/rules';

const resetSchema = z.object({
  tokenHash: z.string().optional(),
  code: z.string().optional(),
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters.')
    .regex(/[A-Z]/, 'Include at least one uppercase letter.')
    .regex(/[a-z]/, 'Include at least one lowercase letter.')
    .regex(/[0-9]/, 'Include at least one number.'),
});

export async function POST(request: NextRequest) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json(
      { error: 'Password update requires Supabase configuration in Secrets.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid password format.' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient({
    ignoreIncomingSession: Boolean(parsed.data.tokenHash || parsed.data.code),
  });
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase unavailable.' }, { status: 503 });
  }

  if (parsed.data.tokenHash) {
    const { error: otpError } = await supabase.auth.verifyOtp({
      token_hash: parsed.data.tokenHash,
      type: 'recovery',
    });
    if (otpError) {
      return NextResponse.json(
        { error: 'Recovery link is invalid or expired. Request a new reset link.' },
        { status: 400 }
      );
    }
  } else if (parsed.data.code) {
    const { error: codeError } = await supabase.auth.exchangeCodeForSession(parsed.data.code);
    if (codeError) {
      return NextResponse.json(
        { error: 'Recovery code is invalid or expired. Request a new reset link.' },
        { status: 400 }
      );
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No valid recovery session found. Open the reset link from your email again.' },
      { status: 401 }
    );
  }

  interface ResetProfileRow {
    role: AppRole;
    account_status: AccountStatus;
    authorized_management: boolean;
    expires_at: string | null;
  }

  let profileRow: ResetProfileRow | null = null;

  const { data: ownProfile } = await supabase
    .from('profiles')
    .select('role, account_status, authorized_management, expires_at')
    .eq('id', user.id)
    .maybeSingle();

  profileRow = (ownProfile as ResetProfileRow | null) ?? null;

  if (!profileRow) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { data: adminProfile } = await admin
        .from('profiles')
        .select('role, account_status, authorized_management, expires_at')
        .eq('id', user.id)
        .maybeSingle();
      profileRow = (adminProfile as ResetProfileRow | null) ?? null;
    }
  }

  if (
    !profileRow ||
    !isProfileActive({
      role: profileRow.role,
      accountStatus: profileRow.account_status,
      authorizedManagement: Boolean(profileRow.authorized_management),
      expiresAt: profileRow.expires_at ?? null,
    })
  ) {
    await supabase.auth.signOut();
    return NextResponse.json(
      {
        error:
          profileRow?.account_status === 'inactive_disabled'
            ? 'Account is disabled. Contact 52 Logistics administration.'
            : 'Account access is inactive or expired. Contact 52 Logistics administration.',
      },
      { status: 403 }
    );
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (updateError) {
    return NextResponse.json(
      { error: updateError.message || 'Unable to update password.' },
      { status: 400 }
    );
  }

  await supabase.auth.signOut();

  return NextResponse.json({
    ok: true,
    message: 'Password updated. Sign in with your new password.',
    redirectTo: '/auth',
  });
}
