'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, MapPin, Plus, Power, Save } from 'lucide-react';
import { toast } from 'sonner';

export interface AdminTerminalRow {
  id: string;
  code: string;
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  operation_types: string;
  is_active: boolean;
  address_verified: boolean;
  map_pin_enabled: boolean;
  sort_order: number;
}

export interface TerminalImpactCounts {
  openJobs: number;
  activeDrivers: number;
  openApplications: number;
}

const EMPTY_TERMINAL: Omit<AdminTerminalRow, 'id'> = {
  code: '',
  name: '',
  street: '',
  city: '',
  state: 'PA',
  zip: '',
  operation_types: '',
  is_active: true,
  address_verified: false,
  map_pin_enabled: false,
  sort_order: 30,
};

export function TerminalsManagerClient({
  initialTerminals,
  impactCounts = {},
}: {
  initialTerminals: AdminTerminalRow[];
  impactCounts?: Record<string, TerminalImpactCounts>;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | 'new'>(initialTerminals[0]?.id || 'new');
  const [form, setForm] = useState<Omit<AdminTerminalRow, 'id'> & { id?: string }>(
    initialTerminals[0] ? { ...initialTerminals[0] } : { ...EMPTY_TERMINAL }
  );
  const [saving, setSaving] = useState(false);
  const [pendingDeactivation, setPendingDeactivation] = useState<
    (Omit<AdminTerminalRow, 'id'> & { id?: string }) | null
  >(null);

  const selectedOriginal = initialTerminals.find((t) => t.id === selectedId);
  const currentImpact: TerminalImpactCounts = (selectedId !== 'new' && impactCounts[selectedId]) || {
    openJobs: 0,
    activeDrivers: 0,
    openApplications: 0,
  };

  function selectTerminal(t: AdminTerminalRow | 'new') {
    setPendingDeactivation(null);
    if (t === 'new') {
      setSelectedId('new');
      setForm({ ...EMPTY_TERMINAL });
      return;
    }
    setSelectedId(t.id);
    setForm({ ...t });
  }

  async function savePayload(
    payload: Omit<AdminTerminalRow, 'id'> & { id?: string },
    isCreate: boolean
  ) {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/terminals', {
        method: isCreate ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: isCreate ? undefined : payload.id,
          code: payload.code,
          name: payload.name,
          street: payload.street,
          city: payload.city,
          state: payload.state,
          zip: payload.zip,
          operationTypes: payload.operation_types,
          isActive: payload.is_active,
          addressVerified: payload.address_verified,
          mapPinEnabled: payload.map_pin_enabled,
          sortOrder: Number(payload.sort_order || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save terminal.');
      toast.success(isCreate ? 'Terminal created.' : 'Terminal updated.');
      if (json.terminal?.id) {
        setSelectedId(json.terminal.id);
        setForm(json.terminal);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Terminal save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const isCreate = selectedId === 'new';
    const isDeactivating = !isCreate && Boolean(selectedOriginal?.is_active) && !form.is_active;
    if (isDeactivating) {
      setPendingDeactivation({ ...form });
      return;
    }
    await savePayload(form, isCreate);
  }

  async function handleToggleActive() {
    if (selectedId === 'new' || !form.id) return;
    const nextActive = !form.is_active;
    const updated = { ...form, is_active: nextActive };
    if (!nextActive) {
      setPendingDeactivation(updated);
      return;
    }
    setForm(updated);
    await savePayload(updated, false);
  }

  async function confirmDeactivate() {
    if (!pendingDeactivation) return;
    const payload = { ...pendingDeactivation, is_active: false };
    setPendingDeactivation(null);
    setForm(payload);
    await savePayload(payload, false);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="flex items-center justify-between border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Terminals ({initialTerminals.length})
          </h2>
          <button
            type="button"
            onClick={() => selectTerminal('new')}
            className="inline-flex items-center gap-1 border border-[#200C78] px-2.5 py-1 text-xs font-semibold text-[#200C78] hover:bg-[#200C78] hover:text-[#F7F6F2]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New</span>
          </button>
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {initialTerminals.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTerminal(t)}
              className={`w-full px-4 py-3 text-left transition-colors ${
                selectedId === t.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold">{t.name}</p>
                <span className="font-mono text-[11px] uppercase">#{t.code}</span>
              </div>
              <p
                className={`mt-0.5 text-xs ${
                  selectedId === t.id ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                }`}
              >
                {t.street}, {t.city}, {t.state} {t.zip}
              </p>
              <p
                className={`mt-1 font-mono text-[11px] uppercase ${
                  !t.is_active
                    ? 'text-[#F87171]'
                    : selectedId === t.id
                    ? 'text-[#F4640C]'
                    : 'text-[#15803D]'
                }`}
              >
                {t.is_active ? 'Active' : 'Inactive (History Preserved)'} ·{' '}
                {t.map_pin_enabled ? 'Map Pin On' : 'Pin Unverified'}
              </p>
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="lg:col-span-8 space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
          <h2 className="text-lg font-bold text-[#0E0B1F]">
            {selectedId === 'new' ? 'Add Operating Terminal' : `Edit ${form.name}`}
          </h2>
          <div className="flex flex-wrap gap-2">
            {selectedId !== 'new' && (
              <button
                type="button"
                disabled={saving}
                onClick={handleToggleActive}
                className={`inline-flex min-h-[40px] items-center gap-1.5 border px-3 py-2 text-xs font-bold uppercase ${
                  form.is_active
                    ? 'border-[#B91C1C] text-[#B91C1C] hover:bg-[#FEE2E2]'
                    : 'border-[#15803D] text-[#15803D] hover:bg-[#DCFCE7]'
                }`}
              >
                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{form.is_active ? 'Deactivate' : 'Activate'}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Terminal'}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Terminal Code
            </label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="e.g. 170"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Display Name
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Terminal 170 — Harrisburg"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Street Address
            </label>
            <input
              type="text"
              required
              value={form.street}
              onChange={(e) => setForm({ ...form, street: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              City
            </label>
            <input
              type="text"
              required
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                State
              </label>
              <input
                type="text"
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                ZIP
              </label>
              <input
                type="text"
                required
                value={form.zip}
                onChange={(e) => setForm({ ...form, zip: e.target.value })}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Operation Types
            </label>
            <input
              type="text"
              value={form.operation_types}
              onChange={(e) => setForm({ ...form, operation_types: e.target.value })}
              placeholder="e.g. Linehaul URR"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Sort Order
            </label>
            <input
              type="number"
              value={form.sort_order}
              onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-3 border-t border-[#DDD9CF] pt-4 text-xs">
          <div className="flex flex-wrap gap-6 font-medium text-[#0E0B1F]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Terminal Active</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.address_verified}
                onChange={(e) => setForm({ ...form, address_verified: e.target.checked })}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Street Address Verified</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.map_pin_enabled}
                onChange={(e) => setForm({ ...form, map_pin_enabled: e.target.checked })}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#5C586E]" aria-hidden="true" />
                Enable Verified Public Map Pin
              </span>
            </label>
          </div>
          <p className="text-[#5C586E]">
            Keep map pins unchecked until exact yard/gate entrance coordinates are verified.
            Deactivating a terminal rejects new applications for that terminal while preserving all
            historical drivers, openings, and applications.
          </p>
        </div>
      </form>

      {pendingDeactivation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="deactivate-terminal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md border-2 border-[#B91C1C] bg-[#FFFFFF] p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-6 w-6 shrink-0 text-[#B91C1C]" aria-hidden="true" />
              <div>
                <h3
                  id="deactivate-terminal-title"
                  className="text-base font-bold text-[#0E0B1F]"
                >
                  Deactivate {pendingDeactivation.name}?
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#5C586E]">
                  Deactivating removes this terminal from the public site and blocks new jobs,
                  driver assignments, and Flex/job applications. Existing historical records retain
                  the terminal name.
                </p>
              </div>
            </div>

            <div className="mt-4 border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs">
              <p className="font-semibold uppercase tracking-wider text-[#200C78]">
                Current References to This Terminal
              </p>
              <ul className="mt-2 space-y-1 font-mono text-[#0E0B1F] tabular-nums">
                <li>Open jobs: {currentImpact.openJobs}</li>
                <li>Active drivers: {currentImpact.activeDrivers}</li>
                <li>Open applications: {currentImpact.openApplications}</li>
              </ul>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeactivation(null)}
                className="min-h-[40px] border border-[#DDD9CF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={confirmDeactivate}
                className="min-h-[40px] bg-[#B91C1C] px-4 py-2 text-xs font-bold uppercase text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-60"
              >
                {saving ? 'Deactivating...' : 'Confirm Deactivation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
