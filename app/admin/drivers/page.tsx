import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  DriversManagerClient,
  type AdminDriverRow,
  type AdminDriverTerminalOption,
} from '@/components/admin/DriversManagerClient';
import { resolveTerminalName } from '@/lib/domain/terminals';

export const dynamic = 'force-dynamic';

export default async function AdminDriversPage() {
  await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let drivers: AdminDriverRow[] = [];
  let terminals: AdminDriverTerminalOption[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [driversRes, modulesRes, progressRes, terminalsRes] = await Promise.all([
      admin
        .from('drivers')
        .select(
          'id, employee_code, terminal_id, hire_date, disabled_at, disabled_reason, terminals(name), profiles(email, full_name, account_status)'
        )
        .order('created_at', { ascending: false }),
      admin.from('modules').select('id'),
      admin.from('progress').select('driver_id, status'),
      admin
        .from('terminals')
        .select('id, code, name, city, state, is_active')
        .order('sort_order', { ascending: true }),
    ]);

    queryError = firstQueryErrorMessage(
      [driversRes.error, modulesRes.error, progressRes.error, terminalsRes.error],
      'Unable to load drivers roster'
    );

    terminals = (terminalsRes.data as AdminDriverTerminalOption[] | null) ?? [];

    const totalModulesCount = modulesRes.data?.length ?? 6;
    const completedByDriver = new Map<string, number>();
    for (const p of progressRes.data ?? []) {
      if (p.status === 'completed' || p.status === 'verified') {
        completedByDriver.set(p.driver_id, (completedByDriver.get(p.driver_id) ?? 0) + 1);
      }
    }

    drivers = (driversRes.data ?? []).map((row) => {
      const pRaw = row.profiles as unknown as
        | { email?: string; full_name?: string; account_status?: string }
        | Array<{ email?: string; full_name?: string; account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      return {
        id: row.id,
        employee_code: row.employee_code,
        terminalName: resolveTerminalName(
          row.terminals as unknown as { name?: string | null } | Array<{ name?: string | null }> | null
        ),
        terminal_id: row.terminal_id ?? null,
        hire_date: row.hire_date,
        disabled_at: row.disabled_at,
        disabled_reason: row.disabled_reason,
        email: prof?.email || '',
        full_name: prof?.full_name || '',
        account_status: prof?.account_status || 'active',
        completedModulesCount: completedByDriver.get(row.id) ?? 0,
        totalModulesCount,
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Drivers Roster &amp; Portal Access
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage driver roster metadata, terminal assignments, onboarding module assignments, and
          immediate portal access revocation.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load drivers roster"
          message={queryError}
        />
      ) : (
        <DriversManagerClient drivers={drivers} terminals={terminals} />
      )}
    </div>
  );
}
