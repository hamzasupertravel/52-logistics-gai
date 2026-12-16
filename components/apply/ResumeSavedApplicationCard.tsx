'use client';

import { useState } from 'react';
import { AlertCircle, BookmarkCheck, CheckCircle2, ChevronDown, ChevronUp, Loader2, Mail } from 'lucide-react';

interface ResumeSavedApplicationCardProps {
  defaultOpen?: boolean;
}

export function ResumeSavedApplicationCard({
  defaultOpen = false,
}: ResumeSavedApplicationCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [email, setEmail] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !referenceNumber.trim()) {
      setErrorMsg('Enter both your email address and your application reference number.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/applications/request-resume-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          referenceNumber: referenceNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to process your request right now.');
        return;
      }
      setSuccessMsg(
        data.message ||
          'If we found a saved application matching those details, we sent a private resume link to that email address.'
      );
      setEmail('');
      setReferenceNumber('');
    } catch {
      setErrorMsg('Network error while requesting your private resume link.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Resume a saved application"
      className="mb-6 border border-[#200C78]/35 bg-[#FFFFFF] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Already Started Applying?
          </p>
          <p className="mt-0.5 text-xs text-[#5C586E]">
            Request a fresh private resume link sent to the email you used when saving.
          </p>
        </div>

        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex min-h-[44px] items-center gap-2 border border-[#200C78] bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] transition-colors hover:bg-[#160755]"
        >
          <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
          <span>Resume Saved Application</span>
          {open ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {open && (
        <form onSubmit={handleSubmit} className="mt-4 border-t border-[#DDD9CF] pt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="resume-req-email"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Email *
              </label>
              <input
                id="resume-req-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full min-h-[44px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F] placeholder:text-[#5C586E]/60 focus:border-[#200C78] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="resume-req-ref"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Application Reference Number *
              </label>
              <input
                id="resume-req-ref"
                type="text"
                required
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="52L-2026-XXXXXX"
                className="mt-1.5 w-full min-h-[44px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm text-[#0E0B1F] placeholder:text-[#5C586E]/60 focus:border-[#200C78] focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] px-3 py-2.5 text-xs font-medium text-[#7F1D1D]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </p>
          )}

          {successMsg && (
            <p
              role="status"
              className="flex items-start gap-2 border border-[#15803D]/40 bg-[#DCFCE7] px-3 py-2.5 text-xs font-medium text-[#14532D]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#5C586E]">
              Your private resume link opens only your incomplete saved draft.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-5 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Mail className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{submitting ? 'Sending...' : 'Send Private Resume Link'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
