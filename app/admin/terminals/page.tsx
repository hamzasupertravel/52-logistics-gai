import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  TerminalsManagerClient,
  type AdminTerminalRow,
  type TerminalImpactCounts,
} from '@/components/admin/TerminalsManagerClient';

export const dynamic = 'force-dynamic';

const CLOSED_APPLICATION_STATUSES = new Set([
  'hired',
  'rejected',
  'fadv_not_cleared',
  'withdrawn',
  'archived',
]);

export default async function AdminTerminalsPage() {
  await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let terminals: AdminTerminalRow[] = [];
  const impactCounts: Record<string, TerminalImpactCounts> = {};
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [termRes, jobsRes, driversRes, appsRes] = await Promise.all([
      admin
        .from('terminals')
        .select(
          'id, code, name, street, city, state, zip, operation_types, is_active, address_verified, map_pin_enabled, sort_order'
        )
        .order('sort_order', { ascending: true })
        .order('code', { ascending: true }),
      admin.from('jobs').select('terminal_id, status').neq('status', 'archived'),
      admin.from('drivers').select('terminal_id').is('disabled_at', null),
      admin.from('applications').select('terminal_id, status'),
    ]);
    if (termRes.error) {
      queryError = `Unable to load terminals: ${termRes.error.message}`;
    } else {
      terminals = (termRes.data as AdminTerminalRow[] | null) ?? [];
      for (const t of terminals) {
        impactCounts[t.id] = { openJobs: 0, activeDrivers: 0, openApplications: 0 };
      }
      for (const j of jobsRes.data ?? []) {
        if (j.terminal_id && impactCounts[j.terminal_id]) {
          impactCounts[j.terminal_id].openJobs += 1;
        }
      }
      for (const d of driversRes.data ?? []) {
        if (d.terminal_id && impactCounts[d.terminal_id]) {
          impactCounts[d.terminal_id].activeDrivers += 1;
        }
      }
      for (const a of appsRes.data ?? []) {
        if (
          a.terminal_id &&
          impactCounts[a.terminal_id] &&
          !CLOSED_APPLICATION_STATUSES.has(a.status)
        ) {
          impactCounts[a.terminal_id].openApplications += 1;
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Operating Terminals
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Add, edit, activate, and deactivate operating terminals. Disabling a terminal hides new
          applications while preserving historical job, driver, and application records. Map pins
          remain disabled until exact physical entrance coordinates are verified.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load operating terminals"
          message={queryError}
        />
      ) : (
        <TerminalsManagerClient initialTerminals={terminals} impactCounts={impactCounts} />
      )}
    </div>
  );
}
