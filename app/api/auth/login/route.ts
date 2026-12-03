import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hasSupabaseConfig } from '@/lib/env';
import {
  getHomeRouteForRole,
  isMfaRequiredForRole,
  isProfileActive,
  type AccountStatus,
  type AppRole,
} from '@/lib/domain/rules';
import { recordAuditEvent } from '@/lib/audit';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

export async function POST(request: NextRequest) {
  try {
    if (!hasSupabaseConfig()) {
      return NextResponse.json(
        {
          error:
            'Authentication is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in Secrets.',
        },
        { status: 503 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid credentials format.' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

    const admin = createSupabaseAdminClient();
    if (admin) {
      try {
        const { data: allowed } = await admin.rpc('check_rate_limit', {
          p_key: `login:${ip}:${email}`,
          p_max: 10,
          p_window_seconds: 900,
        });
        if (allowed === false) {
          return NextResponse.json(
            { error: 'Too many sign-in attempts. Wait 15 minutes and try again.' },
            { status: 429 }
          );
        }
      } catch (rateErr) {
        console.error('Rate limit check error during login:', rateErr);
      }
    }

    const supabase = await createSupabaseServerClient({ ignoreIncomingSession: true });
    if (!supabase) {
      return NextResponse.json({ error: 'Supabase client unavailable.' }, { status: 503 });
    }

    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (authError || !authData.user) {
      try {
        await recordAuditEvent({
          actorEmail: email,
          action: 'auth_login_failed',
          entityType: 'auth',
          reason: authError?.message || 'Invalid credentials',
          ip,
        });
      } catch (auditErr) {
        console.error('Audit log error on failed login:', auditErr);
      }
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    // Fetch authoritative profile
    const profileClient = admin ?? supabase;
    const { data: profile, error: profileError } = await profileClient
      .from('profiles')
      .select('id, email, role, account_status, authorized_management, expires_at')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (profileError) {
      console.error('Profile lookup error after sign-in:', profileError);
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: `Unable to load portal profile: ${profileError.message}` },
        { status: 500 }
      );
    }

    if (!profile) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: 'No active portal profile exists for this account. Contact an administrator.' },
        { status: 403 }
      );
    }

    const subject = {
      role: profile.role as AppRole,
      accountStatus: profile.account_status as AccountStatus,
      authorizedManagement: Boolean(profile.authorized_management),
      expiresAt: profile.expires_at as string | null,
    };

    if (!isProfileActive(subject)) {
      await supabase.auth.signOut();
      try {
        await recordAuditEvent({
          actorId: profile.id,
          actorEmail: profile.email,
          actorRole: subject.role,
          action: 'auth_login_blocked_inactive',
          entityType: 'profiles',
          entityId: profile.id,
          ip,
        });
      } catch (auditErr) {
        console.error('Audit log error on inactive login:', auditErr);
      }
      return NextResponse.json(
        {
          error:
            subject.accountStatus === 'inactive_disabled'
              ? 'This account has been disabled. Contact 52 Logistics administration.'
              : 'This account is not active or has expired.',
        },
        { status: 403 }
      );
    }

    if (admin) {
      await admin
        .from('profiles')
        .update({ last_login_at: new Date().toISOString() })
        .eq('id', profile.id);
    }

    const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const needsMfa = isMfaRequiredForRole(subject.role) && aalData?.currentLevel !== 'aal2';

    try {
      await recordAuditEvent({
        actorId: profile.id,
        actorEmail: profile.email,
        actorRole: subject.role,
        action: 'auth_login_success',
        entityType: 'profiles',
        entityId: profile.id,
        metadata: { needsMfa },
        ip,
      });
    } catch (auditErr) {
      console.error('Audit log error on successful login:', auditErr);
    }

    return NextResponse.json({
      ok: true,
      redirectTo: needsMfa ? '/auth/mfa' : getHomeRouteForRole(subject.role),
      role: subject.role,
      needsMfa,
    });
  } catch (err) {
    console.error('Unhandled login route error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Sign-in service error: ${err.message}`
            : 'Unexpected server error while signing in.',
      },
      { status: 500 }
    );
  }
}
