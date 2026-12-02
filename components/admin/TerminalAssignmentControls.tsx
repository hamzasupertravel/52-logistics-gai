'use client';

import {
  formatTerminalAssignmentLabels,
  getSelectableTerminals,
  type TerminalSummary,
} from '@/lib/domain/terminals';

export function TerminalIdsField({
  terminals,
  value,
  onChange,
  label = 'Terminals',
  helperText = 'Leave on All terminals (default) to apply everywhere, or check one or more specific terminals.',
}: {
  terminals: TerminalSummary[];
  value: string[];
  onChange: (nextIds: string[]) => void;
  label?: string;
  helperText?: string;
}) {
  const selectable = getSelectableTerminals(terminals, value);
  const allSelected = value.length === 0;

  function toggleTerminal(id: string) {
    if (value.includes(id)) {
      onChange(value.filter((item) => item !== id));
    } else {
      onChange([...value, id]);
    }
  }

  return (
    <fieldset className="border border-[#DDD9CF] bg-[#F7F6F2] p-3">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
        {label}
      </legend>
      <p className="mb-2 text-xs text-[#5C586E]">{helperText}</p>
      <div className="flex flex-wrap gap-2">
        <label
          className={`flex min-h-[38px] cursor-pointer items-center gap-2 border px-3 py-1.5 text-xs ${
            allSelected
              ? 'border-[#200C78] bg-[#FFFFFF] font-semibold text-[#200C78]'
              : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F]'
          }`}
        >
          <input
            type="checkbox"
            checked={allSelected}
            onChange={() => onChange([])}
            className="h-4 w-4 accent-[#200C78]"
          />
          <span>All terminals (default)</span>
        </label>

        {selectable.map((term) => {
          const checked = value.includes(term.id);
          return (
            <label
              key={term.id}
              className={`flex min-h-[38px] cursor-pointer items-center gap-2 border px-3 py-1.5 text-xs ${
                checked
                  ? 'border-[#200C78] bg-[#FFFFFF] font-semibold text-[#200C78]'
                  : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F]'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleTerminal(term.id)}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>
                Terminal {term.code}
                {term.city ? ` (${term.city})` : ''}
                {!term.is_active ? ' — Inactive' : ''}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function TerminalChips({
  terminalIds,
  terminals,
}: {
  terminalIds: readonly string[] | null | undefined;
  terminals: readonly TerminalSummary[];
}) {
  const chips = formatTerminalAssignmentLabels(terminalIds, terminals);
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {chips.map((chip) => (
        <span
          key={chip.id ?? 'all'}
          className={`inline-block border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
            chip.id === null
              ? 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]'
              : chip.inactive
                ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]'
          }`}
        >
          {chip.label}
          {chip.inactive ? ' (Inactive)' : ''}
        </span>
      ))}
    </div>
  );
}

export function TerminalFilterSelect({
  id = 'terminalFilter',
  terminals,
  value,
  onChange,
  includeAllTerminalsOption = true,
  allOptionLabel = 'All items',
}: {
  id?: string;
  terminals: readonly TerminalSummary[];
  value: string;
  onChange: (nextValue: string) => void;
  includeAllTerminalsOption?: boolean;
  allOptionLabel?: string;
}) {
  return (
    <select
      id={id}
      aria-label="Filter by terminal"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-[38px] border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#0E0B1F]"
    >
      <option value="all">{allOptionLabel}</option>
      {includeAllTerminalsOption && (
        <option value="__all_terminals__">All-terminal items only</option>
      )}
      {terminals.map((t) => (
        <option key={t.id} value={t.id}>
          Terminal {t.code} — {t.city || t.name}
          {!t.is_active ? ' (Inactive)' : ''}
        </option>
      ))}
    </select>
  );
}

export function matchesAdminTerminalFilter(
  itemTerminalIds: readonly string[] | null | undefined,
  filterValue: string
): boolean {
  if (!filterValue || filterValue === 'all') return true;
  const ids = itemTerminalIds ?? [];
  if (filterValue === '__all_terminals__') return ids.length === 0;
  // Filter by specific terminal shows items scoped to that terminal OR applying to all terminals
  return ids.length === 0 || ids.includes(filterValue);
}
