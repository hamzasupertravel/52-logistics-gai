'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { AuthChrome } from '@/components/auth/AuthChrome';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'delivered' | 'deferred';
    text: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!email.trim()) {
      setErrorMessage('Enter your account email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Unable to process reset request.');
        setSubmitting(false);
        return;
      }

      setStatusMessage({
        type: data.emailDelivered ? 'delivered' : 'deferred',
        text: data.message,
      });
      setSubmitting(false);
    } catch {
      setErrorMessage('Network error while requesting password reset.');
      setSubmitting(false);
    }
  }

  return (
    <AuthChrome
      title="Reset Password"
      subtitle="Request a recovery link for your active 52 Logistics account."
    >
      <div className="space-y-4">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className={`flex items-start gap-2 border p-3 text-xs ${
              statusMessage.type === 'delivered'
                ? 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]'
                : 'border-[#B45309]/40 bg-[#FEF3C7] text-[#0E0B1F]'
            }`}
          >
            {statusMessage.type === 'delivered' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="forgot-email"
              className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
            >
              Account Email
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="cut-corner-br flex min-h-[46px] w-full items-center justify-center bg-[#F4640C] px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824] disabled:opacity-50"
          >
            {submitting ? 'Submitting...' : 'Request Recovery Link'}
          </button>
        </form>

        <div className="border-t border-[#DDD9CF] pt-4 text-center">
          <Link href="/auth" className="text-xs font-semibold text-[#200C78] hover:underline">
            Back to Sign In
          </Link>
        </div>
      </div>
    </AuthChrome>
  );
}
