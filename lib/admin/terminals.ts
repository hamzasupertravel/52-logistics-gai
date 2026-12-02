import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeTerminalIds } from '@/lib/domain/terminals';

/**
 * Validates that every UUID in terminalIds exists in public.terminals.
 * Empty array is valid and represents "All terminals (default)".
 */
export async function validateTerminalIdsExist(
  admin: SupabaseClient,
  rawTerminalIds: readonly string[] | null | undefined
): Promise<{ ok: true; terminalIds: string[] } | { ok: false; error: string }> {
  const terminalIds = normalizeTerminalIds(rawTerminalIds);
  if (terminalIds.length === 0) {
    return { ok: true, terminalIds: [] };
  }

  const { data: rows, error } = await admin
    .from('terminals')
    .select('id')
    .in('id', terminalIds);

  if (error) {
    return { ok: false, error: 'Failed to verify selected terminals.' };
  }

  const found = new Set((rows ?? []).map((r: { id: string }) => r.id));
  const missing = terminalIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    return { ok: false, error: 'One or more selected terminals do not exist.' };
  }

  return { ok: true, terminalIds };
}

export async function listAllTerminalsForAdmin(admin: SupabaseClient) {
  const { data } = await admin
    .from('terminals')
    .select(
      'id, code, name, street, city, state, zip, operation_types, address_verified, map_pin_enabled, is_active, created_at, updated_at'
    )
    .order('code', { ascending: true });
  return data ?? [];
}
