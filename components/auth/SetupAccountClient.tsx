'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

export function SetupAccountClient({ token }: { token: string }) {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  if (!token) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="flex items-start gap-2.5 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3.5 text-xs text-[#7F1D1D]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            No setup token was provided. Open the invitation link sent to your email or contact
            office@52logisticsinc.com.
          </span>
        </div>
        <Link
          href="/auth"
          className="inline-flex min-h-[44px] w-full items-center justify-center bg-[#200C78] px-4 py-2 text-sm font-semibold text-[#F7F6F2]"
        >
          Return to Sign In
        </Link>
      </div>
    );
  }

  if (completed) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 border border-[#15803D]/40 bg-[#DCFCE7] p-4 text-xs text-[#14532D]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Your 52 Logistics portal account is now active. Sign in with your email and new
            password.
          </span>
        </div>
        <Link
          href="/auth"
          className="cut-corner-br inline-flex min-h-[46px] w-full items-center justify-center bg-[#F4640C] px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]"
        >
          Continue to Sign In
        </Link>
      </div>
    );
  }

  async function handleActivate(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          fullName: fullName.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Unable to activate account.');
        setSubmitting(false);
        return;
      }

      toast.success('Account activated.');
      setCompleted(true);
      router.refresh();
    } catch {
      setErrorMessage('Network error during account activation.');
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 border border-[#200C78]/20 bg-[#FFFFFF] p-3 text-xs text-[#0E0B1F]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
        <span>
          This single-use link activates only when you submit this form. Choose a strong password
          (12+ characters with uppercase, lowercase, and a number).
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

      <form onSubmit={handleActivate} className="space-y-4">
        <div>
          <label
            htmlFor="setup-fullname"
            className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
          >
            Full Legal Name
          </label>
          <input
            id="setup-fullname"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        <div>
          <label
            htmlFor="setup-password"
            className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
          >
            Create Password
          </label>
          <input
            id="setup-password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        <div>
          <label
            htmlFor="setup-confirm"
            className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
          >
            Confirm Password
          </label>
          <input
            id="setup-confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="cut-corner-br flex min-h-[46px] w-full items-center justify-center bg-[#F4640C] px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824] disabled:opacity-50"
        >
          {submitting ? 'Activating Account...' : 'Activate Account & Set Password'}
        </button>
      </form>
    </div>
  );
}
