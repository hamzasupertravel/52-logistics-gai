'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { AuthChrome } from '@/components/auth/AuthChrome';

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const tokenHash = searchParams.get('token_hash') || undefined;
  const code = searchParams.get('code') || undefined;

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenHash, code, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Unable to update password.');
        setSubmitting(false);
        return;
      }
      setDone(true);
    } catch {
      setErrorMessage('Network error while resetting password.');
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2 border border-[#15803D]/40 bg-[#DCFCE7] p-3 text-xs text-[#14532D]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Your password has been updated. Sign in with your new credentials.</span>
        </div>
        <Link
          href="/auth"
          className="cut-corner-br inline-flex min-h-[46px] w-full items-center justify-center bg-[#F4640C] px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div>
        <label
          htmlFor="reset-password"
          className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
        >
          New Password
        </label>
        <input
          id="reset-password"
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
          htmlFor="reset-confirm"
          className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
        >
          Confirm New Password
        </label>
        <input
          id="reset-confirm"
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
        {submitting ? 'Updating...' : 'Confirm & Set New Password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthChrome
      title="Set New Password"
      subtitle="Enter a new password (12+ characters with uppercase, lowercase, and a number)."
    >
      <Suspense fallback={<p className="text-sm text-[#5C586E]">Loading...</p>}>
        <ResetPasswordInner />
      </Suspense>
    </AuthChrome>
  );
}
