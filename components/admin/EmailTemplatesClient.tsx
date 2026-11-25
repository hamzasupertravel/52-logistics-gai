'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Mail, RefreshCw, Save, Send } from 'lucide-react';
import { toast } from 'sonner';
import type { EmailTemplateDefinition } from '@/lib/email/templates';

export interface EmailTemplateRow {
  event_key: string;
  subject: string;
  body_markdown: string;
  is_active: boolean;
  owner_approved: boolean;
  updated_at?: string;
}

export interface NotificationLogRow {
  id: string;
  event_key: string;
  recipient_email: string;
  recipient_ref: string | null;
  subject: string;
  status: 'queued' | 'sent' | 'failed' | 'suppressed_staging';
  error_message: string | null;
  retry_count: number;
  sent_at: string | null;
  created_at: string;
}

interface EmailTemplatesClientProps {
  smtpConfigured: boolean;
  environment: 'staging' | 'production';
  testEmailVerified: boolean;
  lastVerifiedAt: string | null;
  lastVerifiedRecipient: string | null;
  catalog: EmailTemplateDefinition[];
  initialTemplates: EmailTemplateRow[];
  initialLogs: NotificationLogRow[];
  canEditTemplates: boolean;
}

export function EmailTemplatesClient({
  smtpConfigured,
  environment,
  testEmailVerified,
  lastVerifiedAt,
  lastVerifiedRecipient,
  catalog,
  initialTemplates,
  initialLogs,
  canEditTemplates,
}: EmailTemplatesClientProps) {
  const [templates, setTemplates] = useState<EmailTemplateRow[]>(initialTemplates);
  const [logs, setLogs] = useState<NotificationLogRow[]>(initialLogs);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftActive, setDraftActive] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [verifiedState, setVerifiedState] = useState(testEmailVerified);

  function startEdit(tpl: EmailTemplateRow) {
    setEditingKey(tpl.event_key);
    setDraftSubject(tpl.subject);
    setDraftBody(tpl.body_markdown);
    setDraftActive(tpl.is_active);
  }

  async function saveTemplate(eventKey: string) {
    setSavingKey(eventKey);
    try {
      const res = await fetch('/api/admin/email-templates', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventKey,
          subject: draftSubject,
          bodyMarkdown: draftBody,
          isActive: draftActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Unable to save template.');
        setSavingKey(null);
        return;
      }

      setTemplates((prev) =>
        prev.map((item) =>
          item.event_key === eventKey
            ? {
                ...item,
                subject: data.template.subject,
                body_markdown: data.template.body_markdown,
                is_active: data.template.is_active,
                updated_at: data.template.updated_at,
              }
            : item
        )
      );
      setEditingKey(null);
      toast.success(`Saved template '${eventKey}'.`);
    } catch {
      toast.error('Network error while saving template.');
    } finally {
      setSavingKey(null);
    }
  }

  async function handleRetry(logId: string) {
    setRetryingId(logId);
    try {
      const res = await fetch('/api/admin/notifications/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logId }),
      });
      const data = await res.json();
      setLogs((prev) =>
        prev.map((row) =>
          row.id === logId
            ? {
                ...row,
                status: data.status || (data.ok ? 'sent' : 'failed'),
                error_message: data.ok ? null : data.error || 'Not sent: SMTP not configured',
                retry_count: row.retry_count + 1,
                sent_at: data.ok ? new Date().toISOString() : row.sent_at,
              }
            : row
        )
      );
      if (data.ok) {
        toast.success('Notification delivered on retry.');
      } else {
        toast.error(data.error || 'Retry failed.');
      }
    } catch {
      toast.error('Network error during notification retry.');
    } finally {
      setRetryingId(null);
    }
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    setTestingEmail(true);
    setTestFeedback(null);

    try {
      const res = await fetch('/api/admin/email-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testEmailTo.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestFeedback({ ok: false, message: data.error || 'Test send rejected.' });
        setTestingEmail(false);
        return;
      }

      setTestFeedback({
        ok: Boolean(data.emailDelivered),
        message: data.message,
      });
      if (data.emailDelivered) {
        setVerifiedState(true);
        toast.success('Live SMTP test email delivered.');
      } else {
        toast.warning(data.message);
      }
    } catch {
      setTestFeedback({ ok: false, message: 'Network error while attempting test send.' });
    } finally {
      setTestingEmail(false);
    }
  }

  return (
    <div className="space-y-8">
      {!smtpConfigured && (
        <div
          role="status"
          className="flex items-start gap-3 border border-[#B45309]/50 bg-[#FEF3C7] p-4 text-sm text-[#0E0B1F]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <div>
            <p className="font-bold">Email delivery is deferred (SMTP not configured).</p>
            <p className="mt-1 text-xs text-[#3F3B52]">
              All notification attempts are logged in <code className="font-mono">notification_log</code>{' '}
              as <code className="font-mono">&quot;Not sent: SMTP not configured&quot;</code>. Adding{' '}
              <code className="font-mono">SMTP_HOST</code>, <code className="font-mono">SMTP_PORT</code>{' '}
              (<code className="font-mono">secure: true</code> when 465),{' '}
              <code className="font-mono">SMTP_USER</code>, <code className="font-mono">SMTP_PASS</code>,
              and <code className="font-mono">SMTP_FROM</code> in Secrets enables live delivery with
              no code changes.
            </p>
          </div>
        </div>
      )}

      {/* SMTP Verification Test */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#0E0B1F]">
              SMTP Transport &amp; Launch Verification Test
            </h2>
            <p className="mt-1 text-xs text-[#5C586E]">
              {environment === 'production'
                ? 'Production launch remains BLOCKED until a live SMTP test email delivers successfully.'
                : 'Email delivery verification is currently marked Blocked until SMTP credentials are configured and tested.'}
            </p>
          </div>
          <span
            className={`border px-2.5 py-1 text-xs font-bold uppercase tracking-wider ${
              verifiedState
                ? 'border-[#15803D]/30 bg-[#DCFCE7] text-[#14532D]'
                : 'border-[#B91C1C]/30 bg-[#FEE2E2] text-[#7F1D1D]'
            }`}
          >
            {verifiedState ? 'Test Email Delivered' : 'Blocked — Not Verified'}
          </span>
        </div>

        {verifiedState && lastVerifiedAt && (
          <p className="mt-2 text-xs text-[#15803D]">
            Verified to {lastVerifiedRecipient} at {new Date(lastVerifiedAt).toLocaleString()}.
          </p>
        )}

        <form onSubmit={handleSendTest} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="email"
            required
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            placeholder="office@52logisticsinc.com"
            aria-label="Test email recipient"
            className="min-h-[42px] flex-1 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
          />
          <button
            type="submit"
            disabled={testingEmail || !canEditTemplates}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#160854] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {testingEmail ? 'Testing SMTP...' : 'Send Test Email'}
          </button>
        </form>

        {testFeedback && (
          <div
            role="status"
            className={`mt-3 flex items-start gap-2 border p-3 text-xs ${
              testFeedback.ok
                ? 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]'
                : 'border-[#B45309]/40 bg-[#FEF3C7] text-[#0E0B1F]'
            }`}
          >
            {testFeedback.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
            )}
            <span>{testFeedback.message}</span>
          </div>
        )}
      </section>

      {/* Notification Log & Retry */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0E0B1F]">
              Notification Delivery Log &amp; Retry
            </h2>
            <p className="mt-1 text-xs text-[#5C586E]">
              Single-use tokens and links are never stored in logs. Retry re-evaluates the event
              safely once SMTP is configured.
            </p>
          </div>
          <span className="font-mono text-xs text-[#5C586E]">{logs.length} recent records</span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-y border-[#DDD9CF] bg-[#F3F2EE] text-[11px] uppercase tracking-wider text-[#5C586E]">
                <th className="px-3 py-2.5">Event</th>
                <th className="px-3 py-2.5">Recipient</th>
                <th className="px-3 py-2.5">Subject</th>
                <th className="px-3 py-2.5">Status / Reason</th>
                <th className="px-3 py-2.5">Retries</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDD9CF]">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-[#5C586E]">
                    No notification attempts logged yet.
                  </td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row.id} className="hover:bg-[#FAF9F6]">
                    <td className="px-3 py-2.5 font-mono text-[#200C78]">{row.event_key}</td>
                    <td className="px-3 py-2.5 text-[#0E0B1F]">{row.recipient_email}</td>
                    <td className="px-3 py-2.5 text-[#0E0B1F]">{row.subject}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block font-semibold ${
                          row.status === 'sent'
                            ? 'text-[#15803D]'
                            : row.status === 'suppressed_staging'
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                        }`}
                      >
                        {row.status}
                      </span>
                      {row.error_message && (
                        <p className="mt-0.5 text-[11px] text-[#5C586E]">{row.error_message}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[#5C586E]">{row.retry_count}</td>
                    <td className="px-3 py-2.5 text-right">
                      {row.status !== 'sent' && canEditTemplates && (
                        <button
                          type="button"
                          onClick={() => handleRetry(row.id)}
                          disabled={retryingId === row.id}
                          className="inline-flex min-h-[32px] items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:border-[#200C78] disabled:opacity-50"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          {retryingId === row.id ? 'Retrying...' : 'Retry'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* All 10 Email Templates */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <div className="flex items-center gap-2 border-b border-[#DDD9CF] pb-4">
          <Mail className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#0E0B1F]">
            All 10 Automated Email Templates (SRS Section 21)
          </h2>
        </div>

        <div className="mt-4 divide-y divide-[#DDD9CF]">
          {catalog.map((def) => {
            const row =
              templates.find((t) => t.event_key === def.event_key) ?? {
                event_key: def.event_key,
                subject: def.defaultSubject,
                body_markdown: def.defaultBody,
                is_active: true,
                owner_approved: false,
              };
            const isEditing = editingKey === def.event_key;

            return (
              <div key={def.event_key} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0E0B1F]">{def.label}</span>
                      <code className="bg-[#F3F2EE] px-1.5 py-0.5 font-mono text-[11px] text-[#200C78]">
                        {def.event_key}
                      </code>
                      <span
                        className={`text-[11px] font-semibold uppercase ${
                          row.is_active ? 'text-[#15803D]' : 'text-[#5C586E]'
                        }`}
                      >
                        {row.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5C586E]">{def.trigger}</p>
                    <p className="mt-1 font-mono text-[11px] text-[#5C586E]">
                      Variables: {def.variables.map((v) => `{{${v}}}`).join(', ')}
                    </p>
                  </div>

                  {canEditTemplates && !isEditing && (
                    <button
                      type="button"
                      onClick={() => startEdit(row)}
                      className="min-h-[34px] border border-[#DDD9CF] px-3 py-1 text-xs font-semibold text-[#200C78] hover:border-[#200C78]"
                    >
                      Edit Template
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="mt-3 space-y-3 border border-[#DDD9CF] bg-[#FAF9F6] p-4">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]">
                        Subject
                      </label>
                      <input
                        type="text"
                        value={draftSubject}
                        onChange={(e) => setDraftSubject(e.target.value)}
                        className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm text-[#0E0B1F]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]">
                        Body Template
                      </label>
                      <textarea
                        rows={4}
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        className="mt-1 w-full border border-[#DDD9CF] bg-[#FFFFFF] p-3 font-mono text-xs text-[#0E0B1F]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-xs text-[#0E0B1F]">
                        <input
                          type="checkbox"
                          checked={draftActive}
                          onChange={(e) => setDraftActive(e.target.checked)}
                          className="h-4 w-4 accent-[#200C78]"
                        />
                        <span>Template active</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="min-h-[36px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#5C586E]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => saveTemplate(def.event_key)}
                          disabled={savingKey === def.event_key}
                          className="inline-flex min-h-[36px] items-center gap-1.5 bg-[#200C78] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#160854] disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          {savingKey === def.event_key ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 border-l-2 border-[#DDD9CF] pl-3 text-xs text-[#3F3B52]">
                    <p className="font-semibold text-[#0E0B1F]">Subject: {row.subject}</p>
                    <p className="mt-1 whitespace-pre-wrap">{row.body_markdown}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
