'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, CheckCircle2, ClipboardCheck, Save } from 'lucide-react';
import { toast } from 'sonner';
import { getSelectableTerminals } from '@/lib/domain/terminals';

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
  hire_date: string | null;
  disabled_at: string | null;
  disabled_reason: string | null;
  email: string;
  full_name: string;
  account_status: string;
  completedModulesCount: number;
  totalModulesCount: number;
}

export function DriversManagerClient({
  drivers,
  terminals,
}: {
  drivers: AdminDriverRow[];
  terminals: AdminDriverTerminalOption[];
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

  const [selectedId, setSelectedId] = useState(drivers[0]?.id || '');
  const selected =
    visibleDrivers.find((d) => d.id === selectedId) ||
    visibleDrivers[0] ||
    drivers.find((d) => d.id === selectedId) ||
    drivers[0];

  const [employeeCode, setEmployeeCode] = useState(selected?.employee_code || '');
  const [hireDate, setHireDate] = useState(selected?.hire_date || '');
  const [terminalId, setTerminalId] = useState(selected?.terminal_id || '');
  const [bulkTerminalId, setBulkTerminalId] = useState<string>('all');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const selectableTerminals = getSelectableTerminals(
    terminals,
    selected?.terminal_id ? [selected.terminal_id] : []
  );

  function selectDriver(d: AdminDriverRow) {
    setSelectedId(d.id);
    setEmployeeCode(d.employee_code || '');
    setHireDate(d.hire_date || '');
    setTerminalId(d.terminal_id || '');
    setReason('');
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
            <button
              key={d.id}
              type="button"
              onClick={() => selectDriver(d)}
              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                selected?.id === d.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{d.full_name || d.email}</p>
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
          ))}
        </div>
      </div>

      {selected && (
        <div className="lg:col-span-7 space-y-5 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="border-b border-[#DDD9CF] pb-4">
            <p className="font-mono text-xs uppercase text-[#5C586E]">{selected.terminalName}</p>
            <h2 className="text-lg font-bold text-[#0E0B1F]">
              {selected.full_name || selected.email}
            </h2>
            <p className="text-xs text-[#5C586E]">{selected.email}</p>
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
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
