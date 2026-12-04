'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Lock, Save } from 'lucide-react';
import { toast } from 'sonner';
import {
  canCloseOffboardingCase,
  isOffboardingItemResolved,
  OFFBOARDING_ITEM_STATUSES,
  OFFBOARDING_ITEM_STATUS_LABELS,
  OFFBOARDING_REASON_LABELS,
  type OffboardingCaseRecord,
  type OffboardingItemRecord,
  type OffboardingItemStatus,
} from '@/lib/domain/offboarding';

export interface ProfileSummary {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

export interface OffboardingItemWithResolver extends OffboardingItemRecord {
  resolvedByProfile: ProfileSummary | null;
}

export interface OffboardingCaseDetail extends OffboardingCaseRecord {
  subject: ProfileSummary | null;
  startedByProfile: ProfileSummary | null;
  closedByProfile: ProfileSummary | null;
  items: OffboardingItemWithResolver[];
}

export function OffboardingClient({
  cases,
  initialCaseId,
  currentUserId,
}: {
  cases: OffboardingCaseDetail[];
  initialCaseId: string | null;
  currentUserId: string;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [selectedCaseId, setSelectedCaseId] = useState<string>(
    initialCaseId || cases[0]?.id || ''
  );
  const [itemEdits, setItemEdits] = useState<
    Record<string, { status: OffboardingItemStatus; note: string }>
  >({});
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [closingCase, setClosingCase] = useState(false);
  const [caseError, setCaseError] = useState<string | null>(null);

  const visibleCases = cases.filter((c) => {
    if (statusFilter === 'open') return c.status === 'open';
    if (statusFilter === 'closed') return c.status === 'closed';
    return true;
  });

  const selectedCase =
    cases.find((c) => c.id === selectedCaseId) ||
    visibleCases[0] ||
    cases[0] ||
    null;

  function getItemDraft(item: OffboardingItemWithResolver) {
    return (
      itemEdits[item.id] ?? {
        status: item.status,
        note: item.note,
      }
    );
  }

  function updateItemDraft(
    item: OffboardingItemWithResolver,
    patch: Partial<{ status: OffboardingItemStatus; note: string }>
  ) {
    const prev = getItemDraft(item);
    setItemEdits((curr) => ({
      ...curr,
      [item.id]: {
        status: patch.status ?? prev.status,
        note: patch.note ?? prev.note,
      },
    }));
  }

  async function saveItem(item: OffboardingItemWithResolver) {
    if (!selectedCase) return;
    const draft = getItemDraft(item);
    setBusyItemId(item.id);
    setCaseError(null);
    try {
      const res = await fetch(`/api/admin/offboarding/${selectedCase.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: item.id,
          status: draft.status,
          note: draft.note,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Unable to update offboarding item.';
        setCaseError(msg);
        toast.error(msg);
        return;
      }
      toast.success(`Saved: ${item.label}`);
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save item.';
      setCaseError(msg);
      toast.error(msg);
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleCloseCase() {
    if (!selectedCase) return;
    setClosingCase(true);
    setCaseError(null);
    try {
      const res = await fetch(`/api/admin/offboarding/${selectedCase.id}`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Unable to close offboarding case.';
        setCaseError(msg);
        toast.error(msg);
        return;
      }
      toast.success('Offboarding case closed.');
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to close case.';
      setCaseError(msg);
      toast.error(msg);
    } finally {
      setClosingCase(false);
    }
  }

  if (cases.length === 0) {
    return (
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-bold text-[#0E0B1F]">No Offboarding Cases</h2>
        <p className="mt-1 text-sm text-[#5C586E]">
          Use Start offboarding on a profile under Users &amp; Roles or Drivers when personnel leave
          or lose service authorization.
        </p>
      </div>
    );
  }

  const allResolved = selectedCase ? canCloseOffboardingCase(selectedCase.items) : false;
  const isSubjectSelf = Boolean(selectedCase && selectedCase.user_id === currentUserId);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left list of open & closed cases */}
      <section className="lg:col-span-5 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="space-y-3 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Cases ({visibleCases.length}/{cases.length})
            </h2>
            <div className="flex items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] p-0.5">
              {(['all', 'open', 'closed'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                    statusFilter === tab
                      ? 'bg-[#200C78] text-[#F7F6F2]'
                      : 'text-[#5C586E] hover:text-[#0E0B1F]'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab === 'open' ? 'Open' : 'Closed'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-[#DDD9CF]">
          {visibleCases.length === 0 ? (
            <p className="p-4 text-xs text-[#5C586E]">No cases match the selected filter.</p>
          ) : (
            visibleCases.map((c) => {
              const resolvedCount = c.items.filter((i) =>
                isOffboardingItemResolved(i.status)
              ).length;
              const openCount = c.items.length - resolvedCount;
              const isSelected = selectedCase?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCaseId(c.id);
                    setCaseError(null);
                  }}
                  className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors ${
                    isSelected ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">
                      {c.subject?.full_name || c.subject?.email || c.user_id}
                    </p>
                    <p
                      className={`mt-0.5 truncate text-xs ${
                        isSelected ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                      }`}
                    >
                      {OFFBOARDING_REASON_LABELS[c.reason_category]} · Effective{' '}
                      {new Date(c.effective_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                    <p className="font-semibold uppercase">
                      {c.status === 'open' ? 'Open' : 'Closed'}
                    </p>
                    <p
                      className={
                        isSelected
                          ? 'text-[#DDD9CF]'
                          : openCount > 0
                            ? 'text-[#B45309]'
                            : 'text-[#15803D]'
                      }
                    >
                      {resolvedCount}/{c.items.length} resolved
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Case detail & checklist */}
      <section className="lg:col-span-7 border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-5">
        {selectedCase ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DDD9CF] pb-4">
              <div>
                <h2 className="text-lg font-bold text-[#0E0B1F]">
                  {selectedCase.subject?.full_name ||
                    selectedCase.subject?.email ||
                    selectedCase.user_id}
                </h2>
                <p className="mt-1 text-xs text-[#5C586E] tabular-nums">
                  {selectedCase.subject?.email || 'No email'} · Role:{' '}
                  {selectedCase.subject?.role || 'Unknown'} · Reason:{' '}
                  {OFFBOARDING_REASON_LABELS[selectedCase.reason_category]} · Effective{' '}
                  {new Date(selectedCase.effective_at).toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-[#5C586E] tabular-nums">
                  Started by{' '}
                  {selectedCase.startedByProfile?.full_name ||
                    selectedCase.startedByProfile?.email ||
                    'System'}{' '}
                  on {new Date(selectedCase.created_at).toLocaleString()}
                </p>
                {selectedCase.status === 'closed' && selectedCase.closed_at && (
                  <p className="mt-1 text-xs font-medium text-[#15803D] tabular-nums">
                    Closed by{' '}
                    {selectedCase.closedByProfile?.full_name ||
                      selectedCase.closedByProfile?.email ||
                      selectedCase.closed_by}{' '}
                    on {new Date(selectedCase.closed_at).toLocaleString()}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3">
                <span
                  className={`font-mono text-xs font-bold uppercase ${
                    selectedCase.status === 'closed' ? 'text-[#15803D]' : 'text-[#B45309]'
                  }`}
                >
                  {selectedCase.status === 'closed' ? 'Closed' : 'Open'}
                </span>

                {selectedCase.status === 'open' && !isSubjectSelf && (
                  <button
                    type="button"
                    disabled={!allResolved || closingCase}
                    onClick={handleCloseCase}
                    className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap bg-[#200C78] px-4 py-2 text-xs font-bold text-[#F7F6F2] hover:bg-[#160755] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{closingCase ? 'Closing...' : 'Close case'}</span>
                  </button>
                )}
              </div>
            </div>

            {caseError && (
              <div className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs font-medium text-[#7F1D1D]">
                {caseError}
              </div>
            )}

            {isSubjectSelf && (
              <div className="border border-[#B45309]/40 bg-[#FEF3C7] p-3 text-xs text-[#92400E]">
                Administrators cannot modify or close their own offboarding case.
              </div>
            )}

            <div className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
              {selectedCase.items.map((item) => {
                const draft = getItemDraft(item);
                const isOpenItem = item.status === 'open';
                const isSaving = busyItemId === item.id;
                const readOnly = selectedCase.status === 'closed' || isSubjectSelf;

                return (
                  <div
                    key={item.id}
                    className={`p-4 space-y-2.5 ${
                      isOpenItem ? 'bg-[#FFFBEB]' : 'bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0E0B1F]">{item.label}</p>
                        <p className="text-xs text-[#5C586E] tabular-nums">
                          {item.item_kind.replaceAll('_', ' ')}
                          {item.resolved_at && (
                            <>
                              {' '}
                              · Resolved by{' '}
                              {item.resolvedByProfile?.full_name ||
                                item.resolvedByProfile?.email ||
                                item.resolved_by ||
                                'Admin'}{' '}
                              on {new Date(item.resolved_at).toLocaleString()}
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        {isOpenItem ? (
                          <span className="inline-flex items-center gap-1 text-[#B45309]">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Escalated</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#15803D]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{OFFBOARDING_ITEM_STATUS_LABELS[item.status]}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {!readOnly ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Status for ${item.label}`}
                          value={draft.status}
                          disabled={isSaving}
                          onChange={(e) =>
                            updateItemDraft(item, {
                              status: e.target.value as OffboardingItemStatus,
                            })
                          }
                          className="min-h-[38px] border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#0E0B1F]"
                        >
                          {OFFBOARDING_ITEM_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {OFFBOARDING_ITEM_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          aria-label={`Resolution note for ${item.label}`}
                          maxLength={300}
                          disabled={isSaving}
                          value={draft.note}
                          onChange={(e) => updateItemDraft(item, { note: e.target.value })}
                          placeholder="Optional note (max 300 chars, no secrets or PII)"
                          className="min-h-[38px] flex-1 min-w-[200px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#0E0B1F]"
                        />

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => saveItem(item)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap bg-[#200C78] px-3 py-1.5 text-xs font-semibold text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isSaving ? 'Saving...' : 'Save'}</span>
                        </button>
                      </div>
                    ) : (
                      item.note && (
                        <p className="text-xs text-[#5C586E]">Note: {item.note}</p>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
