'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  TerminalChips,
  TerminalFilterSelect,
  TerminalIdsField,
  matchesAdminTerminalFilter,
} from '@/components/admin/TerminalAssignmentControls';

export interface AdminSafetyTopicRow {
  id: string;
  slug: string;
  topic: string;
  source_name: string;
  source_url: string | null;
  owner_name: string;
  summary_markdown: string;
  full_text_markdown: string;
  media_url: string | null;
  transcript_markdown: string;
  version_label: string;
  review_date: string | null;
  effective_date: string | null;
  audience: string;
  status: 'draft' | 'under_review' | 'approved' | 'retired';
  is_restricted: boolean;
  requires_acknowledgement: boolean;
  acknowledgement_statement: string;
  sort_order: number;
  terminal_ids?: string[];
}

export function SafetyManagerClient({
  topics,
  terminals = [],
  isAdmin,
}: {
  topics: AdminSafetyTopicRow[];
  terminals?: TerminalSummary[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [terminalFilter, setTerminalFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string>(topics[0]?.id || 'new');
  const current = topics.find((t) => t.id === selectedId);
  const filteredTopics = topics.filter((t) =>
    matchesAdminTerminalFilter(t.terminal_ids, terminalFilter)
  );
  const [form, setForm] = useState<Omit<AdminSafetyTopicRow, 'id'> & { id?: string }>(
    current
      ? { ...current, terminal_ids: current.terminal_ids ?? [] }
      : {
          slug: '',
          topic: '',
          source_name: '52 Logistics Safety',
          source_url: '',
          owner_name: '52 Logistics, Inc.',
          summary_markdown: '',
          full_text_markdown: '',
          media_url: '',
          transcript_markdown: '',
          version_label: '1.0',
          review_date: null,
          effective_date: null,
          audience: 'all_drivers',
          status: 'draft',
          is_restricted: false,
          requires_acknowledgement: true,
          acknowledgement_statement: 'I have reviewed and understand this safety guidance.',
          sort_order: topics.length + 1,
          terminal_ids: [],
        }
  );
  const [saving, setSaving] = useState(false);

  function selectTopic(t: AdminSafetyTopicRow | 'new') {
    if (t === 'new') {
      setSelectedId('new');
      setForm({
        slug: '',
        topic: '',
        source_name: '52 Logistics Safety',
        source_url: '',
        owner_name: '52 Logistics, Inc.',
        summary_markdown: '',
        full_text_markdown: '',
        media_url: '',
        transcript_markdown: '',
        version_label: '1.0',
        review_date: null,
        effective_date: null,
        audience: 'all_drivers',
        status: 'draft',
        is_restricted: false,
        requires_acknowledgement: true,
        acknowledgement_statement: 'I have reviewed and understand this safety guidance.',
        sort_order: topics.length + 1,
        terminal_ids: [],
      });
      return;
    }
    setSelectedId(t.id);
    setForm({ ...t, terminal_ids: t.terminal_ids ?? [] });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const isCreate = selectedId === 'new';
    try {
      const res = await fetch('/api/admin/safety', {
        method: isCreate ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: isCreate ? undefined : form.id,
          slug: form.slug,
          topic: form.topic,
          sourceName: form.source_name,
          sourceUrl: form.source_url || null,
          ownerName: form.owner_name,
          summaryMarkdown: form.summary_markdown,
          fullTextMarkdown: form.full_text_markdown,
          mediaUrl: form.media_url || null,
          transcriptMarkdown: form.transcript_markdown,
          versionLabel: form.version_label,
          reviewDate: form.review_date || null,
          effectiveDate: form.effective_date || null,
          audience: form.audience,
          status: form.status,
          isRestricted: form.is_restricted,
          requiresAcknowledgement: form.requires_acknowledgement,
          acknowledgementStatement: form.acknowledgement_statement,
          sortOrder: Number(form.sort_order || 0),
          terminalIds: form.terminal_ids ?? [],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save safety topic.');
      toast.success(`Saved safety topic "${form.topic}".`);
      if (json.topic?.id) {
        setSelectedId(json.topic.id);
        setForm(json.topic);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="space-y-2 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Safety Topics ({filteredTopics.length}/{topics.length})
            </h2>
            <button
              type="button"
              onClick={() => selectTopic('new')}
              className="inline-flex items-center gap-1 border border-[#200C78] px-2.5 py-1 text-xs font-semibold text-[#200C78]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New</span>
            </button>
          </div>
          <TerminalFilterSelect
            id="safetyTerminalFilter"
            terminals={terminals}
            value={terminalFilter}
            onChange={setTerminalFilter}
          />
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {filteredTopics.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTopic(t)}
              className={`w-full px-4 py-3 text-left transition-colors ${
                selectedId === t.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <p className="flex items-center gap-1.5 text-sm font-bold">
                {t.is_restricted && <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{t.topic}</span>
              </p>
              <p
                className={`mt-1 font-mono text-[11px] uppercase ${
                  selectedId === t.id ? 'text-[#F4640C]' : 'text-[#5C586E]'
                }`}
              >
                {t.status.replace('_', ' ')} · v{t.version_label}
              </p>
              <TerminalChips terminalIds={t.terminal_ids} terminals={terminals} />
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="lg:col-span-8 space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
          <h2 className="text-lg font-bold text-[#0E0B1F]">
            {selectedId === 'new' ? 'Create Safety Topic' : form.topic}
          </h2>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Safety Topic'}</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Slug
            </label>
            <input
              type="text"
              required
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Topic Title
            </label>
            <input
              type="text"
              required
              value={form.topic}
              onChange={(e) => setForm({ ...form, topic: e.target.value })}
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
                setForm({ ...form, status: e.target.value as AdminSafetyTopicRow['status'] })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="draft">Draft</option>
              <option value="under_review">Under Review</option>
              {isAdmin && <option value="approved">Approved</option>}
              <option value="retired">Retired</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Version Label
            </label>
            <input
              type="text"
              required
              value={form.version_label}
              onChange={(e) => setForm({ ...form, version_label: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Authoritative Source Name
            </label>
            <input
              type="text"
              value={form.source_name}
              onChange={(e) => setForm({ ...form, source_name: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source Reference URL (HTTPS)
            </label>
            <input
              type="url"
              value={form.source_url || ''}
              onChange={(e) => setForm({ ...form, source_url: e.target.value })}
              placeholder="https://..."
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Summary (Public Preview Safe)
          </label>
          <textarea
            rows={2}
            value={form.summary_markdown}
            onChange={(e) => setForm({ ...form, summary_markdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Full Driver Safety Guidance (Markdown)
          </label>
          <textarea
            rows={6}
            value={form.full_text_markdown}
            onChange={(e) => setForm({ ...form, full_text_markdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Acknowledgement Statement
          </label>
          <textarea
            rows={2}
            value={form.acknowledgement_statement}
            onChange={(e) => setForm({ ...form, acknowledgement_statement: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <TerminalIdsField
          terminals={terminals}
          value={form.terminal_ids ?? []}
          onChange={(nextIds) => setForm({ ...form, terminal_ids: nextIds })}
        />

        <div className="flex flex-wrap gap-6 border-t border-[#DDD9CF] pt-4 text-xs font-medium text-[#0E0B1F]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.is_restricted}
              onChange={(e) => setForm({ ...form, is_restricted: e.target.checked })}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Restricted Driver-Only</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.requires_acknowledgement}
              onChange={(e) => setForm({ ...form, requires_acknowledgement: e.target.checked })}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Requires Driver Signature</span>
          </label>
        </div>
      </form>
    </div>
  );
}
