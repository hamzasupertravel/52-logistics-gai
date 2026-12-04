'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldAlert, UserMinus, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  OFFBOARDING_REASON_CATEGORIES,
  OFFBOARDING_REASON_LABELS,
  type OffboardingReasonCategory,
} from '@/lib/domain/offboarding';

interface StartOffboardingModalProps {
  open: boolean;
  targetUserId: string;
  targetLabel: string;
  onClose: () => void;
}

function defaultLocalDatetimeValue(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

export function StartOffboardingModal({
  open,
  targetUserId,
  targetLabel,
  onClose,
}: StartOffboardingModalProps) {
  const router = useRouter();
  const [reasonCategory, setReasonCategory] = useState<OffboardingReasonCategory>('resignation');
  const [effectiveAt, setEffectiveAt] = useState<string>(defaultLocalDatetimeValue);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/offboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: targetUserId,
          reasonCategory,
          effectiveAt: effectiveAt ? new Date(effectiveAt).toISOString() : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Unable to start offboarding case.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }
      toast.success('Offboarding case started and portal access removed.');
      onClose();
      const caseId = json.case?.id;
      router.push(caseId ? `/admin/offboarding?caseId=${caseId}` : '/admin/offboarding');
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start offboarding.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="start-offboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E0B1F]/60 p-4"
    >
      <form
        onSubmit={handleConfirm}
        className="w-full max-w-lg border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DDD9CF] pb-3">
          <div>
            <h2
              id="start-offboarding-title"
              className="flex items-center gap-2 text-base font-bold text-[#0E0B1F]"
            >
              <UserMinus className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
              <span>Start Offboarding</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#5C586E]">{targetLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offboarding dialog"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center border border-[#DDD9CF] text-[#5C586E] hover:text-[#0E0B1F]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-start gap-2.5 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="font-semibold">
            This immediately removes portal access. Records are kept.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="offboarding-reason-cat"
              className="block text-xs font-semibold text-[#0E0B1F]"
            >
              Reason category
            </label>
            <select
              id="offboarding-reason-cat"
              value={reasonCategory}
              onChange={(e) => setReasonCategory(e.target.value as OffboardingReasonCategory)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            >
              {OFFBOARDING_REASON_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {OFFBOARDING_REASON_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="offboarding-effective-at"
              className="block text-xs font-semibold text-[#0E0B1F]"
            >
              Effective date and time
            </label>
            <input
              id="offboarding-effective-at"
              type="datetime-local"
              required
              value={effectiveAt}
              onChange={(e) => setEffectiveAt(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#0E0B1F]"
            />
          </div>
        </div>

        {errorMsg && (
          <p className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-2.5 text-xs font-medium text-[#7F1D1D]">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#DDD9CF] pt-4">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[40px] border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[40px] bg-[#B91C1C] px-4 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-60"
          >
            {submitting ? 'Starting offboarding...' : 'Confirm & Start Offboarding'}
          </button>
        </div>
      </form>
    </div>
  );
}
