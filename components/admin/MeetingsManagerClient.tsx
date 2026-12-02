'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  TerminalChips,
  TerminalFilterSelect,
  TerminalIdsField,
  matchesAdminTerminalFilter,
} from '@/components/admin/TerminalAssignmentControls';

export interface AdminMeetingRow {
  id: string;
  title: string;
  scheduled_at: string | null;
  audience: string;
  delivery_mode: 'in_person' | 'remote_review' | 'hybrid';
  agenda: string;
  materials_url: string | null;
  materials_markdown: string;
  acknowledgement_statement: string;
  due_date: string | null;
  status: 'draft' | 'under_review' | 'approved' | 'retired';
  requires_quiz: boolean;
  terminal_ids?: string[];
  attendanceCounts: {
    assigned: number;
    acknowledged: number;
    overdue: number;
  };
}

export function MeetingsManagerClient({
  meetings,
  terminals = [],
  isAdmin,
}: {
  meetings: AdminMeetingRow[];
  terminals?: TerminalSummary[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [terminalFilter, setTerminalFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string>(meetings[0]?.id || 'new');
  const current = meetings.find((m) => m.id === selectedId);
  const filteredMeetings = meetings.filter((m) =>
    matchesAdminTerminalFilter(m.terminal_ids, terminalFilter)
  );
  const [form, setForm] = useState({
    id: current?.id || undefined,
    title: current?.title || '',
    scheduledAt: current?.scheduled_at ? current.scheduled_at.slice(0, 16) : '',
    deliveryMode: current?.delivery_mode || ('in_person' as const),
    agenda: current?.agenda || '',
    materialsUrl: current?.materials_url || '',
    materialsMarkdown: current?.materials_markdown || '',
    acknowledgementStatement:
      current?.acknowledgement_statement ||
      'I attended or reviewed this safety meeting and understand the operational expectations covered.',
    dueDate: current?.due_date ? current.due_date.slice(0, 16) : '',
    status: current?.status || ('draft' as const),
    assignAllDrivers: true,
    terminalIds: current?.terminal_ids ?? ([] as string[]),
  });
  const [busy, setBusy] = useState(false);

  function selectMeeting(m: AdminMeetingRow | 'new') {
    if (m === 'new') {
      setSelectedId('new');
      setForm({
        id: undefined,
        title: '',
        scheduledAt: '',
        deliveryMode: 'in_person',
        agenda: '',
        materialsUrl: '',
        materialsMarkdown: '',
        acknowledgementStatement:
          'I attended or reviewed this safety meeting and understand the operational expectations covered.',
        dueDate: '',
        status: 'draft',
        assignAllDrivers: true,
        terminalIds: [],
      });
      return;
    }
    setSelectedId(m.id);
    setForm({
      id: m.id,
      title: m.title,
      scheduledAt: m.scheduled_at ? m.scheduled_at.slice(0, 16) : '',
      deliveryMode: m.delivery_mode,
      agenda: m.agenda,
      materialsUrl: m.materials_url || '',
      materialsMarkdown: m.materials_markdown,
      acknowledgementStatement: m.acknowledgement_statement,
      dueDate: m.due_date ? m.due_date.slice(0, 16) : '',
      status: m.status,
      assignAllDrivers: true,
      terminalIds: m.terminal_ids ?? [],
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const isCreate = selectedId === 'new';
    try {
      const res = await fetch('/api/admin/meetings', {
        method: isCreate ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: form.id,
          title: form.title,
          scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
          audience: 'all_drivers',
          deliveryMode: form.deliveryMode,
          agenda: form.agenda,
          materialsUrl: form.materialsUrl || null,
          materialsMarkdown: form.materialsMarkdown,
          attendanceMethod: 'manager_roster',
          acknowledgementStatement: form.acknowledgementStatement,
          dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : null,
          status: form.status,
          requiresQuiz: false,
          assignAllDrivers: form.assignAllDrivers,
          terminalIds: form.terminalIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save safety meeting.');
      toast.success(
        `Safety meeting saved.${json.assignedCount ? ` Assigned ${json.assignedCount} drivers.` : ''}`
      );
      if (json.meeting?.id) setSelectedId(json.meeting.id);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendReminders() {
    if (!form.id) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_reminders', meetingId: form.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to process reminders.');
      toast.success(`Processed reminders for ${json.recipientsProcessed ?? 0} pending driver(s).`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reminder dispatch failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="space-y-2 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Safety Meetings ({filteredMeetings.length}/{meetings.length})
            </h2>
            <button
              type="button"
              onClick={() => selectMeeting('new')}
              className="inline-flex items-center gap-1 border border-[#200C78] px-2.5 py-1 text-xs font-semibold text-[#200C78]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New</span>
            </button>
          </div>
          <TerminalFilterSelect
            id="meetingsTerminalFilter"
            terminals={terminals}
            value={terminalFilter}
            onChange={setTerminalFilter}
          />
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {filteredMeetings.length === 0 ? (
            <p className="p-4 text-xs text-[#5C586E]">
              No safety meetings match this filter.
            </p>
          ) : (
            filteredMeetings.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => selectMeeting(m)}
                className={`w-full px-4 py-3 text-left transition-colors ${
                  selectedId === m.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
                }`}
              >
                <p className="text-sm font-bold">{m.title}</p>
                <p
                  className={`mt-1 font-mono text-[11px] uppercase tabular-nums ${
                    selectedId === m.id ? 'text-[#F4640C]' : 'text-[#5C586E]'
                  }`}
                >
                  {m.status} · {m.attendanceCounts.acknowledged} Ack /{' '}
                  {m.attendanceCounts.overdue} Overdue
                </p>
                <TerminalChips terminalIds={m.terminal_ids} terminals={terminals} />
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
            {selectedId === 'new' ? 'Create Safety Meeting' : form.title}
          </h2>
          <div className="flex flex-wrap gap-2">
            {isAdmin && form.id && form.status === 'approved' && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSendReminders}
                className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#200C78] px-3 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Send Reminders</span>
              </button>
            )}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{busy ? 'Saving...' : 'Save Meeting'}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Meeting Title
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
              Delivery Mode
            </label>
            <select
              value={form.deliveryMode}
              onChange={(e) =>
                setForm({
                  ...form,
                  deliveryMode: e.target.value as AdminMeetingRow['delivery_mode'],
                })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="in_person">In-Person Terminal Session</option>
              <option value="remote_review">Self-Paced Remote Review</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Status
            </label>
            <select
              value={form.status}
              onChange={(e) =>
                setForm({ ...form, status: e.target.value as AdminMeetingRow['status'] })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="draft">Draft</option>
              <option value="under_review">Under Review</option>
              {isAdmin && <option value="approved">Approved &amp; Published</option>}
              <option value="retired">Retired</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Scheduled Date/Time
            </label>
            <input
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Acknowledgement Due Date
            </label>
            <input
              type="datetime-local"
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Agenda
          </label>
          <textarea
            rows={2}
            value={form.agenda}
            onChange={(e) => setForm({ ...form, agenda: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Meeting Materials (Markdown)
          </label>
          <textarea
            rows={5}
            value={form.materialsMarkdown}
            onChange={(e) => setForm({ ...form, materialsMarkdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Acknowledgement Statement
          </label>
          <textarea
            rows={2}
            required
            value={form.acknowledgementStatement}
            onChange={(e) => setForm({ ...form, acknowledgementStatement: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <TerminalIdsField
          terminals={terminals}
          value={form.terminalIds}
          onChange={(nextIds) => setForm({ ...form, terminalIds: nextIds })}
        />

        <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
          <input
            type="checkbox"
            checked={form.assignAllDrivers}
            onChange={(e) => setForm({ ...form, assignAllDrivers: e.target.checked })}
            className="h-4 w-4 accent-[#200C78]"
          />
          <span>Assign active drivers matching selected terminals when approved</span>
        </label>
      </form>
    </div>
  );
}
