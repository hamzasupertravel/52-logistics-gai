export interface TerminalSummary {
  id: string;
  code: string;
  name: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  operation_types?: string;
  address_verified?: boolean;
  map_pin_enabled?: boolean;
  is_active: boolean;
}

/**
 * Matches SQL function public.terminal_applies(item_ids uuid[], terminal_id uuid):
 * - Empty, null, or undefined itemTerminalIds means the item applies to all terminals.
 * - A viewer with no assigned terminal (null/undefined) sees only all-terminal items.
 * - Otherwise, the viewer's terminal ID must be present in itemTerminalIds.
 */
export function terminalApplies(
  itemTerminalIds: readonly string[] | null | undefined,
  viewerTerminalId: string | null | undefined
): boolean {
  if (!itemTerminalIds || itemTerminalIds.length === 0) {
    return true;
  }
  if (!viewerTerminalId) {
    return false;
  }
  return itemTerminalIds.includes(viewerTerminalId);
}

/**
 * Normalizes a list of terminal UUIDs into a deduplicated array preserving order.
 */
export function normalizeTerminalIds(ids: readonly string[] | null | undefined): string[] {
  if (!ids || ids.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const trimmed = id.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Resolves a human-readable terminal display name from the joined terminals relation.
 * Never falls back to legacy free-text `drivers.terminal`.
 */
export function resolveTerminalName(
  terminal: { name?: string | null } | { name?: string | null }[] | null | undefined
): string {
  const row = Array.isArray(terminal) ? terminal[0] : terminal;
  const name = row?.name?.trim();
  return name ? name : 'Terminal not assigned yet';
}

/**
 * Returns selectable terminals for forms/controls:
 * active terminals plus any inactive terminal that is already assigned to the edited item.
 */
export function getSelectableTerminals<T extends { id: string; is_active: boolean }>(
  allTerminals: readonly T[],
  assignedIds: readonly string[] | null | undefined = []
): T[] {
  const assigned = new Set(assignedIds ?? []);
  return allTerminals.filter((t) => t.is_active || assigned.has(t.id));
}

/**
 * Map pin is never displayed on public or portal views unless BOTH
 * map_pin_enabled AND address_verified are true.
 */
export function shouldShowTerminalMapPin(terminal: {
  map_pin_enabled?: boolean | null;
  address_verified?: boolean | null;
}): boolean {
  return Boolean(terminal.map_pin_enabled) && Boolean(terminal.address_verified);
}

/**
 * Formats terminal assignment badges/chips for admin tables and previews.
 */
export function formatTerminalAssignmentLabels(
  itemTerminalIds: readonly string[] | null | undefined,
  terminals: readonly { id: string; code?: string; name: string; is_active?: boolean }[]
): { id: string | null; label: string; inactive: boolean }[] {
  if (!itemTerminalIds || itemTerminalIds.length === 0) {
    return [{ id: null, label: 'All terminals', inactive: false }];
  }
  const byId = new Map(terminals.map((t) => [t.id, t]));
  return itemTerminalIds.map((id) => {
    const t = byId.get(id);
    if (!t) {
      return { id, label: `Terminal (${id.slice(0, 8)})`, inactive: true };
    }
    return {
      id: t.id,
      label: t.code ? `Terminal ${t.code}` : t.name,
      inactive: t.is_active === false,
    };
  });
}
