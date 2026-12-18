'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { parseReminderIntervalsInput } from '@/lib/compliance/expiry';

interface FormsRetentionClientProps {
  minDoublesTriplesYears: number;
  documentReminders: { days: number[]; emailEnabled: boolean };
  authorizedManagement: boolean;
  cdlUpload: { enabled: boolean; reason: string; verified: boolean };
  dotMedical: { enabled: boolean; reason: string; verified: boolean };
  voluntaryDemographics: { enabled: boolean; reason: string; verified: boolean };
  retention: {
    incomplete_application_days: number;
    resume_token_expiry_days: number;
    missing_item_token_expiry_days: number;
    rejected_application_retention_days: number;
    audit_log_retention_days: number;
    pending_legal_approval: boolean;
    verified: boolean;
  };
}

export function FormsRetentionClient({
  minDoublesTriplesYears,
  documentReminders,
  authorizedManagement,
  cdlUpload,
  dotMedical,
  voluntaryDemographics,
  retention,
}: FormsRetentionClientProps) {
  const router = useRouter();
  const [minDoublesYears, setMinDoublesYears] = useState(String(minDoublesTriplesYears));
  const [reminderDaysInput, setReminderDaysInput] = useState(documentReminders.days.join(', '));
  const [reminderEmailEnabled, setReminderEmailEnabled] = useState(documentReminders.emailEnabled);
  const [reminderError, setReminderError] = useState<string | null>(null);

  const [cdlEnabled, setCdlEnabled] = useState(cdlUpload.enabled);
  const [cdlReason, setCdlReason] = useState(cdlUpload.reason);
  const [cdlVerified, setCdlVerified] = useState(cdlUpload.verified);

  const [dotEnabled, setDotEnabled] = useState(dotMedical.enabled);
  const [dotReason, setDotReason] = useState(dotMedical.reason);
  const [dotVerified, setDotVerified] = useState(dotMedical.verified);

  const [demoEnabled, setDemoEnabled] = useState(voluntaryDemographics.enabled);
  const [demoReason, setDemoReason] = useState(voluntaryDemographics.reason);
  const [demoVerified, setDemoVerified] = useState(voluntaryDemographics.verified);

  const [retState, setRetState] = useState(retention);
  const [previewResult, setPreviewResult] = useState<{
    incompleteEligible: number;
    rejectedEligible: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveSetting(
    key:
      | 'min_doubles_triples_years'
      | 'cdl_upload_enabled'
      | 'dot_medical_upload_enabled'
      | 'voluntary_demographics_enabled'
      | 'retention_policy'
      | 'document_reminder_intervals'
      | 'document_reminder_email_enabled',
    verified: boolean,
    value: Record<string, unknown>
  ) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, verified, value }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save setting.');
      toast.success(`Updated ${key.replace(/_/g, ' ')}.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function runRetentionAction(action: 'preview_retention_cleanup' | 'execute_retention_cleanup') {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Retention operation failed.');
      if (json.dryRun) {
        setPreviewResult({
          incompleteEligible: json.incompleteEligible,
          rejectedEligible: json.rejectedEligible,
        });
        toast.info('Retention dry-run preview updated.');
      } else {
        setPreviewResult(null);
        toast.success(`Anonymized ${json.anonymizedCount ?? 0} expired application record(s).`);
        router.refresh();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <div className="border-b border-[#DDD9CF] pb-3">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Minimum Doubles/Triples Driving Experience (Years)
          </h2>
          <p className="mt-1 text-xs text-[#5C586E]">
            Company qualification flag threshold (0 to 20 years, default 0). When set above 0,
            applications reporting fewer doubles/triples years receive a recruiter review flag. It
            never auto-rejects applicants.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-48">
            <label
              htmlFor="minDoublesYears"
              className="block text-xs font-semibold text-[#5C586E]"
            >
              Minimum Years (0–20)
            </label>
            <input
              id="minDoublesYears"
              type="number"
              min={0}
              max={20}
              step={0.5}
              value={minDoublesYears}
              onChange={(e) => setMinDoublesYears(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              saveSetting('min_doubles_triples_years', true, {
                years: Number(minDoublesYears || 0),
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save Minimum Experience</span>
          </button>
        </div>
      </section>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <div className="border-b border-[#DDD9CF] pb-3">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Driver Document Expiry Reminders
          </h2>
          <p className="mt-1 text-xs text-[#5C586E]">
            Configure how many days before expiration active drivers receive compliance reminders,
            and whether reminder emails are sent during the daily maintenance run.
          </p>
        </div>

        {!authorizedManagement && (
          <div className="border border-[#B45309]/40 bg-[#FEF3C7] p-3 text-xs text-[#92400E]">
            Needs authorized management — only active administrators marked as authorized management
            can change document reminder days or email delivery.
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label
              htmlFor="documentReminderDays"
              className="block text-xs font-semibold text-[#5C586E]"
            >
              Reminder Days (comma list, 0–365, max 12)
            </label>
            <input
              id="documentReminderDays"
              type="text"
              value={reminderDaysInput}
              disabled={!authorizedManagement || busy}
              onChange={(e) => {
                setReminderDaysInput(e.target.value);
                setReminderError(null);
              }}
              placeholder="90, 60, 30, 15, 7, 1, 0"
              className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm disabled:opacity-60"
            />
            <p className="text-[11px] text-[#5C586E]">0 means on the expiration date</p>
            {reminderError && (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {reminderError}
              </p>
            )}
            <button
              type="button"
              disabled={!authorizedManagement || busy}
              onClick={() => {
                const parsed = parseReminderIntervalsInput(reminderDaysInput);
                if (!parsed.ok) {
                  setReminderError(parsed.error);
                  return;
                }
                setReminderError(null);
                setReminderDaysInput(parsed.days.join(', '));
                void saveSetting('document_reminder_intervals', true, { days: parsed.days });
              }}
              className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Reminder Days</span>
            </button>
          </div>

          <div className="space-y-3 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
            <label className="flex items-start gap-2.5 text-xs font-medium text-[#0E0B1F] cursor-pointer">
              <input
                type="checkbox"
                checked={reminderEmailEnabled}
                disabled={!authorizedManagement || busy}
                onChange={(e) => setReminderEmailEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#200C78]"
              />
              <span>
                <strong className="block">Send Reminder Emails Automatically</strong>
                <span className="mt-0.5 block text-[#5C586E]">
                  When enabled, daily maintenance sends one email per new reminder or expired
                  notice using the &ldquo;Driver Document Expiry Reminder&rdquo; template. Keep off
                  until email delivery is verified.
                </span>
              </span>
            </label>
            <button
              type="button"
              disabled={!authorizedManagement || busy}
              onClick={() =>
                void saveSetting('document_reminder_email_enabled', true, {
                  enabled: reminderEmailEnabled,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Reminder Email Setting</span>
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            CDL Front &amp; Back Documents — Always Required
          </h2>
          <p className="text-xs text-[#5C586E]">
            CDL front and CDL back documents are now always required on every application and
            missing-item submission. These legacy toggle controls are retained for launch-checklist
            records and no longer change application behavior.
          </p>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={cdlEnabled}
              onChange={(e) => setCdlEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Legacy Flag (No longer changes requirement — always required)</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={cdlVerified}
              onChange={(e) => setCdlVerified(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>HR / Owner Configuration Confirmed (Launch Gate)</span>
          </label>
          <input
            type="text"
            value={cdlReason}
            onChange={(e) => setCdlReason(e.target.value)}
            placeholder="Configuration note..."
            className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              saveSetting('cdl_upload_enabled', cdlVerified, {
                enabled: cdlEnabled,
                reason: cdlReason,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save CDL Record</span>
          </button>
        </section>

        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            DOT Medical Card — Always Required
          </h2>
          <p className="text-xs text-[#5C586E]">
            DOT medical card documents are now always required on every application and missing-item
            submission. These legacy toggle controls are retained for launch-checklist records and
            no longer change application behavior.
          </p>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={dotEnabled}
              onChange={(e) => setDotEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Legacy Flag (No longer changes requirement — always required)</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={dotVerified}
              onChange={(e) => setDotVerified(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>HR / Owner Configuration Confirmed (Launch Gate)</span>
          </label>
          <input
            type="text"
            value={dotReason}
            onChange={(e) => setDotReason(e.target.value)}
            placeholder="Configuration note..."
            className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              saveSetting('dot_medical_upload_enabled', dotVerified, {
                enabled: dotEnabled,
                reason: dotReason,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save DOT Record</span>
          </button>
        </section>

        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Segregated Voluntary Demographics (EEO) Gate
          </h2>
          <p className="text-xs text-[#5C586E]">
            Keep disabled until legal counsel approves EEO self-identification wording. Responses
            are isolated in <code className="font-mono">voluntary_demographics</code> and never
            exposed to recruiters.
          </p>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={demoEnabled}
              onChange={(e) => setDemoEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Enable Segregated Voluntary Demographics Step</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={demoVerified}
              onChange={(e) => setDemoVerified(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Legal / HR Wording Confirmed (Launch Gate)</span>
          </label>
          <input
            type="text"
            value={demoReason}
            onChange={(e) => setDemoReason(e.target.value)}
            placeholder="Legal/HR approval note..."
            className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              saveSetting('voluntary_demographics_enabled', demoVerified, {
                enabled: demoEnabled,
                reason: demoReason,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save EEO Demographics Gate</span>
          </button>
        </section>
      </div>

      {/* Retention Policy & Anonymization */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <div className="border-b border-[#DDD9CF] pb-3">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Data Retention Windows &amp; Legal Approval
          </h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <div>
            <label className="block text-xs font-semibold text-[#5C586E]">
              Incomplete Apps (Days)
            </label>
            <input
              type="number"
              value={retState.incomplete_application_days}
              onChange={(e) =>
                setRetState({ ...retState, incomplete_application_days: Number(e.target.value) })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C586E]">
              Resume Token (Days)
            </label>
            <input
              type="number"
              value={retState.resume_token_expiry_days}
              onChange={(e) =>
                setRetState({ ...retState, resume_token_expiry_days: Number(e.target.value) })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C586E]">
              Missing-Item Token (Days)
            </label>
            <input
              type="number"
              value={retState.missing_item_token_expiry_days}
              onChange={(e) =>
                setRetState({
                  ...retState,
                  missing_item_token_expiry_days: Number(e.target.value),
                })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C586E]">
              Rejected Apps (Days)
            </label>
            <input
              type="number"
              value={retState.rejected_application_retention_days}
              onChange={(e) =>
                setRetState({
                  ...retState,
                  rejected_application_retention_days: Number(e.target.value),
                })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C586E]">
              Audit Log (Days)
            </label>
            <input
              type="number"
              value={retState.audit_log_retention_days}
              onChange={(e) =>
                setRetState({ ...retState, audit_log_retention_days: Number(e.target.value) })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
          <input
            type="checkbox"
            checked={retState.verified}
            onChange={(e) =>
              setRetState({
                ...retState,
                verified: e.target.checked,
                pending_legal_approval: !e.target.checked,
              })
            }
            className="h-4 w-4 accent-[#200C78]"
          />
          <span>Legal / HR Sign-Off Recorded for Retention Schedule</span>
        </label>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              saveSetting('retention_policy', retState.verified, {
                incomplete_application_days: retState.incomplete_application_days,
                resume_token_expiry_days: retState.resume_token_expiry_days,
                missing_item_token_expiry_days: retState.missing_item_token_expiry_days,
                rejected_application_retention_days: retState.rejected_application_retention_days,
                audit_log_retention_days: retState.audit_log_retention_days,
                pending_legal_approval: retState.pending_legal_approval,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save Retention Policy</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => runRetentionAction('preview_retention_cleanup')}
            className="inline-flex min-h-[40px] items-center gap-2 border border-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#200C78]"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Preview Eligible Records (Dry Run)</span>
          </button>
        </div>

        {previewResult && (
          <div className="border border-[#B45309]/50 bg-[#FEF3C7] p-4 space-y-2 text-xs">
            <p className="font-bold text-[#0E0B1F]">
              Dry Run: {previewResult.incompleteEligible} stale incomplete application(s) and{' '}
              {previewResult.rejectedEligible} expired rejected/archived record(s) eligible for
              anonymization.
            </p>
            {previewResult.incompleteEligible + previewResult.rejectedEligible > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => runRetentionAction('execute_retention_cleanup')}
                className="inline-flex min-h-[38px] items-center gap-1.5 bg-[#B91C1C] px-3 py-1.5 text-xs font-bold uppercase text-[#FFFFFF]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Confirm &amp; Execute Anonymization</span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
