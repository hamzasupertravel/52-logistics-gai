'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Save } from 'lucide-react';
import { toast } from 'sonner';

export interface AdminJobRow {
  id: string;
  slug: string;
  title: string;
  position_type: string;
  days_schedule: string;
  hours_schedule: string;
  terminal_location: string;
  standard_copy: string;
  summary: string;
  pay_summary: string | null;
  benefits_summary: string | null;
  qualifications_summary: string | null;
  details_owner_approved: boolean;
  status: 'draft' | 'pending_approval' | 'published' | 'paused' | 'archived';
  sort_order: number;
}

interface JobsManagerClientProps {
  initialJobs: AdminJobRow[];
  isAdmin: boolean;
}

const EMPTY_JOB: Omit<AdminJobRow, 'id'> = {
  slug: '',
  title: '',
  position_type: 'Linehaul URR',
  days_schedule: 'Monday–Friday',
  hours_schedule: '9:30 AM until finished',
  terminal_location: 'FedEx – Harrisburg, Terminal 170',
  standard_copy:
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
  summary: '',
  pay_summary: '',
  benefits_summary: '',
  qualifications_summary: '',
  details_owner_approved: false,
  status: 'draft',
  sort_order: 10,
};

export function JobsManagerClient({ initialJobs, isAdmin }: JobsManagerClientProps) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | 'new'>(initialJobs[0]?.id || 'new');
  const [form, setForm] = useState<Omit<AdminJobRow, 'id'> & { id?: string }>(
    initialJobs[0] ? { ...initialJobs[0] } : { ...EMPTY_JOB }
  );
  const [saving, setSaving] = useState(false);

  function selectJob(job: AdminJobRow | 'new') {
    if (job === 'new') {
      setSelectedId('new');
      setForm({ ...EMPTY_JOB });
      return;
    }
    setSelectedId(job.id);
    setForm({ ...job });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const isCreate = selectedId === 'new';
    try {
      const res = await fetch('/api/admin/jobs', {
        method: isCreate ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: isCreate ? undefined : form.id,
          slug: form.slug,
          title: form.title,
          positionType: form.position_type,
          daysSchedule: form.days_schedule,
          hoursSchedule: form.hours_schedule,
          terminalLocation: form.terminal_location,
          standardCopy: form.standard_copy,
          summary: form.summary,
          paySummary: form.pay_summary || null,
          benefitsSummary: form.benefits_summary || null,
          qualificationsSummary: form.qualifications_summary || null,
          detailsOwnerApproved: form.details_owner_approved,
          status: form.status,
          sortOrder: Number(form.sort_order || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save opening.');
      toast.success(isCreate ? 'Opening created.' : 'Opening saved.');
      if (json.job?.id) {
        setSelectedId(json.job.id);
        setForm(json.job);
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
        <div className="flex items-center justify-between border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Openings ({initialJobs.length})
          </h2>
          <button
            type="button"
            onClick={() => selectJob('new')}
            className="inline-flex items-center gap-1 border border-[#200C78] px-2.5 py-1 text-xs font-semibold text-[#200C78] hover:bg-[#200C78] hover:text-[#F7F6F2]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New</span>
          </button>
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {initialJobs.map((job) => (
            <button
              key={job.id}
              type="button"
              onClick={() => selectJob(job)}
              className={`w-full px-4 py-3 text-left transition-colors ${
                selectedId === job.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <p className="text-sm font-bold">{job.title}</p>
              <p
                className={`mt-0.5 text-xs ${
                  selectedId === job.id ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                }`}
              >
                {job.days_schedule} · {job.hours_schedule}
              </p>
              <p
                className={`mt-1 font-mono text-[11px] uppercase ${
                  selectedId === job.id ? 'text-[#F4640C]' : 'text-[#5C586E]'
                }`}
              >
                {job.status} · {job.details_owner_approved ? 'Owner Approved' : 'Pay/Benefits Pending'}
              </p>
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
            {selectedId === 'new' ? 'Create Harrisburg Opening' : `Edit ${form.title}`}
          </h2>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Opening'}</span>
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
              Title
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
              Position Type
            </label>
            <input
              type="text"
              required
              value={form.position_type}
              onChange={(e) => setForm({ ...form, position_type: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Status
            </label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as AdminJobRow['status'] })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="draft">Draft</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="published">Published</option>
              <option value="paused">Paused</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Days Schedule
            </label>
            <input
              type="text"
              required
              value={form.days_schedule}
              onChange={(e) => setForm({ ...form, days_schedule: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Hours Schedule
            </label>
            <input
              type="text"
              required
              value={form.hours_schedule}
              onChange={(e) => setForm({ ...form, hours_schedule: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Standard Harrisburg Disclaimer Copy
          </label>
          <textarea
            rows={2}
            required
            value={form.standard_copy}
            onChange={(e) => setForm({ ...form, standard_copy: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Summary
          </label>
          <textarea
            rows={2}
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Pay Details (Owner-Supplied Only)
            </label>
            <textarea
              rows={2}
              value={form.pay_summary || ''}
              onChange={(e) => setForm({ ...form, pay_summary: e.target.value })}
              placeholder="Leave blank until owner supplies exact wording"
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Benefits (Owner-Supplied Only)
            </label>
            <textarea
              rows={2}
              value={form.benefits_summary || ''}
              onChange={(e) => setForm({ ...form, benefits_summary: e.target.value })}
              placeholder="Leave blank until owner supplies exact wording"
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Qualifications (Owner-Supplied Only)
            </label>
            <textarea
              rows={2}
              value={form.qualifications_summary || ''}
              onChange={(e) => setForm({ ...form, qualifications_summary: e.target.value })}
              placeholder="Leave blank until owner supplies exact wording"
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#DDD9CF] pt-4">
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={form.details_owner_approved}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, details_owner_approved: e.target.checked })}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Owner Approved Pay, Benefits &amp; Qualifications for Public Display</span>
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#5C586E]">Sort Order</span>
            <input
              type="number"
              value={form.sort_order}
              onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })}
              className="w-20 border border-[#DDD9CF] bg-[#F7F6F2] px-2 py-1 text-sm tabular-nums"
            />
          </div>
        </div>
      </form>
    </div>
  );
}
