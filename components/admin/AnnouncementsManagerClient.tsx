'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, FileUp, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  TerminalChips,
  TerminalFilterSelect,
  TerminalIdsField,
  matchesAdminTerminalFilter,
} from '@/components/admin/TerminalAssignmentControls';

export interface AdminAnnouncementRow {
  id: string;
  title: string;
  category:
    | 'company'
    | 'safety'
    | 'terminal_fedex_communication'
    | 'operations'
    | 'training'
    | 'urgent';
  priority: 'normal' | 'high' | 'critical';
  audience: string;
  source_attribution: string;
  source_date: string | null;
  summary: string;
  content_markdown: string;
  attachment_path: string | null;
  requires_acknowledgement: boolean;
  acknowledgement_statement: string;
  deadline_at: string | null;
  publish_at: string | null;
  expire_at: string | null;
  version: number;
  status: 'draft' | 'under_review' | 'approved' | 'retired';
  terminal_ids?: string[];
  ackCount: number;
}

export function AnnouncementsManagerClient({
  announcements,
  terminals = [],
  isAdmin,
  queryError,
}: {
  announcements: AdminAnnouncementRow[];
  terminals?: TerminalSummary[];
  isAdmin: boolean;
  queryError?: string | null;
}) {
  const router = useRouter();
  const [terminalFilter, setTerminalFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string>(announcements[0]?.id || 'new');
  const current = announcements.find((a) => a.id === selectedId);
  const filteredAnnouncements = announcements.filter((a) =>
    matchesAdminTerminalFilter(a.terminal_ids, terminalFilter)
  );
  const [form, setForm] = useState({
    id: current?.id || undefined,
    title: current?.title || '',
    category: current?.category || ('company' as AdminAnnouncementRow['category']),
    priority: current?.priority || ('normal' as AdminAnnouncementRow['priority']),
    sourceAttribution: current?.source_attribution || '52 Logistics, Inc.',
    sourceDate: current?.source_date || new Date().toISOString().slice(0, 10),
    summary: current?.summary || '',
    contentMarkdown: current?.content_markdown || '',
    requiresAcknowledgement: current?.requires_acknowledgement ?? false,
    acknowledgementStatement:
      current?.acknowledgement_statement ||
      'I acknowledge receipt and review of this 52 Logistics operational update.',
    deadlineAt: current?.deadline_at ? current.deadline_at.slice(0, 16) : '',
    publishAt: current?.publish_at ? current.publish_at.slice(0, 16) : '',
    expireAt: current?.expire_at ? current.expire_at.slice(0, 16) : '',
    status: current?.status || ('draft' as AdminAnnouncementRow['status']),
    bumpMaterialVersion: false,
    terminalIds: current?.terminal_ids ?? ([] as string[]),
  });
  const [attachment, setAttachment] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  function selectItem(item: AdminAnnouncementRow | 'new') {
    setAttachment(null);
    if (item === 'new') {
      setSelectedId('new');
      setForm({
        id: undefined,
        title: '',
        category: 'company',
        priority: 'normal',
        sourceAttribution: '52 Logistics, Inc.',
        sourceDate: new Date().toISOString().slice(0, 10),
        summary: '',
        contentMarkdown: '',
        requiresAcknowledgement: false,
        acknowledgementStatement:
          'I acknowledge receipt and review of this 52 Logistics operational update.',
        deadlineAt: '',
        publishAt: '',
        expireAt: '',
        status: 'draft',
        bumpMaterialVersion: false,
        terminalIds: [],
      });
      return;
    }
    setSelectedId(item.id);
    setForm({
      id: item.id,
      title: item.title,
      category: item.category,
      priority: item.priority,
      sourceAttribution: item.source_attribution,
      sourceDate: item.source_date || '',
      summary: item.summary,
      contentMarkdown: item.content_markdown,
      requiresAcknowledgement: item.requires_acknowledgement,
      acknowledgementStatement: item.acknowledgement_statement,
      deadlineAt: item.deadline_at ? item.deadline_at.slice(0, 16) : '',
      publishAt: item.publish_at ? item.publish_at.slice(0, 16) : '',
      expireAt: item.expire_at ? item.expire_at.slice(0, 16) : '',
      status: item.status,
      bumpMaterialVersion: false,
      terminalIds: item.terminal_ids ?? [],
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const isCreate = selectedId === 'new';
    try {
      const fd = new FormData();
      if (form.id) fd.set('id', form.id);
      fd.set('title', form.title);
      fd.set('category', form.category);
      fd.set('priority', form.priority);
      fd.set('audience', 'all_drivers');
      fd.set('sourceAttribution', form.sourceAttribution);
      if (form.sourceDate) fd.set('sourceDate', form.sourceDate);
      fd.set('summary', form.summary);
      fd.set('contentMarkdown', form.contentMarkdown);
      fd.set('requiresAcknowledgement', String(form.requiresAcknowledgement));
      fd.set('acknowledgementStatement', form.acknowledgementStatement);
      if (form.deadlineAt) fd.set('deadlineAt', new Date(form.deadlineAt).toISOString());
      if (form.publishAt) fd.set('publishAt', new Date(form.publishAt).toISOString());
      if (form.expireAt) fd.set('expireAt', new Date(form.expireAt).toISOString());
      fd.set('status', form.status);
      fd.set('bumpMaterialVersion', String(form.bumpMaterialVersion));
      fd.set('terminalIds', JSON.stringify(form.terminalIds));
      if (attachment) fd.set('attachment', attachment);

      const res = await fetch('/api/admin/announcements', {
        method: isCreate ? 'POST' : 'PATCH',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save announcement.');
      toast.success(`Announcement saved (v${json.announcement?.version ?? 1}).`);
      if (json.announcement?.id) setSelectedId(json.announcement.id);
      setAttachment(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReminders() {
    if (!form.id) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/announcements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_reminders', id: form.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reminder trigger failed.');
      toast.success(`Processed ${json.recipientsProcessed ?? 0} unsigned driver reminder(s).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reminder failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {queryError && (
        <div
          role="alert"
          className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-4 text-sm text-[#7F1D1D]"
        >
          Unable to load announcements from the database: {queryError}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="space-y-2 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Announcements ({filteredAnnouncements.length}/{announcements.length})
            </h2>
            <button
              type="button"
              onClick={() => selectItem('new')}
              className="inline-flex items-center gap-1 border border-[#200C78] px-2.5 py-1 text-xs font-semibold text-[#200C78]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New</span>
            </button>
          </div>
          <TerminalFilterSelect
            id="announcementsTerminalFilter"
            terminals={terminals}
            value={terminalFilter}
            onChange={setTerminalFilter}
          />
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {filteredAnnouncements.length === 0 ? (
            <p className="p-4 text-xs text-[#5C586E]">
              No announcements match this terminal filter.
            </p>
          ) : (
            filteredAnnouncements.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => selectItem(a)}
                className={`w-full px-4 py-3 text-left transition-colors ${
                  selectedId === a.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
                }`}
              >
                <p className="text-sm font-bold">{a.title}</p>
                <p
                  className={`mt-1 font-mono text-[11px] uppercase tabular-nums ${
                    selectedId === a.id ? 'text-[#F4640C]' : 'text-[#5C586E]'
                  }`}
                >
                  {a.status} · v{a.version} · {a.priority} · {a.ackCount} Acks
                </p>
                <TerminalChips terminalIds={a.terminal_ids} terminals={terminals} />
              </button>
            ))
          )}
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="lg:col-span-8 space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
          <h2 className="text-lg font-bold text-[#0E0B1F]">
            {selectedId === 'new' ? 'Create Announcement / FedEx Terminal Notice' : form.title}
          </h2>
          <div className="flex flex-wrap gap-2">
            {isAdmin &&
              form.id &&
              form.status === 'approved' &&
              form.requiresAcknowledgement && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReminders}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#200C78] px-3 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remind Unsigned</span>
                </button>
              )}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{busy ? 'Saving...' : 'Save Announcement'}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Headline
            </label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Category
            </label>
            <select
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value as AdminAnnouncementRow['category'] })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="company">Company</option>
              <option value="safety">Safety</option>
              <option value="terminal_fedex_communication">Terminal / FedEx Communication</option>
              <option value="operations">Operations</option>
              <option value="training">Training</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Priority
            </label>
            <select
              value={form.priority}
              onChange={(e) =>
                setForm({ ...form, priority: e.target.value as AdminAnnouncementRow['priority'] })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source Attribution
            </label>
            <input
              type="text"
              required
              value={form.sourceAttribution}
              onChange={(e) => setForm({ ...form, sourceAttribution: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Status
            </label>
            <select
              value={form.status}
              onChange={(e) =>
                setForm({ ...form, status: e.target.value as AdminAnnouncementRow['status'] })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="draft">Draft</option>
              <option value="under_review">Under Review</option>
              {isAdmin && <option value="approved">Approved &amp; Published</option>}
              <option value="retired">Retired</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Summary
          </label>
          <input
            type="text"
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Full Update Body (Markdown)
          </label>
          <textarea
            rows={5}
            required
            value={form.contentMarkdown}
            onChange={(e) => setForm({ ...form, contentMarkdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Publish Window
            </label>
            <input
              type="datetime-local"
              value={form.publishAt}
              onChange={(e) => setForm({ ...form, publishAt: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2 py-1 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Acknowledgement Deadline
            </label>
            <input
              type="datetime-local"
              value={form.deadlineAt}
              onChange={(e) => setForm({ ...form, deadlineAt: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2 py-1 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Expiration
            </label>
            <input
              type="datetime-local"
              value={form.expireAt}
              onChange={(e) => setForm({ ...form, expireAt: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2 py-1 font-mono text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Optional Private Attachment (PDF/Image, max 25 MB)
          </label>
          <label className="mt-1 flex min-h-[40px] cursor-pointer items-center gap-2 border border-dashed border-[#200C78] bg-[#F7F6F2] px-3 py-2 text-xs text-[#200C78]">
            <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {attachment ? attachment.name : 'Choose PDF or image attachment'}
            </span>
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => setAttachment(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <TerminalIdsField
          terminals={terminals}
          value={form.terminalIds}
          onChange={(nextIds) => setForm({ ...form, terminalIds: nextIds })}
        />

        <div className="space-y-3 border-t border-[#DDD9CF] pt-4 text-xs">
          <div className="flex flex-wrap gap-6 font-medium text-[#0E0B1F]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.requiresAcknowledgement}
                onChange={(e) =>
                  setForm({ ...form, requiresAcknowledgement: e.target.checked })
                }
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Require Electronic Signature Acknowledgement</span>
            </label>
            {selectedId !== 'new' && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.bumpMaterialVersion}
                  onChange={(e) =>
                    setForm({ ...form, bumpMaterialVersion: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#200C78]"
                />
                <span>Material Edit: Increment Version (Requires Fresh Signatures)</span>
              </label>
            )}
          </div>
          {form.requiresAcknowledgement && (
            <textarea
              rows={2}
              value={form.acknowledgementStatement}
              onChange={(e) =>
                setForm({ ...form, acknowledgementStatement: e.target.value })
              }
              className="w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          )}
        </div>
      </form>
      </div>
    </div>
  );
}
