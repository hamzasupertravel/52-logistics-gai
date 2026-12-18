'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, CheckCircle2, ClipboardCheck, FileText, Save, ShieldCheck, UserMinus } from 'lucide-react';
import { toast } from 'sonner';
import { StartOffboardingModal } from '@/components/admin/StartOffboardingModal';
import { getSelectableTerminals } from '@/lib/domain/terminals';
import {
  canRelease,
  createDefaultGateRecord,
  GATE_KEY_LABELS,
  GATE_KEYS,
  orderGateItems,
  REASON_CATEGORIES,
  REASON_CATEGORY_LABELS,
  RELEASE_STATUS_LABELS,
  type ReasonCategory,
  type ReleaseGateItemRecord,
  type ReleaseGateKey,
  type ReleaseGateRecord,
  type ReleaseStatus,
} from '@/lib/domain/release-gate';

export interface AdminDriverTerminalOption {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  is_active: boolean;
}

export interface AdminDriverRow {
  id: string;
  employee_code: string | null;
  terminalName: string;
  terminal_id: string | null;
  is_flex: boolean;
  hire_date: string | null;
  disabled_at: string | null;
  disabled_reason: string | null;
  email: string;
  full_name: string;
  account_status: string;
  completedModulesCount: number;
  totalModulesCount: number;
  completedSystemLessonsCount: number;
  totalRequiredSystemLessonsCount: number;
  releaseStatus: ReleaseStatus;
}

type SettableReleaseStatus = 'restricted' | 'suspended' | 'pending_investigation' | 'not_released';

function getReleaseStatusBadgeClasses(status: ReleaseStatus): string {
  switch (status) {
    case 'released':
      return 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]';
    case 'restricted':
      return 'border-[#B45309]/30 bg-[#FEF3C7] text-[#92400E]';
    case 'suspended':
    case 'pending_investigation':
      return 'border-[#B91C1C]/30 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'not_released':
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

export function DriversManagerClient({
  drivers,
  terminals,
  currentUserId,
  authorizedManagement,
  initialDriverId,
}: {
  drivers: AdminDriverRow[];
  terminals: AdminDriverTerminalOption[];
  currentUserId: string;
  authorizedManagement: boolean;
  initialDriverId?: string;
}) {
  const router = useRouter();
  const [terminalFilter, setTerminalFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

  const visibleDrivers = drivers.filter((d) => {
    const isDisabled = Boolean(d.disabled_at || d.account_status === 'inactive_disabled');
    if (statusFilter === 'active' && isDisabled) return false;
    if (statusFilter === 'disabled' && !isDisabled) return false;
    if (terminalFilter === '__unassigned__') return !d.terminal_id;
    if (terminalFilter !== 'all' && d.terminal_id !== terminalFilter) return false;
    return true;
  });

  const [selectedId, setSelectedId] = useState(
    initialDriverId && drivers.some((d) => d.id === initialDriverId)
      ? initialDriverId
      : drivers[0]?.id || ''
  );
  const selected =
    visibleDrivers.find((d) => d.id === selectedId) ||
    visibleDrivers[0] ||
    drivers.find((d) => d.id === selectedId) ||
    drivers[0];

  const [employeeCode, setEmployeeCode] = useState(selected?.employee_code || '');
  const [hireDate, setHireDate] = useState(selected?.hire_date || '');
  const [terminalId, setTerminalId] = useState(selected?.terminal_id || '');
  const [isFlex, setIsFlex] = useState(Boolean(selected?.is_flex));
  const [bulkTerminalId, setBulkTerminalId] = useState<string>('all');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  // Release-to-service gate state
  const selectedIsSelf = Boolean(selected && selected.id === currentUserId);
  const [gateRecord, setGateRecord] = useState<ReleaseGateRecord>(() =>
    createDefaultGateRecord(selected?.id || '')
  );
  const [gateItems, setGateItems] = useState<ReleaseGateItemRecord[]>(() =>
    orderGateItems(selected?.id || '', [])
  );
  const [evidenceDrafts, setEvidenceDrafts] = useState<Record<string, string>>({});
  const [releaseScope, setReleaseScope] = useState('');
  const [limitations, setLimitations] = useState('');
  const [targetStatus, setTargetStatus] = useState<SettableReleaseStatus>('restricted');
  const [reasonCategory, setReasonCategory] = useState<ReasonCategory>('safety');
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [loadedGateDriverId, setLoadedGateDriverId] = useState<string | null>(null);
  const [confirmStatusOpen, setConfirmStatusOpen] = useState(false);
  const [offboardModalOpen, setOffboardModalOpen] = useState(false);

  const gateLoading = Boolean(
    selected?.id &&
      selected.id !== currentUserId &&
      authorizedManagement &&
      loadedGateDriverId !== selected.id &&
      !gateError
  );

  const selectableTerminals = getSelectableTerminals(
    terminals,
    selected?.terminal_id ? [selected.terminal_id] : []
  );

  function syncGatePayload(
    driverId: string,
    gate: ReleaseGateRecord,
    items: ReleaseGateItemRecord[]
  ) {
    setGateRecord(gate);
    setGateItems(items);
    const drafts: Record<string, string> = {};
    for (const item of items) {
      drafts[item.gate_key] = item.evidence_reference || '';
    }
    setEvidenceDrafts(drafts);
    setReleaseScope(gate.release_scope || '');
    setLimitations(gate.limitations || '');
    if (gate.reason_category) {
      setReasonCategory(gate.reason_category);
    }
    if (gate.release_status !== 'released') {
      setTargetStatus(gate.release_status);
    }
    if (!gate.driver_id) {
      setGateRecord(createDefaultGateRecord(driverId));
    }
  }

  useEffect(() => {
    const targetId = selected?.id;
    if (!targetId || targetId === currentUserId || !authorizedManagement) {
      return;
    }

    let cancelled = false;

    fetch(`/api/admin/drivers/${targetId}/release-gate`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Unable to load release gate.');
        }
        return json as { gate: ReleaseGateRecord; items: ReleaseGateItemRecord[] };
      })
      .then((json) => {
        if (!cancelled) {
          setGateError(null);
          setConfirmStatusOpen(false);
          syncGatePayload(targetId, json.gate, json.items);
          setLoadedGateDriverId(targetId);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setGateError(err instanceof Error ? err.message : 'Unable to load release gate.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selected?.id, currentUserId, authorizedManagement]);

  async function runReleaseGateAction(payload: Record<string, unknown>, successMessage: string) {
    if (!selected) return;
    setGateBusy(true);
    setGateError(null);
    try {
      const res = await fetch(`/api/admin/drivers/${selected.id}/release-gate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Release gate update failed.';
        setGateError(msg);
        toast.error(msg);
        return;
      }
      syncGatePayload(
        selected.id,
        json.gate as ReleaseGateRecord,
        json.items as ReleaseGateItemRecord[]
      );
      toast.success(successMessage);
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed.';
      setGateError(msg);
      toast.error(msg);
    } finally {
      setGateBusy(false);
      setConfirmStatusOpen(false);
    }
  }

  function handleToggleGate(item: ReleaseGateItemRecord, nextChecked: boolean) {
    const label = GATE_KEY_LABELS[item.gate_key];
    if (nextChecked) {
      const ref = (evidenceDrafts[item.gate_key] ?? item.evidence_reference ?? '').trim();
      void runReleaseGateAction(
        {
          action: 'verify_gate',
          gateKey: item.gate_key,
          evidenceReference: ref,
        },
        `${label} gate verified.`
      );
    } else {
      void runReleaseGateAction(
        {
          action: 'unverify_gate',
          gateKey: item.gate_key,
        },
        `${label} gate marked unverified.`
      );
    }
  }

  function selectDriver(d: AdminDriverRow) {
    setSelectedId(d.id);
    setEmployeeCode(d.employee_code || '');
    setHireDate(d.hire_date || '');
    setTerminalId(d.terminal_id || '');
    setIsFlex(Boolean(d.is_flex));
    setReason('');
    setConfirmStatusOpen(false);
    setGateError(null);
  }

  async function runAction(
    action:
      | 'update_details'
      | 'disable_access'
      | 'reactivate_access'
      | 'assign_onboarding'
      | 'assign_systems_orientation'
  ) {
    if (!selected) return;
    if (action === 'disable_access' && reason.trim().length < 3) {
      toast.error('Enter a clear audit reason before disabling portal access.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/drivers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: selected.id,
          action,
          employeeCode: employeeCode || null,
          hireDate: hireDate || null,
          terminalId: terminalId || null,
          ...(authorizedManagement ? { isFlex } : {}),
          reason: reason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Driver update failed.');
      toast.success(
        action === 'disable_access'
          ? 'Driver portal access disabled & active sessions revoked.'
          : action === 'assign_onboarding'
            ? `Assigned ${json.modulesAssigned ?? 0} onboarding module(s). ${json.emailNotice || ''}`
            : action === 'assign_systems_orientation'
              ? `Assigned ${json.assignedRowsCount ?? 0} new system lesson(s) (${json.skippedExistingCount ?? 0} already assigned).`
              : 'Driver record updated.'
      );
      setReason('');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  async function runBulkAssignSystemsOrientation() {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/drivers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_assign_systems_orientation',
          terminalId: bulkTerminalId === 'all' ? null : bulkTerminalId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Bulk systems orientation assignment failed.');
      toast.success(
        `Bulk assignment complete: ${json.assignedRowsCount ?? 0} lesson assignment(s) created across ${json.eligibleDriversCount ?? 0} active driver(s).`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk assignment failed.');
    } finally {
      setBusy(false);
    }
  }

  if (drivers.length === 0) {
    return (
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-bold text-[#0E0B1F]">No Driver Accounts Yet</h2>
        <p className="mt-1 text-sm text-[#5C586E]">
          Invite drivers under Users &amp; Roles to provision 52 Logistics Driver Portal accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border border-[#DDD9CF] bg-[#FFFFFF] p-4">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Bulk Assign Systems Orientation by Terminal
          </h2>
          <p className="mt-0.5 text-xs text-[#5C586E]">
            Creates missing orientation assignments for every approved lesson matching each active
            driver&apos;s terminal without modifying existing progress.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Bulk assign systems orientation terminal scope"
            value={bulkTerminalId}
            onChange={(e) => setBulkTerminalId(e.target.value)}
            className="min-h-[38px] border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs text-[#0E0B1F]"
          >
            <option value="all">All Active Terminals</option>
            {terminals
              .filter((t) => t.is_active)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  Terminal {t.code} — {t.city}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={runBulkAssignSystemsOrientation}
            className="inline-flex min-h-[38px] items-center gap-2 bg-[#200C78] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Assign by terminal</span>
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-5 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="space-y-2 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Driver Roster ({visibleDrivers.length}/{drivers.length})
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter drivers by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'disabled')}
              className="min-h-[36px] border border-[#DDD9CF] bg-[#FFFFFF] px-2 py-1 text-xs text-[#0E0B1F]"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Drivers</option>
              <option value="disabled">Disabled Access</option>
            </select>
            <select
              aria-label="Filter drivers by terminal"
              value={terminalFilter}
              onChange={(e) => setTerminalFilter(e.target.value)}
              className="min-h-[36px] border border-[#DDD9CF] bg-[#FFFFFF] px-2 py-1 text-xs text-[#0E0B1F]"
            >
              <option value="all">All Terminals</option>
              <option value="__unassigned__">Unassigned</option>
              {terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {!t.is_active ? '(Inactive)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {visibleDrivers.map((d) => (
            <div
              key={d.id}
              className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                selected?.id === d.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <button
                type="button"
                onClick={() => selectDriver(d)}
                className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="truncate text-sm font-bold">{d.full_name || d.email}</p>
                    {d.is_flex && (
                      <span
                        className={`shrink-0 border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          selected?.id === d.id
                            ? 'border-[#F4640C] bg-[#F4640C] text-[#0E0B1F]'
                            : 'border-[#200C78]/30 bg-[#200C78]/10 text-[#200C78]'
                        }`}
                      >
                        Flex
                      </span>
                    )}
                  </div>
                  <p
                    className={`truncate font-mono text-xs ${
                      selected?.id === d.id ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                    }`}
                  >
                    {d.email} {d.employee_code ? `· #${d.employee_code}` : ''}
                  </p>
                  <p
                    className={`truncate text-[11px] ${
                      selected?.id === d.id ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                    }`}
                  >
                    {d.terminalName}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-xs tabular-nums">
                    {d.completedModulesCount}/{d.totalModulesCount} Mods
                  </p>
                  <p
                    className={`font-mono text-[11px] uppercase ${
                      d.disabled_at || d.account_status === 'inactive_disabled'
                        ? 'text-[#F87171]'
                        : selected?.id === d.id
                        ? 'text-[#F4640C]'
                        : 'text-[#15803D]'
                    }`}
                  >
                    {d.disabled_at || d.account_status === 'inactive_disabled'
                      ? 'Disabled'
                      : d.account_status}
                  </p>
                </div>
              </button>
              <Link
                href={`/admin/drivers/${d.id}/documents`}
                className={`inline-flex min-h-[32px] shrink-0 items-center gap-1 border px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  selected?.id === d.id
                    ? 'border-[#F7F6F2]/40 bg-[#17132E] text-[#F7F6F2] hover:bg-[#F4640C] hover:text-[#0E0B1F]'
                    : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#200C78] hover:border-[#200C78]'
                }`}
              >
                <FileText className="h-3 w-3" aria-hidden="true" />
                <span>Documents</span>
              </Link>
            </div>
          ))}
        </div>
      </div>

      {selected && (
        <div className="lg:col-span-7 space-y-5 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DDD9CF] pb-4">
            <div>
              <p className="font-mono text-xs uppercase text-[#5C586E]">{selected.terminalName}</p>
              <h2 className="text-lg font-bold text-[#0E0B1F]">
                {selected.full_name || selected.email}
              </h2>
              <p className="text-xs text-[#5C586E]">{selected.email}</p>
            </div>
            <Link
              href={`/admin/drivers/${selected.id}/documents`}
              className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#200C78] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2]"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Documents</span>
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Employee / Driver Code
              </label>
              <input
                type="text"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder="e.g. 52L-104"
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Hire Date
              </label>
              <input
                type="date"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Assigned Terminal
              </label>
              <select
                value={terminalId}
                onChange={(e) => setTerminalId(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              >
                <option value="">Terminal not assigned yet</option>
                {selectableTerminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {t.city}, {t.state} {!t.is_active ? '(Inactive)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2 border border-[#DDD9CF] bg-[#F7F6F2] p-3">
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#0E0B1F] cursor-pointer">
              <input
                type="checkbox"
                checked={isFlex}
                disabled={!authorizedManagement || busy}
                onChange={(e) => setIsFlex(e.target.checked)}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Flex driver</span>
            </label>
            {!authorizedManagement && (
              <p className="text-xs text-[#5C586E]">
                Read-only: only active authorized management may change the Flex driver designation.
              </p>
            )}
            {isFlex && terminalId && (
              <p className="border border-[#B45309]/30 bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">
                Note: A Flex driver should have no assigned terminal. Both can be saved, or you may
                choose &ldquo;Terminal not assigned yet&rdquo;.
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction('update_details')}
              className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Roster Details</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => runAction('assign_onboarding')}
              className="inline-flex min-h-[40px] items-center gap-2 border border-[#200C78] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2] disabled:opacity-60"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Assign All 6 Onboarding Modules</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => runAction('assign_systems_orientation')}
              className="inline-flex min-h-[40px] items-center gap-2 border border-[#200C78] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2] disabled:opacity-60"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Assign systems orientation</span>
            </button>
          </div>

          <div className="border-t border-[#DDD9CF] pt-4 space-y-3">
            <h3 className="text-sm font-bold text-[#0E0B1F]">
              Immediate Portal Access Control
            </h3>
            {selected.disabled_at && (
              <p className="border border-[#B91C1C]/30 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]">
                Disabled on {new Date(selected.disabled_at).toLocaleString()} · Reason:{' '}
                {selected.disabled_reason || 'N/A'}
              </p>
            )}
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Audit reason (required to disable portal access immediately)..."
              className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
            <div className="flex flex-wrap items-center gap-3">
              {selected.disabled_at || selected.account_status === 'inactive_disabled' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction('reactivate_access')}
                  className="inline-flex min-h-[40px] items-center gap-2 bg-[#15803D] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#166534] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reactivate Driver Portal Access</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction('disable_access')}
                  className="inline-flex min-h-[40px] items-center gap-2 bg-[#B91C1C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-60"
                >
                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Disable Access &amp; Revoke Sessions</span>
                </button>
              )}
              {authorizedManagement && !selectedIsSelf && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setOffboardModalOpen(true)}
                  className="inline-flex min-h-[40px] items-center gap-2 border border-[#B91C1C] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-60"
                >
                  <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start offboarding</span>
                </button>
              )}
            </div>
          </div>

          {!selectedIsSelf && (
            <div className="border-t border-[#DDD9CF] pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[#0E0B1F]">
                    <ShieldCheck className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                    <span>Release to service</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-[#5C586E]">
                    Six pre-release gates must be manually verified by authorized management before
                    releasing a driver to service.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center border px-2.5 py-1 font-mono text-xs font-semibold ${getReleaseStatusBadgeClasses(
                    gateLoading ? selected.releaseStatus : gateRecord.release_status
                  )}`}
                >
                  {
                    RELEASE_STATUS_LABELS[
                      gateLoading ? selected.releaseStatus : gateRecord.release_status
                    ]
                  }
                </span>
              </div>

              {!authorizedManagement ? (
                <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs text-[#5C586E]">
                  Authorized management permission is required to view or modify release-to-service
                  gates.
                </div>
              ) : (
                <>
                  {gateError && (
                    <div
                      role="alert"
                      className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                    >
                      {gateError}
                    </div>
                  )}

                  {gateRecord.release_status === 'released' && (
                    <div className="border border-[#15803D]/30 bg-[#DCFCE7]/50 p-3 text-xs text-[#14532D] space-y-1">
                      <p className="font-semibold">
                        Release scope: {gateRecord.release_scope || 'Confirmed'}
                      </p>
                      {gateRecord.limitations && (
                        <p>Limitations: {gateRecord.limitations}</p>
                      )}
                      {gateRecord.released_at && (
                        <p className="font-mono text-[11px]">
                          Released {new Date(gateRecord.released_at).toLocaleString()}
                        </p>
                      )}
                    </div>
                  )}

                  {gateLoading ? (
                    <p className="text-xs text-[#5C586E]">Loading release gates...</p>
                  ) : (
                    <>
                      <p className="border border-[#B45309]/30 bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">
                        Do not enter SSNs, medical details, investigation facts or credentials here.
                      </p>

                      <div className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
                        {GATE_KEYS.map((key: ReleaseGateKey) => {
                          const item =
                            gateItems.find((g) => g.gate_key === key) ?? {
                              driver_id: selected.id,
                              gate_key: key,
                              verified: false,
                              evidence_reference: '',
                              verified_by: null,
                              verified_at: null,
                            };
                          const draftValue =
                            evidenceDrafts[key] ?? item.evidence_reference ?? '';

                          return (
                            <div key={key} className="space-y-2 p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0E0B1F] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={item.verified}
                                    disabled={gateBusy}
                                    onChange={(e) =>
                                      handleToggleGate(item, e.target.checked)
                                    }
                                    className="h-4 w-4 accent-[#200C78]"
                                  />
                                  <span>{GATE_KEY_LABELS[key]}</span>
                                </label>
                                <span
                                  className={`font-mono text-[11px] uppercase ${
                                    item.verified ? 'text-[#15803D]' : 'text-[#5C586E]'
                                  }`}
                                >
                                  {item.verified ? 'Verified' : 'Unverified'}
                                </span>
                              </div>

                              {key === 'training' && (
                                <p className="font-mono text-[11px] text-[#5C586E]">
                                  Training progress hint: {selected.completedSystemLessonsCount}/
                                  {selected.totalRequiredSystemLessonsCount} required system lessons
                                  completed · {selected.completedModulesCount}/
                                  {selected.totalModulesCount} Academy modules completed
                                </p>
                              )}

                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  maxLength={200}
                                  disabled={gateBusy}
                                  value={draftValue}
                                  onChange={(e) =>
                                    setEvidenceDrafts((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  placeholder="Where the evidence is kept, e.g. 'HR file, verified 3 Dec'"
                                  className="min-h-[36px] flex-1 border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1 text-xs text-[#0E0B1F]"
                                />
                                {item.verified &&
                                  draftValue.trim() !==
                                    (item.evidence_reference || '').trim() && (
                                    <button
                                      type="button"
                                      disabled={gateBusy}
                                      onClick={() =>
                                        runReleaseGateAction(
                                          {
                                            action: 'verify_gate',
                                            gateKey: key,
                                            evidenceReference: draftValue.trim(),
                                          },
                                          `${GATE_KEY_LABELS[key]} evidence reference saved.`
                                        )
                                      }
                                      className="min-h-[36px] border border-[#200C78] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2] disabled:opacity-60"
                                    >
                                      Save ref
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Release to service action form */}
                      <div className="space-y-3 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
                          Confirm Release to Service
                        </h4>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-semibold text-[#5C586E]">
                              Release scope <span className="text-[#B91C1C]">*</span>
                            </label>
                            <input
                              type="text"
                              maxLength={500}
                              value={releaseScope}
                              onChange={(e) => setReleaseScope(e.target.value)}
                              placeholder="e.g. Terminal 170 Linehaul URR"
                              className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#5C586E]">
                              Limitations (optional)
                            </label>
                            <input
                              type="text"
                              maxLength={500}
                              value={limitations}
                              onChange={(e) => setLimitations(e.target.value)}
                              placeholder="e.g. None, or operational scope notes"
                              className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={
                            gateBusy ||
                            !canRelease(gateItems) ||
                            releaseScope.trim().length === 0
                          }
                          onClick={() =>
                            runReleaseGateAction(
                              {
                                action: 'release',
                                releaseScope: releaseScope.trim(),
                                limitations: limitations.trim() || null,
                              },
                              'Driver released to service.'
                            )
                          }
                          className="inline-flex min-h-[38px] items-center gap-2 bg-[#15803D] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#166534] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Release to service</span>
                        </button>
                        {!canRelease(gateItems) && (
                          <p className="text-[11px] text-[#5C586E]">
                            All six gates must be verified before releasing to service.
                          </p>
                        )}
                      </div>

                      {/* Restrict / Suspend / Pending investigation controls */}
                      <div className="space-y-3 border border-[#DDD9CF] p-4">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#0E0B1F]">
                          Restrict, Suspend, or Investigation Status
                        </h4>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-semibold text-[#5C586E]">
                              Status
                            </label>
                            <select
                              aria-label="Release gate status"
                              value={targetStatus}
                              onChange={(e) => {
                                setTargetStatus(e.target.value as SettableReleaseStatus);
                                setConfirmStatusOpen(false);
                              }}
                              className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs"
                            >
                              <option value="restricted">Restricted</option>
                              <option value="suspended">Suspended</option>
                              <option value="pending_investigation">Pending investigation</option>
                              <option value="not_released">Not released</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#5C586E]">
                              Reason category
                              {targetStatus !== 'not_released' && (
                                <span className="text-[#B91C1C]"> *</span>
                              )}
                            </label>
                            <select
                              aria-label="Status reason category"
                              value={reasonCategory}
                              disabled={targetStatus === 'not_released'}
                              onChange={(e) =>
                                setReasonCategory(e.target.value as ReasonCategory)
                              }
                              className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs disabled:opacity-60"
                            >
                              {REASON_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {REASON_CATEGORY_LABELS[cat]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {!confirmStatusOpen ? (
                          <button
                            type="button"
                            disabled={gateBusy}
                            onClick={() => setConfirmStatusOpen(true)}
                            className="inline-flex min-h-[38px] items-center gap-2 border border-[#B91C1C] bg-[#FFFFFF] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-60"
                          >
                            <span>Update Release Status</span>
                          </button>
                        ) : (
                          <div
                            role="dialog"
                            aria-label="Confirm release status change"
                            className="space-y-3 border border-[#B91C1C]/40 bg-[#FEE2E2]/40 p-3"
                          >
                            <p className="text-xs font-medium text-[#7F1D1D]">
                              This does not make any employment or legal decision. It records a
                              status and limits portal access.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={gateBusy}
                                onClick={() =>
                                  runReleaseGateAction(
                                    {
                                      action: 'set_status',
                                      status: targetStatus,
                                      reasonCategory:
                                        targetStatus === 'not_released' ? null : reasonCategory,
                                    },
                                    `Release status updated to ${RELEASE_STATUS_LABELS[targetStatus]}.`
                                  )
                                }
                                className="min-h-[36px] bg-[#B91C1C] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-60"
                              >
                                Confirm Status Change
                              </button>
                              <button
                                type="button"
                                disabled={gateBusy}
                                onClick={() => setConfirmStatusOpen(false)}
                                className="min-h-[36px] border border-[#DDD9CF] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
      </div>
      {selected && (
        <StartOffboardingModal
          open={offboardModalOpen}
          targetUserId={selected.id}
          targetLabel={selected.full_name ? `${selected.full_name} (${selected.email})` : selected.email}
          onClose={() => setOffboardModalOpen(false)}
        />
      )}
    </div>
  );
}
