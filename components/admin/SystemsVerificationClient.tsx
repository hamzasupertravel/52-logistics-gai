'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, RotateCcw, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import {
  COMPLETION_EVIDENCE_LABELS,
  SYSTEM_LESSON_STATUS_LABELS,
  type CompletionEvidenceType,
  type SystemLessonStatus,
} from '@/lib/domain/system-lessons';

export interface AdminSystemVerificationRow {
  progressId: string;
  driverId: string;
  driverName: string;
  driverEmail: string;
  terminalName: string;
  systemName: string;
  systemSlug: string;
  lessonVersion: number;
  completionEvidence: CompletionEvidenceType;
  status: SystemLessonStatus;
  quizAttemptsUsed: number;
  maxAttempts: number;
  practicalNotes: string | null;
  resetReason: string | null;
  dueAt: string | null;
  expiresAt: string | null;
  activityDate: string | null;
}

export function SystemsVerificationClient({
  rows,
}: {
  rows: AdminSystemVerificationRow[];
}) {
  const router = useRouter();
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [resetReasonById, setResetReasonById] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'awaiting_practical' | 'all'>(
    'awaiting_practical'
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const awaitingRows = rows.filter((r) => r.status === 'awaiting_practical');
  const displayRows = statusFilter === 'awaiting_practical' ? awaitingRows : rows;

  async function submitAction(
    progressId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setBusyKey(`${String(payload.action)}:${progressId}`);
    try {
      const res = await fetch('/api/admin/systems/verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ progressId, ...payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Action could not be completed.');
      }
      toast.success(successMsg);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification action failed.');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStatusFilter('awaiting_practical')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-bold uppercase ${
              statusFilter === 'awaiting_practical'
                ? 'bg-[#200C78] text-[#F7F6F2]'
                : 'border border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'
            }`}
          >
            Awaiting Verification ({awaitingRows.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-bold uppercase ${
              statusFilter === 'all'
                ? 'bg-[#200C78] text-[#F7F6F2]'
                : 'border border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'
            }`}
          >
            All Progress &amp; Resets ({rows.length})
          </button>
        </div>
        <p className="font-mono text-xs text-[#5C586E]">
          MFA &amp; Authorized Management Required
        </p>
      </div>

      {displayRows.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center text-sm text-[#5C586E]">
          {statusFilter === 'awaiting_practical'
            ? 'No drivers are currently awaiting practical verification or vendor evidence confirmation.'
            : 'No driver system lesson progress records found yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {displayRows.map((row) => {
            const note = (notesById[row.progressId] || '').trim();
            const resetReason = (resetReasonById[row.progressId] || '').trim();
            const isVendor = row.completionEvidence === 'vendor_evidence';

            return (
              <article
                key={row.progressId}
                className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4"
              >
                <div className="flex flex-col gap-2 border-b border-[#DDD9CF] pb-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-base font-bold text-[#0E0B1F]">
                      {row.driverName}{' '}
                      <span className="font-mono text-xs font-normal text-[#5C586E]">
                        ({row.driverEmail})
                      </span>
                    </p>
                    <p className="mt-1 font-mono text-xs text-[#5C586E]">
                      {row.systemName} (v{row.lessonVersion}) · {row.terminalName}
                    </p>
                    <p className="mt-1 text-xs text-[#5C586E]">
                      Evidence: <span className="font-semibold text-[#0E0B1F]">{COMPLETION_EVIDENCE_LABELS[row.completionEvidence]}</span>
                      {row.activityDate
                        ? ` · Updated ${new Date(row.activityDate).toLocaleString()}`
                        : ''}
                    </p>
                  </div>

                  <span className="self-start border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1 font-mono text-xs font-bold uppercase text-[#200C78]">
                    {SYSTEM_LESSON_STATUS_LABELS[row.status]}
                  </span>
                </div>

                {row.practicalNotes && (
                  <p className="text-xs text-[#5C586E]">
                    <span className="font-semibold text-[#0E0B1F]">Latest note:</span>{' '}
                    {row.practicalNotes}
                  </p>
                )}

                {row.status === 'awaiting_practical' && (
                  <div className="space-y-3 bg-[#F7F6F2] p-4">
                    <label
                      htmlFor={`note_${row.progressId}`}
                      className="block text-xs font-semibold uppercase tracking-wide text-[#5C586E]"
                    >
                      Verification / Feedback Note (Required for Verify or Not Yet)
                    </label>
                    <input
                      id={`note_${row.progressId}`}
                      type="text"
                      value={notesById[row.progressId] || ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({
                          ...prev,
                          [row.progressId]: e.target.value,
                        }))
                      }
                      placeholder={
                        isVendor
                          ? 'e.g., Confirmed FedEx completion certificate on file'
                          : 'e.g., Supervised sample pre-trip DVIR verified on tractor'
                      }
                      className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
                    />

                    <div className="flex flex-wrap gap-2">
                      {isVendor ? (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() =>
                            submitAction(
                              row.progressId,
                              {
                                action: 'confirm_vendor_evidence',
                                notes: note,
                              },
                              `Vendor completion evidence confirmed for ${row.driverName}.`
                            )
                          }
                          className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#15803D] px-4 py-2 text-xs font-bold uppercase text-[#FFFFFF] hover:bg-[#166534] disabled:opacity-50"
                        >
                          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                          <span>Confirm Vendor Completion Evidence</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => {
                              if (note.length < 3) {
                                toast.error('Enter a short verification note first.');
                                return;
                              }
                              submitAction(
                                row.progressId,
                                { action: 'verify', notes: note },
                                `Practical completion verified for ${row.driverName}.`
                              );
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#15803D] px-4 py-2 text-xs font-bold uppercase text-[#FFFFFF] hover:bg-[#166534] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Verify</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => {
                              if (note.length < 3) {
                                toast.error('Enter a short note explaining what is still needed.');
                                return;
                              }
                              submitAction(
                                row.progressId,
                                { action: 'not_yet', notes: note },
                                `Returned ${row.driverName} to In Progress with feedback.`
                              );
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#B91C1C] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Not Yet</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2 border-t border-[#DDD9CF] pt-3 sm:flex-row">
                  <input
                    type="text"
                    value={resetReasonById[row.progressId] || ''}
                    onChange={(e) =>
                      setResetReasonById((prev) => ({
                        ...prev,
                        [row.progressId]: e.target.value,
                      }))
                    }
                    placeholder="Audit reason to reset this lesson (min 5 chars)..."
                    aria-label={`Reset reason for ${row.driverName} — ${row.systemName}`}
                    className="min-h-[38px] flex-1 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs text-[#0E0B1F]"
                  />
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => {
                      if (resetReason.length < 5) {
                        toast.error('Enter an audit reason (at least 5 characters) to reset.');
                        return;
                      }
                      submitAction(
                        row.progressId,
                        { action: 'reset', reason: resetReason },
                        `Reset ${row.systemName} lesson for ${row.driverName}.`
                      );
                    }}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 border border-[#DDD9CF] px-3 py-1.5 text-xs font-bold uppercase text-[#B91C1C] hover:border-[#B91C1C] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset Lesson</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
