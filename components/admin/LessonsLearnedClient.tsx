'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookCheck, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import {
  LESSONS_LEARNED_CATEGORIES,
  LESSONS_LEARNED_CATEGORY_LABELS,
  LESSONS_LEARNED_STATUSES,
  LESSONS_LEARNED_STATUS_LABELS,
  type LessonLearnedRecord,
  type LessonLearnedStatus,
} from '@/lib/domain/incidents';

export interface StaffOwnerOption {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

export interface IncidentOption {
  id: string;
  reference_number: string;
}

export interface LessonLearnedView extends LessonLearnedRecord {
  ownerProfile: StaffOwnerOption | null;
  incidentReference: string | null;
}

export function LessonsLearnedClient({
  entries,
  staffOptions,
  incidentOptions,
}: {
  entries: LessonLearnedView[];
  staffOptions: StaffOwnerOption[];
  incidentOptions: IncidentOption[];
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(LESSONS_LEARNED_CATEGORIES[0]);
  const [whatHappened, setWhatHappened] = useState('');
  const [whatChanged, setWhatChanged] = useState('');
  const [ownerId, setOwnerId] = useState<string>('');
  const [status, setStatus] = useState<LessonLearnedStatus>('open');
  const [incidentId, setIncidentId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setCategory(LESSONS_LEARNED_CATEGORIES[0]);
    setWhatHappened('');
    setWhatChanged('');
    setOwnerId('');
    setStatus('open');
    setIncidentId('');
  }

  function startEdit(entry: LessonLearnedView) {
    setEditingId(entry.id);
    setTitle(entry.title);
    setCategory(entry.category || LESSONS_LEARNED_CATEGORIES[0]);
    setWhatHappened(entry.what_happened);
    setWhatChanged(entry.what_changed);
    setOwnerId(entry.owner_id || '');
    setStatus(entry.status);
    setIncidentId(entry.incident_id || '');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/lessons-learned', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          title,
          category,
          whatHappened,
          whatChanged,
          ownerId: ownerId || null,
          status,
          incidentId: incidentId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Unable to save lesson learned.');
      }
      toast.success(editingId ? 'Lesson learned updated.' : 'Lesson learned added.');
      resetForm();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0E0B1F]">
            <Plus className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
            <span>{editingId ? 'Edit Lesson Learned' : 'Add Lesson Learned'}</span>
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-[#5C586E] hover:underline"
            >
              Cancel edit
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label htmlFor="ll-title" className="block text-xs font-semibold text-[#0E0B1F]">
              Title
            </label>
            <input
              id="ll-title"
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short summary of the lesson"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            />
          </div>

          <div>
            <label htmlFor="ll-category" className="block text-xs font-semibold text-[#0E0B1F]">
              Category
            </label>
            <select
              id="ll-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            >
              {LESSONS_LEARNED_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {LESSONS_LEARNED_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ll-status" className="block text-xs font-semibold text-[#0E0B1F]">
              Status
            </label>
            <select
              id="ll-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as LessonLearnedStatus)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            >
              {LESSONS_LEARNED_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {LESSONS_LEARNED_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ll-happened" className="block text-xs font-semibold text-[#0E0B1F]">
              What happened
            </label>
            <textarea
              id="ll-happened"
              required
              minLength={5}
              maxLength={2000}
              rows={3}
              value={whatHappened}
              onChange={(e) => setWhatHappened(e.target.value)}
              placeholder="Operational facts and root cause (no PII or passwords)..."
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            />
          </div>

          <div>
            <label htmlFor="ll-changed" className="block text-xs font-semibold text-[#0E0B1F]">
              What changed
            </label>
            <textarea
              id="ll-changed"
              required
              minLength={5}
              maxLength={2000}
              rows={3}
              value={whatChanged}
              onChange={(e) => setWhatChanged(e.target.value)}
              placeholder="Process, training, or technical safeguard put in place..."
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ll-owner" className="block text-xs font-semibold text-[#0E0B1F]">
              Owner
            </label>
            <select
              id="ll-owner"
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            >
              <option value="">Unassigned</option>
              {staffOptions.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.full_name || st.email} ({st.role})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ll-incident" className="block text-xs font-semibold text-[#0E0B1F]">
              Related incident (optional)
            </label>
            <select
              id="ll-incident"
              value={incidentId}
              onChange={(e) => setIncidentId(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#0E0B1F]"
            >
              <option value="">None linked</option>
              {incidentOptions.map((inc) => (
                <option key={inc.id} value={inc.id}>
                  {inc.reference_number}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{busy ? 'Saving...' : editingId ? 'Save Changes' : 'Add Entry'}</span>
        </button>
      </form>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#200C78]">
            <BookCheck className="h-4 w-4" aria-hidden="true" />
            <span>Lessons Learned Log ({entries.length})</span>
          </h2>
        </div>

        {entries.length === 0 ? (
          <p className="p-6 text-sm text-[#5C586E]">
            No lessons-learned entries recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-[#DDD9CF]">
            {entries.map((entry) => (
              <article key={entry.id} className="p-5 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#0E0B1F]">{entry.title}</h3>
                    <p className="mt-0.5 text-xs text-[#5C586E] tabular-nums">
                      {LESSONS_LEARNED_CATEGORY_LABELS[
                        entry.category as keyof typeof LESSONS_LEARNED_CATEGORY_LABELS
                      ] || entry.category}{' '}
                      · Owner:{' '}
                      {entry.ownerProfile?.full_name ||
                        entry.ownerProfile?.email ||
                        'Unassigned'}
                      {entry.incidentReference ? ` · Incident ${entry.incidentReference}` : ''} ·
                      Updated {new Date(entry.updated_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-mono text-xs font-bold uppercase ${
                        entry.status === 'closed'
                          ? 'text-[#15803D]'
                          : entry.status === 'action_taken'
                            ? 'text-[#200C78]'
                            : 'text-[#B45309]'
                      }`}
                    >
                      {LESSONS_LEARNED_STATUS_LABELS[entry.status]}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEdit(entry)}
                      className="min-h-[34px] border border-[#DDD9CF] px-3 py-1 text-xs font-semibold text-[#200C78] hover:border-[#200C78]"
                    >
                      Edit
                    </button>
                  </div>
                </div>
                <div className="grid gap-4 pt-1 text-xs text-[#0E0B1F] sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-[#5C586E]">What happened</p>
                    <p className="mt-0.5 whitespace-pre-wrap">{entry.what_happened}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#5C586E]">What changed</p>
                    <p className="mt-0.5 whitespace-pre-wrap">{entry.what_changed}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
