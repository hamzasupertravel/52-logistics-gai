'use client';

import { useState } from 'react';
import { CheckCircle2, Send, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  INCIDENT_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  type IncidentCategory,
} from '@/lib/domain/incidents';

function defaultLocalDatetimeValue(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

export function ReportIncidentClient() {
  const [discoveredAt, setDiscoveredAt] = useState<string>(defaultLocalDatetimeValue);
  const [category, setCategory] = useState<IncidentCategory>('phone_or_device');
  const [description, setDescription] = useState('');
  const [containmentAction, setContainmentAction] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    message: string;
    referenceNumber: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setConfirmation(null);

    try {
      const res = await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discoveredAt: new Date(discoveredAt).toISOString(),
          category,
          description,
          containmentAction,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Unable to submit incident report.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      setConfirmation({
        message: json.message,
        referenceNumber: json.referenceNumber,
      });
      setDescription('');
      setContainmentAction('');
      toast.success(`Report submitted (${json.referenceNumber}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Submission failed.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-start gap-3 border border-[#B91C1C]/40 bg-[#FEE2E2] p-4 text-sm text-[#7F1D1D]">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <p className="font-semibold leading-relaxed">
          Do not paste FedEx data, passwords, one-time codes, customer or shipment information, or
          screenshots here. Describe what happened in your own words. Call management right away if
          the problem is urgent.
        </p>
      </div>

      {confirmation && (
        <div className="flex items-start gap-3 border border-[#15803D]/40 bg-[#DCFCE7] p-5 text-sm text-[#14532D]">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">{confirmation.message}</p>
            <p className="mt-1 font-mono text-xs tabular-nums">
              Reference number: {confirmation.referenceNumber}
            </p>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="incident-discovered-at"
              className="block text-xs font-semibold text-[#0E0B1F]"
            >
              Discovered date and time
            </label>
            <input
              id="incident-discovered-at"
              type="datetime-local"
              required
              value={discoveredAt}
              onChange={(e) => setDiscoveredAt(e.target.value)}
              className="mt-1 min-h-[42px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#0E0B1F]"
            />
          </div>

          <div>
            <label
              htmlFor="incident-category"
              className="block text-xs font-semibold text-[#0E0B1F]"
            >
              Affected category
            </label>
            <select
              id="incident-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as IncidentCategory)}
              className="mt-1 min-h-[42px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
            >
              {INCIDENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {INCIDENT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="incident-description"
              className="block text-xs font-semibold text-[#0E0B1F]"
            >
              Short description (10 to 1500 characters)
            </label>
            <span className="font-mono text-xs text-[#5C586E] tabular-nums">
              {description.trim().length}/1500
            </span>
          </div>
          <textarea
            id="incident-description"
            required
            minLength={10}
            maxLength={1500}
            rows={5}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what happened in your own words without including passwords, codes, or shipment/customer details..."
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="incident-containment"
              className="block text-xs font-semibold text-[#0E0B1F]"
            >
              Containment action taken (optional, up to 1000 characters)
            </label>
            <span className="font-mono text-xs text-[#5C586E] tabular-nums">
              {containmentAction.trim().length}/1000
            </span>
          </div>
          <textarea
            id="incident-containment"
            maxLength={1000}
            rows={3}
            value={containmentAction}
            onChange={(e) => setContainmentAction(e.target.value)}
            placeholder="Example: Locked phone, signed out of portal, disconnected lost device..."
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
          />
        </div>

        {errorMsg && (
          <p className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs font-medium text-[#7F1D1D]">
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-[44px] items-center gap-2 bg-[#200C78] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span>{submitting ? 'Submitting...' : 'Submit Confidential Report'}</span>
        </button>
      </form>
    </div>
  );
}
