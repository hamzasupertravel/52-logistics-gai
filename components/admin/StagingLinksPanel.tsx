'use client';

import { useState } from 'react';
import { Check, Copy, KeyRound, Link2, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';

interface GeneratedLinkResult {
  action: 'portal_invite' | 'password_reset';
  link: string;
  expiresAt?: string;
  emailNotice: string;
}

export function StagingLinksPanel() {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteFullName, setInviteFullName] = useState('');
  const [targetRole, setTargetRole] = useState<'driver' | 'recruiter' | 'content_manager' | 'admin'>(
    'driver'
  );
  const [authorizedManagement, setAuthorizedManagement] = useState(false);
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const [generated, setGenerated] = useState<GeneratedLinkResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGenerateInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCopied(false);
    setInviteSubmitting(true);

    try {
      const res = await fetch('/api/admin/staging-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'portal_invite',
          email: inviteEmail.trim(),
          fullName: inviteFullName.trim(),
          targetRole,
          authorizedManagement,
          expiresInHours: Number(expiresInHours) || 72,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to generate invitation link.');
        setInviteSubmitting(false);
        return;
      }

      setGenerated({
        action: 'portal_invite',
        link: data.link,
        expiresAt: data.expiresAt,
        emailNotice: data.emailNotice,
      });
      toast.success('Single-use portal invitation link generated for staging testing.');
    } catch {
      setError('Network error while generating staging invitation link.');
    } finally {
      setInviteSubmitting(false);
    }
  }

  async function handleGenerateReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCopied(false);
    setResetSubmitting(true);

    try {
      const res = await fetch('/api/admin/staging-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'password_reset',
          email: resetEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to generate password reset link.');
        setResetSubmitting(false);
        return;
      }

      setGenerated({
        action: 'password_reset',
        link: data.link,
        emailNotice: data.emailNotice,
      });
      toast.success('Single-use password reset link generated for staging testing.');
    } catch {
      setError('Network error while generating password reset link.');
    } finally {
      setResetSubmitting(false);
    }
  }

  async function handleCopyLink() {
    if (!generated?.link) return;
    try {
      await navigator.clipboard.writeText(generated.link);
      setCopied(true);
      toast.success('Link copied to clipboard.');
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error('Clipboard copy unavailable; copy the link from the box below.');
    }
  }

  return (
    <section className="border border-[#B45309]/40 bg-[#FFFFFF] p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DDD9CF] pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#B45309]">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <span>Staging Testing Fallback Only (Hidden in Production)</span>
          </div>
          <h2 className="mt-1 text-lg font-bold text-[#0E0B1F]">
            Generate Portal Invitation &amp; Password Reset Links
          </h2>
          <p className="mt-1 text-xs text-[#5C586E]">
            Available only when <code className="font-mono">APP_ENV=staging</code>. Tokens are
            single-use, expiring, and recorded in the audit log without storing the token or link.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
        >
          {error}
        </div>
      )}

      {generated && (
        <div className="mt-4 border border-[#200C78]/30 bg-[#F3F2EE] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              {generated.action === 'portal_invite'
                ? 'Generated Single-Use Portal Invitation Link'
                : 'Generated Single-Use Password Reset Link'}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex min-h-[36px] items-center gap-1.5 bg-[#F4640C] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Link
                </>
              )}
            </button>
          </div>
          <p className="mt-2 break-all border border-[#DDD9CF] bg-[#FFFFFF] p-2.5 font-mono text-xs text-[#0E0B1F]">
            {generated.link}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#5C586E]">
            {generated.expiresAt && (
              <span>Expires: {new Date(generated.expiresAt).toLocaleString()}</span>
            )}
            <span>Email status: {generated.emailNotice}</span>
          </div>
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <form onSubmit={handleGenerateInvite} className="space-y-3 border border-[#DDD9CF] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0E0B1F]">
            <Link2 className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
            <span>Driver Portal / Staff Invitation Link</span>
          </div>

          <div>
            <label
              htmlFor="staging-invite-name"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
            >
              Full Legal Name
            </label>
            <input
              id="staging-invite-name"
              type="text"
              required
              value={inviteFullName}
              onChange={(e) => setInviteFullName(e.target.value)}
              placeholder="Jordan Miller"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm text-[#0E0B1F]"
            />
          </div>

          <div>
            <label
              htmlFor="staging-invite-email"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
            >
              Recipient Email
            </label>
            <input
              id="staging-invite-email"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="driver@52logisticsinc.com"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm text-[#0E0B1F]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="staging-invite-role"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
              >
                Target Role
              </label>
              <select
                id="staging-invite-role"
                value={targetRole}
                onChange={(e) =>
                  setTargetRole(
                    e.target.value as 'driver' | 'recruiter' | 'content_manager' | 'admin'
                  )
                }
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-sm text-[#0E0B1F]"
              >
                <option value="driver">Driver</option>
                <option value="recruiter">Recruiter</option>
                <option value="content_manager">Content Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="staging-invite-hours"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
              >
                Expiry (Hours)
              </label>
              <input
                id="staging-invite-hours"
                type="number"
                min={1}
                max={168}
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value))}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm text-[#0E0B1F]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={authorizedManagement}
              onChange={(e) => setAuthorizedManagement(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Grant Authorized Management flag (hiring/verification sign-off)</span>
          </label>

          <button
            type="submit"
            disabled={inviteSubmitting}
            className="min-h-[42px] w-full bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] transition-colors hover:bg-[#160854] disabled:opacity-50"
          >
            {inviteSubmitting ? 'Generating Link...' : 'Generate Invitation Link'}
          </button>
        </form>

        <form onSubmit={handleGenerateReset} className="space-y-3 border border-[#DDD9CF] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0E0B1F]">
            <KeyRound className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
            <span>Password Reset Link (Active Accounts)</span>
          </div>
          <p className="text-xs text-[#5C586E]">
            Generates a single-use Supabase recovery token link for an active account when SMTP is
            unavailable in staging. The link is never stored in logs.
          </p>

          <div>
            <label
              htmlFor="staging-reset-email"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
            >
              Active User Email
            </label>
            <input
              id="staging-reset-email"
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="user@52logisticsinc.com"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm text-[#0E0B1F]"
            />
          </div>

          <button
            type="submit"
            disabled={resetSubmitting}
            className="min-h-[42px] w-full bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] transition-colors hover:bg-[#160854] disabled:opacity-50"
          >
            {resetSubmitting ? 'Generating Reset Link...' : 'Generate Password Reset Link'}
          </button>
        </form>
      </div>
    </section>
  );
}
