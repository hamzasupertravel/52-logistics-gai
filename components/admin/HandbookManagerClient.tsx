'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, FileUp, Save } from 'lucide-react';
import { toast } from 'sonner';

export interface AdminHandbookVersionRow {
  id: string;
  version_label: string;
  title: string;
  effective_date: string | null;
  change_summary: string;
  content_markdown: string;
  pdf_storage_path: string | null;
  approval_state: 'draft' | 'under_review' | 'approved' | 'retired';
  is_current: boolean;
  acknowledgement_statement: string;
  approved_at: string | null;
  created_at: string;
}

export function HandbookManagerClient({
  versions,
  isAdmin,
}: {
  versions: AdminHandbookVersionRow[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [versionLabel, setVersionLabel] = useState('1.0');
  const [title, setTitle] = useState('52 Logistics, Inc. Driver Handbook');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [contentMarkdown, setContentMarkdown] = useState('');
  const [ackStatement, setAckStatement] = useState(
    'I acknowledge receipt and review of the official 52 Logistics, Inc. Driver Handbook version indicated above.'
  );
  const [approvalState, setApprovalState] =
    useState<AdminHandbookVersionRow['approval_state']>('draft');
  const [setAsCurrent, setSetAsCurrent] = useState(false);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('versionLabel', versionLabel);
      fd.set('title', title);
      fd.set('effectiveDate', effectiveDate);
      fd.set('changeSummary', changeSummary);
      fd.set('contentMarkdown', contentMarkdown);
      fd.set('acknowledgementStatement', ackStatement);
      fd.set('approvalState', approvalState);
      fd.set('setAsCurrent', String(setAsCurrent));
      if (pdfFile) fd.set('file', pdfFile);

      const res = await fetch('/api/admin/handbook', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to create handbook version.');
      toast.success(`Created handbook version ${versionLabel}.`);
      setChangeSummary('');
      setPdfFile(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Creation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleActivateApprove(v: AdminHandbookVersionRow, notifyDrivers: boolean) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/handbook', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: v.id,
          approvalState: 'approved',
          setAsCurrent: true,
          notifyDrivers,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Activation failed.');
      toast.success(
        `Handbook v${v.version_label} approved and set current.${
          notifyDrivers ? ` Processed ${json.notifiedCount ?? 0} driver notification(s).` : ''
        }`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Activation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-[#DDD9CF] pb-3">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Upload or Draft New Handbook Version
          </h2>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? 'Saving...' : 'Create Version'}</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Version Label
            </label>
            <input
              type="text"
              required
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Effective Date
            </label>
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Initial Status
            </label>
            <select
              value={approvalState}
              onChange={(e) =>
                setApprovalState(e.target.value as AdminHandbookVersionRow['approval_state'])
              }
              disabled={!isAdmin}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm disabled:opacity-60"
            >
              <option value="draft">Draft</option>
              <option value="under_review">Under Review</option>
              {isAdmin && <option value="approved">Approved</option>}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Handbook Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Official Handbook PDF (Private Storage)
            </label>
            <label className="mt-1 flex min-h-[40px] cursor-pointer items-center gap-2 border border-dashed border-[#200C78] bg-[#F7F6F2] px-3 py-2 text-xs text-[#200C78]">
              <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{pdfFile ? pdfFile.name : 'Choose PDF file (max 25 MB)'}</span>
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Change Summary
          </label>
          <input
            type="text"
            value={changeSummary}
            onChange={(e) => setChangeSummary(e.target.value)}
            placeholder="Summarize policy updates or onboarding changes..."
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Handbook Body Text / Markdown
          </label>
          <textarea
            rows={5}
            value={contentMarkdown}
            onChange={(e) => setContentMarkdown(e.target.value)}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Exact Electronic Acknowledgement Statement
          </label>
          <textarea
            rows={2}
            required
            value={ackStatement}
            onChange={(e) => setAckStatement(e.target.value)}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        {isAdmin && (
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={setAsCurrent}
              onChange={(e) => setSetAsCurrent(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Set immediately as the current active Handbook version</span>
          </label>
        )}
      </form>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Handbook Version History ({versions.length})
          </h2>
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {versions.map((v) => (
            <div
              key={v.id}
              className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                  v{v.version_label} · {v.approval_state.replace('_', ' ')}
                  {v.is_current ? ' · CURRENT' : ''}
                  {v.pdf_storage_path ? ' · PDF Attached' : ''}
                </p>
                <p className="mt-1 text-sm font-bold text-[#0E0B1F]">{v.title}</p>
                {v.change_summary && (
                  <p className="mt-1 text-xs text-[#5C586E]">{v.change_summary}</p>
                )}
              </div>

              {isAdmin && (!v.is_current || v.approval_state !== 'approved') && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleActivateApprove(v, false)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 bg-[#200C78] px-3 py-1.5 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Approve &amp; Set Current</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleActivateApprove(v, true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#200C78] px-3 py-1.5 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
                  >
                    <span>Approve &amp; Notify Drivers</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
