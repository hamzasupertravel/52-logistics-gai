'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BellRing, CheckCircle2, Save, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_STATUSES,
  INCIDENT_STATUS_LABELS,
  type DataIncidentRecord,
  type IncidentStatus,
} from '@/lib/domain/incidents';

export interface IncidentProfileRef {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

export interface AdminIncidentView extends DataIncidentRecord {
  reporterProfile: IncidentProfileRef | null;
  notifiedByProfile: IncidentProfileRef | null;
  closedByProfile: IncidentProfileRef | null;
}

export function IncidentsClient({ incidents }: { incidents: AdminIncidentView[] }) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [selectedId, setSelectedId] = useState<string>(incidents[0]?.id || '');
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, IncidentStatus>>({});
  const [busy, setBusy] = useState(false);

  const visible = incidents.filter((inc) =>
    statusFilter === 'all' ? true : inc.status === statusFilter
  );

  const selected =
    incidents.find((inc) => inc.id === selectedId) || visible[0] || incidents[0] || null;

  const currentNotes = selected ? notesDrafts[selected.id] ?? selected.management_notes : '';
  const currentStatus = selected ? statusDrafts[selected.id] ?? selected.status : 'new';

  async function saveUpdate(payload: {
    status?: IncidentStatus;
    managementNotes?: string;
    markManagementNotified?: boolean;
  }) {
    if (!selected) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/incidents/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Unable to update incident.');
      }
      toast.success('Incident report updated.');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Incident update failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 border border-[#DDD9CF] bg-[#FFFFFF] p-4 text-xs text-[#0E0B1F]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
        <p className="font-medium">
          Legal and contractual notification decisions are made by authorized management, not by this
          system.
        </p>
      </div>

      {incidents.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="text-base font-bold text-[#0E0B1F]">No Incident Reports Filed</h2>
          <p className="mt-1 text-sm text-[#5C586E]">
            Confidential technology and data incident reports submitted through the portal will
            appear here for authorized management review.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-5 border border-[#DDD9CF] bg-[#FFFFFF]">
            <div className="space-y-3 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
                  Reports ({visible.length}/{incidents.length})
                </h2>
                <select
                  aria-label="Filter incidents by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | IncidentStatus)}
                  className="min-h-[34px] border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#0E0B1F]"
                >
                  <option value="all">All statuses</option>
                  {INCIDENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {INCIDENT_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="divide-y divide-[#DDD9CF]">
              {visible.map((inc) => {
                const isSelected = selected?.id === inc.id;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => setSelectedId(inc.id)}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isSelected ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold tabular-nums">
                        {inc.reference_number}
                      </p>
                      <p className="mt-0.5 truncate text-sm font-semibold">
                        {INCIDENT_CATEGORY_LABELS[inc.category]}
                      </p>
                      <p
                        className={`mt-0.5 truncate text-xs tabular-nums ${
                          isSelected ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                        }`}
                      >
                        Discovered {new Date(inc.discovered_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="shrink-0 text-right font-mono text-xs">
                      <p className="font-semibold uppercase">
                        {INCIDENT_STATUS_LABELS[inc.status]}
                      </p>
                      <p className={isSelected ? 'text-[#DDD9CF]' : 'text-[#5C586E]'}>
                        {inc.management_notified_at ? 'Notified' : 'Unnotified'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="lg:col-span-7 border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-5">
            {selected && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DDD9CF] pb-4">
                  <div>
                    <p className="font-mono text-xs font-bold text-[#200C78] tabular-nums">
                      {selected.reference_number}
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-[#0E0B1F]">
                      {INCIDENT_CATEGORY_LABELS[selected.category]}
                    </h2>
                    <p className="mt-1 text-xs text-[#5C586E] tabular-nums">
                      Submitted by{' '}
                      {selected.reporterProfile?.full_name ||
                        selected.reporterProfile?.email ||
                        selected.reporter_id ||
                        'Signed-in user'}{' '}
                      · Discovered {new Date(selected.discovered_at).toLocaleString()}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold uppercase text-[#200C78]">
                    {INCIDENT_STATUS_LABELS[selected.status]}
                  </span>
                </div>

                {/* Read-only original report */}
                <div className="space-y-4 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#5C586E]">
                    Original Submitted Report (Read-Only)
                  </p>
                  <div>
                    <p className="text-xs font-semibold text-[#0E0B1F]">What happened</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-[#0E0B1F]">
                      {selected.description}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#0E0B1F]">
                      Containment action taken by reporter
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-[#5C586E]">
                      {selected.containment_action || 'None entered.'}
                    </p>
                  </div>
                </div>

                {/* Management notification stamp */}
                <div className="flex flex-wrap items-center justify-between gap-3 border border-[#DDD9CF] p-4">
                  <div className="text-xs text-[#0E0B1F]">
                    {selected.management_notified_at ? (
                      <p className="flex items-center gap-1.5 font-medium text-[#15803D] tabular-nums">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Management notified by{' '}
                          {selected.notifiedByProfile?.full_name ||
                            selected.notifiedByProfile?.email ||
                            selected.management_notified_by}{' '}
                          on {new Date(selected.management_notified_at).toLocaleString()}
                        </span>
                      </p>
                    ) : (
                      <p className="text-[#5C586E]">
                        Management notification timestamp has not yet been recorded.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => saveUpdate({ markManagementNotified: true })}
                    className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap border border-[#200C78] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#200C78] hover:bg-[#F7F6F2] disabled:opacity-60"
                  >
                    <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mark management notified</span>
                  </button>
                </div>

                {/* Status & management notes */}
                <div className="space-y-4 border-t border-[#DDD9CF] pt-4">
                  <div>
                    <label
                      htmlFor="incident-status"
                      className="block text-xs font-semibold text-[#0E0B1F]"
                    >
                      Incident status
                    </label>
                    <select
                      id="incident-status"
                      value={currentStatus}
                      onChange={(e) =>
                        setStatusDrafts((curr) => ({
                          ...curr,
                          [selected.id]: e.target.value as IncidentStatus,
                        }))
                      }
                      className="mt-1 min-h-[40px] w-full max-w-xs border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
                    >
                      {INCIDENT_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {INCIDENT_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                    {selected.status === 'closed' && selected.closed_at && (
                      <p className="mt-1 text-xs text-[#5C586E] tabular-nums">
                        Closed by{' '}
                        {selected.closedByProfile?.full_name ||
                          selected.closedByProfile?.email ||
                          selected.closed_by}{' '}
                        on {new Date(selected.closed_at).toLocaleString()}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="incident-mgmt-notes"
                      className="block text-xs font-semibold text-[#0E0B1F]"
                    >
                      Management notes
                    </label>
                    <textarea
                      id="incident-mgmt-notes"
                      rows={4}
                      maxLength={1500}
                      value={currentNotes}
                      onChange={(e) =>
                        setNotesDrafts((curr) => ({
                          ...curr,
                          [selected.id]: e.target.value,
                        }))
                      }
                      placeholder="Document containment verification, escalation steps, and closure summary..."
                      className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      saveUpdate({
                        status: currentStatus,
                        managementNotes: currentNotes,
                      })
                    }
                    className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{busy ? 'Saving...' : 'Save Management Update'}</span>
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
