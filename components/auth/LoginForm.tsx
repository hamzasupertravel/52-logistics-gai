'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  getHomeRouteForRole,
  isMfaRequiredForRole,
  isProfileActive,
  type AccountStatus,
  type AppRole,
} from '@/lib/domain/rules';

export function LoginForm({
  supabaseConfigured,
  initialError,
}: {
  supabaseConfigured: boolean;
  initialError?: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError || null);

  async function tryDirectSupabaseSignIn(): Promise<boolean> {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return false;

    try {
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError || !authData.user) {
        setErrorMessage('Invalid email or password.');
        setSubmitting(false);
        return true;
      }

      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('id, role, account_status, authorized_management, expires_at')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileErr || !profile) {
        toast.success('Signed in. Completing verification...');
        window.location.assign('/auth/mfa?check=1');
        return true;
      }

      const role = profile.role as AppRole;
      const active = isProfileActive({
        role,
        accountStatus: profile.account_status as AccountStatus,
        authorizedManagement: Boolean(profile.authorized_management),
        expiresAt: profile.expires_at as string | null,
      });

      if (!active) {
        await supabase.auth.signOut();
        setErrorMessage(
          profile.account_status === 'inactive_disabled'
            ? 'This account has been disabled. Contact 52 Logistics administration.'
            : 'This account is not active or has expired.'
        );
        setSubmitting(false);
        return true;
      }

      const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const needsMfa = isMfaRequiredForRole(role) && aalData?.currentLevel !== 'aal2';
      toast.success(needsMfa ? 'Verify two-factor authentication.' : 'Signed in.');
      window.location.assign(needsMfa ? '/auth/mfa?check=1' : getHomeRouteForRole(role));
      return true;
    } catch (err) {
      console.error('Direct Supabase sign-in error:', err);
      setErrorMessage('Unable to reach authentication service. Refresh the page and try again.');
      setSubmitting(false);
      return true;
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (!supabaseConfigured) {
      setErrorMessage(
        'Supabase authentication is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in Secrets to enable sign-in.'
      );
      return;
    }

    if (!email.trim() || !password) {
      setErrorMessage('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);

    let res: Response | null = null;
    try {
      res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ email: email.trim(), password }),
      });
    } catch (err) {
      console.warn('Sign-in network error, trying direct auth:', err);
      const handled = await tryDirectSupabaseSignIn();
      if (!handled) {
        setErrorMessage(
          'Unable to reach the sign-in service. Check your connection or Supabase configuration.'
        );
        setSubmitting(false);
      }
      return;
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      // Upstream preview proxy returned HTML (e.g., Cloud Run SSO refresh); fall back to direct Supabase auth
      const handled = await tryDirectSupabaseSignIn();
      if (!handled) {
        setErrorMessage(
          `Sign-in service returned an unexpected response (HTTP ${res.status}). Refresh the page and try again.`
        );
        setSubmitting(false);
      }
      return;
    }

    let data: {
      ok?: boolean;
      error?: string;
      redirectTo?: string;
      needsMfa?: boolean;
    };
    try {
      data = await res.json();
    } catch {
      const handled = await tryDirectSupabaseSignIn();
      if (!handled) {
        setErrorMessage(`Invalid server response (HTTP ${res.status}). Refresh and try again.`);
        setSubmitting(false);
      }
      return;
    }

    if (!res.ok) {
      setErrorMessage(data.error || 'Sign-in failed.');
      setSubmitting(false);
      return;
    }

    toast.success(data.needsMfa ? 'Verify two-factor authentication.' : 'Signed in.');
    const targetUrl =
      data.redirectTo === '/auth/mfa' ? '/auth/mfa?check=1' : data.redirectTo || '/portal';
    window.location.assign(targetUrl);
  }

  return (
    <div className="space-y-5">
      {!supabaseConfigured && (
        <div
          role="alert"
          className="border border-[#B45309]/40 bg-[#FEF3C7] p-3.5 text-xs leading-relaxed text-[#0E0B1F]"
        >
          <p className="font-semibold">Supabase authentication not yet configured</p>
          <p className="mt-1">
            Add <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code>,{' '}
            <code className="font-mono">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, and{' '}
            <code className="font-mono">SUPABASE_SECRET_KEY</code> in Secrets to enable live sign-in.
          </p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3.5 text-xs text-[#7F1D1D]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="auth-email" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
            Email Address
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="driver@52logisticsinc.com"
            className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor="auth-password"
              className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
            >
              Password
            </label>
            <Link
              href="/auth/forgot-password"
              className="text-xs font-medium text-[#200C78] hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <input
            id="auth-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting || !supabaseConfigured}
          className="cut-corner-br flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#F4640C] px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
        </button>
      </form>

      <div className="border-t border-[#DDD9CF] pt-4 text-xs leading-relaxed text-[#5C586E]">
        <p className="font-semibold text-[#0E0B1F]">Invitation-Only Access</p>
        <p className="mt-1">
          Public registration is disabled. Driver Portal and staff accounts are activated only
          through an official 52 Logistics setup invitation.
        </p>
        <p className="mt-2">
          Applying for a position?{' '}
          <Link href="/apply" className="font-semibold text-[#200C78] hover:underline">
            Complete the employment application
          </Link>{' '}
          without creating an account.
        </p>
      </div>
    </div>
  );
}
