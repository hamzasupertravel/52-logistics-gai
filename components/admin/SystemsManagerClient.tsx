'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Lock,
  Save,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  classifyHttpLinkOutcome,
  isSafeExternalUrl,
  type LinkProbeOutcome,
} from '@/lib/domain/rules';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  TerminalChips,
  TerminalFilterSelect,
  TerminalIdsField,
  matchesAdminTerminalFilter,
} from '@/components/admin/TerminalAssignmentControls';

export interface AdminSystemResourceRow {
  id: string;
  slug: string;
  name: string;
  resource_type:
    | 'mobile_app'
    | 'web_portal'
    | 'telephone_procedure'
    | 'restricted_procedure'
    | 'external_reference';
  purpose: string;
  account_creator: string;
  ios_url: string | null;
  android_url: string | null;
  web_url: string | null;
  phone_number: string | null;
  training_video_url: string | null;
  first_login_steps: string;
  company_config: string;
  support_contact: string;
  privacy_warning: string;
  is_restricted: boolean;
  is_required: boolean;
  owner_approved: boolean;
  last_link_test_at: string | null;
  last_link_test_ok: boolean | null;
  sort_order: number;
  terminal_ids?: string[];
  lessonSummary?: {
    version_number: number;
    approval_state: string;
    source_url: string | null;
    visual_walkthrough_url: string | null;
  } | null;
}

interface LinkCheckEntry {
  field: string;
  url: string;
  ok: boolean;
  outcome?: LinkProbeOutcome;
  status: number;
  method: string;
  error?: string;
}

interface BulkLinkSystemEntry {
  systemId: string;
  slug: string;
  name: string;
  allOk: boolean;
  results: LinkCheckEntry[];
  failedUrls: LinkCheckEntry[];
  blockedUrls?: LinkCheckEntry[];
}

function getLinkOutcome(entry: LinkCheckEntry): LinkProbeOutcome {
  if (entry.outcome) return entry.outcome;
  if (entry.ok) return 'ok';
  return classifyHttpLinkOutcome(entry.status);
}

function OpenLinkButton({ url }: { url: string }) {
  if (!isSafeExternalUrl(url)) {
    return (
      <span className="inline-flex shrink-0 items-center border border-[#DDD9CF] bg-[#F7F6F2] px-2 py-0.5 font-sans text-[11px] font-semibold uppercase text-[#5C586E]">
        Unsafe URL
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex shrink-0 items-center gap-1 border border-current bg-[#FFFFFF] px-2 py-0.5 font-sans text-[11px] font-bold uppercase hover:opacity-80"
    >
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
      <span>Open link</span>
    </a>
  );
}

export function SystemsManagerClient({
  resources,
  terminals = [],
  isAdmin,
}: {
  resources: AdminSystemResourceRow[];
  terminals?: TerminalSummary[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [terminalFilter, setTerminalFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(resources[0]?.id || '');
  const selected = resources.find((r) => r.id === selectedId) || resources[0];
  const [form, setForm] = useState<AdminSystemResourceRow | null>(
    selected ? { ...selected, terminal_ids: selected.terminal_ids ?? [] } : null
  );
  const [busy, setBusy] = useState(false);
  const [singleLinkResults, setSingleLinkResults] = useState<{
    systemName: string;
    results: LinkCheckEntry[];
  } | null>(null);
  const [bulkLinkResults, setBulkLinkResults] = useState<BulkLinkSystemEntry[] | null>(null);

  const filteredResources = resources.filter((r) =>
    matchesAdminTerminalFilter(r.terminal_ids, terminalFilter)
  );

  function selectResource(r: AdminSystemResourceRow) {
    setSelectedId(r.id);
    setForm({ ...r, terminal_ids: r.terminal_ids ?? [] });
    setSingleLinkResults(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/systems', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: form.id,
          slug: form.slug,
          name: form.name,
          resourceType: form.resource_type,
          purpose: form.purpose,
          accountCreator: form.account_creator,
          iosUrl: form.ios_url || null,
          androidUrl: form.android_url || null,
          webUrl: form.web_url || null,
          phoneNumber: form.phone_number || null,
          trainingVideoUrl: form.training_video_url || null,
          firstLoginSteps: form.first_login_steps,
          companyConfig: form.company_config,
          supportContact: form.support_contact,
          privacyWarning: form.privacy_warning,
          isRestricted: form.is_restricted,
          isRequired: form.is_required,
          ownerApproved: form.owner_approved,
          sortOrder: Number(form.sort_order || 0),
          terminalIds: form.terminal_ids ?? [],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save system resource.');
      toast.success(`Saved ${form.name}.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestLinks() {
    if (!form) return;
    setBusy(true);
    setBulkLinkResults(null);
    try {
      const res = await fetch('/api/admin/systems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_links', id: form.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Link check failed.');
      const results = (json.results ?? []) as LinkCheckEntry[];
      setSingleLinkResults({
        systemName: form.name,
        results,
      });
      const failedItems = results.filter((r) => getLinkOutcome(r) === 'failed');
      const blockedItems = results.filter((r) => getLinkOutcome(r) === 'blocked');
      if (json.allOk) {
        toast.success(`All configured links for ${form.name} returned reachable HTTP statuses.`);
      } else if (failedItems.length > 0) {
        const failedList = failedItems.map((u) => u.url).join(', ');
        toast.error(
          `Failed link(s) for ${form.name}: ${failedList}${
            blockedItems.length > 0 ? ` (${blockedItems.length} need manual check)` : ''
          }`
        );
      } else {
        toast.warning(
          `${blockedItems.length} link(s) for ${form.name} blocked automated checks — open in your browser to confirm.`
        );
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Link check failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestAllLinks() {
    setBusy(true);
    setSingleLinkResults(null);
    try {
      const res = await fetch('/api/admin/systems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_all_links' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Bulk link check failed.');
      const entries = (json.resultsBySystem ?? []) as BulkLinkSystemEntry[];
      setBulkLinkResults(entries);
      const failingSystems = entries.filter((entry) =>
        entry.results.some((r) => getLinkOutcome(r) === 'failed')
      ).length;
      const manualCheckSystems = entries.filter((entry) =>
        entry.results.some((r) => getLinkOutcome(r) === 'blocked')
      ).length;
      if (json.allOk) {
        toast.success(`All ${json.testedSystemsCount} systems passed link checks.`);
      } else if (failingSystems > 0) {
        toast.error(
          `${failingSystems} failing, ${manualCheckSystems} need manual check across ${json.testedSystemsCount} systems.`
        );
      } else {
        toast.warning(
          `0 failing, ${manualCheckSystems} need manual check across ${json.testedSystemsCount} systems.`
        );
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk link check failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!form) return null;

  const hasAnyTestableUrl = Boolean(
    form.ios_url ||
      form.android_url ||
      form.web_url ||
      form.lessonSummary?.source_url ||
      form.lessonSummary?.visual_walkthrough_url
  );

  const bulkFailingCount = bulkLinkResults
    ? bulkLinkResults.filter((entry) =>
        entry.results.some((r) => getLinkOutcome(r) === 'failed')
      ).length
    : 0;
  const bulkManualCheckCount = bulkLinkResults
    ? bulkLinkResults.filter((entry) =>
        entry.results.some((r) => getLinkOutcome(r) === 'blocked')
      ).length
    : 0;

  return (
    <div className="space-y-6">
      {bulkLinkResults && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Bulk Link Check Results ({bulkFailingCount} failing, {bulkManualCheckCount} need manual
              check)
            </h2>
            <button
              type="button"
              onClick={() => setBulkLinkResults(null)}
              className="text-xs font-semibold text-[#5C586E] hover:text-[#0E0B1F]"
            >
              Dismiss
            </button>
          </div>
          <div className="mt-3 divide-y divide-[#DDD9CF]">
            {bulkLinkResults.map((entry) => {
              const failedItems = entry.results.filter((r) => getLinkOutcome(r) === 'failed');
              const blockedItems = entry.results.filter((r) => getLinkOutcome(r) === 'blocked');

              return (
                <div key={entry.systemId} className="py-2 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-[#0E0B1F]">
                    {failedItems.length > 0 ? (
                      <XCircle className="h-3.5 w-3.5 text-[#B91C1C]" aria-hidden="true" />
                    ) : blockedItems.length > 0 ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                    )}
                    <span>{entry.name}</span>
                    <span className="font-mono text-[#5C586E]">
                      ({entry.results.length} URL{entry.results.length === 1 ? '' : 's'})
                    </span>
                  </p>
                  {failedItems.length > 0 && (
                    <ul className="mt-1.5 space-y-1 pl-5 text-[#991B1B]">
                      {failedItems.map((fail) => (
                        <li
                          key={`${entry.systemId}_fail_${fail.field}_${fail.url}`}
                          className="flex flex-wrap items-center justify-between gap-2 font-mono"
                        >
                          <span>
                            {fail.field}: {fail.url} — {fail.error || `HTTP ${fail.status}`}
                          </span>
                          <OpenLinkButton url={fail.url} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {blockedItems.length > 0 && (
                    <ul className="mt-1.5 space-y-1 pl-5 text-[#92400E]">
                      {blockedItems.map((blocked) => (
                        <li
                          key={`${entry.systemId}_blocked_${blocked.field}_${blocked.url}`}
                          className="flex flex-wrap items-center justify-between gap-2 border border-[#F59E0B]/40 bg-[#FFFBEB] px-2 py-1 font-mono"
                        >
                          <span>
                            {blocked.field}: {blocked.url} — Blocked for automated check — open it in
                            your browser and confirm it works.
                            {blocked.status ? ` (HTTP ${blocked.status})` : ''}
                          </span>
                          <OpenLinkButton url={blocked.url} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
          <div className="space-y-2 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
                Systems &amp; Restricted Procedures ({filteredResources.length}/{resources.length})
              </h2>
              <button
                type="button"
                disabled={busy}
                onClick={handleTestAllLinks}
                className="inline-flex min-h-[32px] items-center gap-1 border border-[#200C78] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-bold uppercase text-[#200C78] hover:bg-[#EEF2FF] disabled:opacity-60"
              >
                <Activity className="h-3 w-3" aria-hidden="true" />
                <span>Test all links</span>
              </button>
            </div>
            <TerminalFilterSelect
              id="systemsTerminalFilter"
              terminals={terminals}
              value={terminalFilter}
              onChange={setTerminalFilter}
            />
          </div>
          <div className="divide-y divide-[#DDD9CF]">
            {filteredResources.map((r) => (
              <div
                key={r.id}
                className={`px-4 py-3 transition-colors ${
                  selectedId === r.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectResource(r)}
                  className="w-full text-left"
                >
                  <p className="flex items-center gap-1.5 text-sm font-bold">
                    {r.is_restricted && <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    <span>{r.name}</span>
                  </p>
                  <p
                    className={`mt-1 font-mono text-[11px] uppercase ${
                      selectedId === r.id ? 'text-[#F4640C]' : 'text-[#5C586E]'
                    }`}
                  >
                    {r.owner_approved ? 'Owner Approved' : 'Pending Approval'}
                    {r.lessonSummary
                      ? ` · Lesson v${r.lessonSummary.version_number} (${r.lessonSummary.approval_state})`
                      : ' · No Lesson'}
                    {r.last_link_test_ok === true
                      ? ' · Links OK'
                      : r.last_link_test_ok === false
                        ? ' · Links Unverified / Failed'
                        : ''}
                  </p>
                  <TerminalChips terminalIds={r.terminal_ids} terminals={terminals} />
                </button>
                <div className="mt-2">
                  <Link
                    href={`/admin/systems/${encodeURIComponent(r.slug)}/lesson`}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase underline ${
                      selectedId === r.id
                        ? 'text-[#F7F6F2] hover:text-[#F4640C]'
                        : 'text-[#200C78] hover:text-[#F4640C]'
                    }`}
                  >
                    <BookOpen className="h-3 w-3" aria-hidden="true" />
                    <span>Edit Guided Lesson &amp; Quiz</span>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleSave}
          className="lg:col-span-8 space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
            <div>
              <p className="font-mono text-xs uppercase text-[#5C586E]">
                {form.resource_type.replace('_', ' ')}
                {form.is_restricted ? ' · Restricted Driver-Only' : ''}
              </p>
              <h2 className="text-lg font-bold text-[#0E0B1F]">{form.name}</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/admin/systems/${encodeURIComponent(form.slug)}/lesson`}
                className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#200C78] bg-[#FFFFFF] px-3 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Guided Lesson &amp; Quiz</span>
              </Link>
              {hasAnyTestableUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleTestLinks}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#200C78] px-3 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Test links</span>
                </button>
              )}
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy ? 'Saving...' : 'Save Resource'}</span>
              </button>
            </div>
          </div>

          {singleLinkResults && (
            <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs">
              <p className="font-bold uppercase tracking-wider text-[#0E0B1F]">
                Link Check Results — {singleLinkResults.systemName}
              </p>
              <ul className="mt-2 space-y-1.5">
                {singleLinkResults.results.map((item) => {
                  const outcome = getLinkOutcome(item);
                  if (outcome === 'ok') {
                    return (
                      <li
                        key={`${item.field}_${item.url}`}
                        className="flex items-start gap-1.5 font-mono text-[#15803D]"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          [{item.field}] {item.url} — OK ({item.method} {item.status})
                        </span>
                      </li>
                    );
                  }
                  if (outcome === 'blocked') {
                    return (
                      <li
                        key={`${item.field}_${item.url}`}
                        className="flex flex-wrap items-center justify-between gap-2 border border-[#F59E0B]/40 bg-[#FFFBEB] px-2 py-1 font-mono text-[#92400E]"
                      >
                        <span className="flex items-start gap-1.5">
                          <AlertTriangle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]"
                            aria-hidden="true"
                          />
                          <span>
                            [{item.field}] {item.url} — Blocked for automated check — open it in
                            your browser and confirm it works.
                            {item.status ? ` (HTTP ${item.status})` : ''}
                          </span>
                        </span>
                        <OpenLinkButton url={item.url} />
                      </li>
                    );
                  }
                  return (
                    <li
                      key={`${item.field}_${item.url}`}
                      className="flex flex-wrap items-center justify-between gap-2 font-mono text-[#991B1B]"
                    >
                      <span className="flex items-start gap-1.5">
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          [{item.field}] {item.url} — FAILED ({item.method}:{' '}
                          {item.error || `HTTP ${item.status}`})
                        </span>
                      </span>
                      <OpenLinkButton url={item.url} />
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                System Name
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Telephone Number (If Applicable)
              </label>
              <input
                type="text"
                value={form.phone_number || ''}
                onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Apple App Store URL (HTTPS)
              </label>
              <input
                type="url"
                value={form.ios_url || ''}
                onChange={(e) => setForm({ ...form, ios_url: e.target.value })}
                placeholder="https://apps.apple.com/..."
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Google Play URL (HTTPS)
              </label>
              <input
                type="url"
                value={form.android_url || ''}
                onChange={(e) => setForm({ ...form, android_url: e.target.value })}
                placeholder="https://play.google.com/..."
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Web Portal / Official Help URL (HTTPS)
              </label>
              <input
                type="url"
                value={form.web_url || ''}
                onChange={(e) => setForm({ ...form, web_url: e.target.value })}
                placeholder="https://..."
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Purpose &amp; Overview
            </label>
            <textarea
              rows={2}
              value={form.purpose}
              onChange={(e) => setForm({ ...form, purpose: e.target.value })}
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              First-Login / Operational Steps (Restricted When Marked Driver-Only)
            </label>
            <textarea
              rows={3}
              value={form.first_login_steps}
              onChange={(e) => setForm({ ...form, first_login_steps: e.target.value })}
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Company Config / Terminal Notes
            </label>
            <textarea
              rows={2}
              value={form.company_config}
              onChange={(e) => setForm({ ...form, company_config: e.target.value })}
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
                checked={form.is_required}
                onChange={(e) => setForm({ ...form, is_required: e.target.checked })}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Required Onboarding System</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.owner_approved}
                disabled={!isAdmin}
                onChange={(e) => setForm({ ...form, owner_approved: e.target.checked })}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Owner Approved for Portal &amp; Launch Gate</span>
            </label>
          </div>
        </form>
      </div>
    </div>
  );
}
