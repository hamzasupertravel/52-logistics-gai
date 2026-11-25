import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  DriversManagerClient,
  type AdminDriverRow,
} from '@/components/admin/DriversManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminDriversPage() {
  await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let drivers: AdminDriverRow[] = [];

  if (admin) {
    const [{ data: driverRows }, { data: moduleRows }, { data: progressRows }] = await Promise.all([
      admin
        .from('drivers')
        .select(
          'id, employee_code, terminal, hire_date, disabled_at, disabled_reason, profiles(email, full_name, account_status)'
        )
        .order('created_at', { ascending: false }),
      admin.from('modules').select('id'),
      admin.from('progress').select('driver_id, status'),
    ]);

    const totalModulesCount = moduleRows?.length ?? 6;
    const completedByDriver = new Map<string, number>();
    for (const p of progressRows ?? []) {
      if (p.status === 'completed' || p.status === 'verified') {
        completedByDriver.set(p.driver_id, (completedByDriver.get(p.driver_id) ?? 0) + 1);
      }
    }

    drivers = (driverRows ?? []).map((row) => {
      const pRaw = row.profiles as unknown as
        | { email?: string; full_name?: string; account_status?: string }
        | Array<{ email?: string; full_name?: string; account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      return {
        id: row.id,
        employee_code: row.employee_code,
        terminal: row.terminal,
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
          Manage Harrisburg Terminal 170 driver roster metadata, assign onboarding modules, and
          disable/revoke portal sessions immediately when needed.
        </p>
      </div>

      <DriversManagerClient drivers={drivers} />
    </div>
  );
}
