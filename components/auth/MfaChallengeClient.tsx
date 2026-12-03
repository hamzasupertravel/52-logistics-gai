'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getHomeRouteForRole, type AppRole } from '@/lib/domain/rules';

export function MfaChallengeClient({ role }: { role: AppRole }) {
  const [loading, setLoading] = useState(true);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [mode, setMode] = useState<'enroll' | 'verify'>('verify');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function initMfa() {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setErrorMessage('Supabase configuration missing.');
        setLoading(false);
        return;
      }

      const { data: factorsData, error: listErr } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;

      if (listErr) {
        const msg = listErr.message || '';
        if (/refresh token|session/i.test(msg)) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          if (!cancelled) {
            setErrorMessage('Your sign-in session expired. Please return to Sign In and try again.');
            setLoading(false);
          }
          return;
        }
        setErrorMessage(msg);
        setLoading(false);
        return;
      }

      const verifiedTotp = factorsData?.totp?.find((f) => f.status === 'verified');
      if (verifiedTotp) {
        setFactorId(verifiedTotp.id);
        setMode('verify');
        setLoading(false);
        return;
      }

      // Enroll a new TOTP factor (cleaning up any stale unverified factor first if needed)
      const unverified = factorsData?.totp?.find((f) => f.status !== 'verified');
      if (unverified) {
        await supabase.auth.mfa.unenroll({ factorId: unverified.id });
      }

      const { data: enrollData, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: '52 Logistics Authenticator',
      });

      if (cancelled) return;

      if (enrollErr || !enrollData) {
        setErrorMessage(enrollErr?.message || 'Unable to start authenticator enrollment.');
        setLoading(false);
        return;
      }

      setFactorId(enrollData.id);
      setQrCode(enrollData.totp.qr_code);
      setSecret(enrollData.totp.secret);
      setMode('enroll');
      setLoading(false);
    }

    initMfa();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMessage('Enter the 6-digit code from your authenticator app.');
      return;
    }
    if (!factorId) {
      setErrorMessage('Authenticator factor not ready.');
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    setSubmitting(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: cleaned,
    });

    if (error) {
      setErrorMessage(error.message || 'Verification code invalid. Try again.');
      setSubmitting(false);
      return;
    }

    toast.success('Two-factor authentication verified.');
    window.location.assign(getHomeRouteForRole(role));
  }

  async function handleSignOut() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    window.location.assign('/auth');
  }

  if (loading) {
    return <p className="text-sm text-[#5C586E]">Preparing authenticator verification...</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 border border-[#200C78]/20 bg-[#FFFFFF] p-3 text-xs text-[#0E0B1F]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
        <span>
          TOTP Multi-Factor Authentication is mandatory for administrators and recruiters.
        </span>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {mode === 'enroll' && qrCode && (
        <div className="space-y-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#200C78]">
            Step 1: Scan QR Code
          </p>
          <p className="text-xs text-[#5C586E]">
            Scan this code in your authenticator app (1Password, Google Authenticator, or Microsoft
            Authenticator).
          </p>
          <div className="flex justify-center bg-[#FFFFFF] p-2">
            {/* Data URI SVG returned by Supabase MFA enroll */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrCode} alt="TOTP MFA enrollment QR code" className="h-44 w-44" />
          </div>
          {secret && (
            <div className="border-t border-[#DDD9CF] pt-2.5">
              <p className="text-[11px] text-[#5C586E]">Manual entry key:</p>
              <p className="mt-0.5 break-all font-mono text-xs font-semibold text-[#0E0B1F]">
                {secret}
              </p>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleVerify} className="space-y-4">
        <div>
          <label
            htmlFor="mfa-code"
            className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
          >
            6-Digit Authenticator Code
          </label>
          <input
            id="mfa-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="000000"
            className="mt-1.5 min-h-[46px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 font-mono text-lg tracking-widest text-[#0E0B1F] tabular-nums"
          />
        </div>

        <button
          type="submit"
          disabled={submitting || !factorId}
          className="cut-corner-br flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#F4640C] px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824] disabled:opacity-50"
        >
          {mode === 'enroll' ? (
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{submitting ? 'Verifying...' : 'Verify Code'}</span>
        </button>
      </form>

      <button
        type="button"
        onClick={handleSignOut}
        className="w-full py-2 text-center text-xs font-medium text-[#5C586E] hover:text-[#0E0B1F] hover:underline"
      >
        Sign out and use a different account
      </button>
    </div>
  );
}
