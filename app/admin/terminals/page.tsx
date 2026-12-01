import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  TerminalsManagerClient,
  type AdminTerminalRow,
} from '@/components/admin/TerminalsManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminTerminalsPage() {
  await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let terminals: AdminTerminalRow[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const { data, error } = await admin
      .from('terminals')
      .select(
        'id, code, name, street, city, state, zip, operation_types, is_active, address_verified, map_pin_enabled, sort_order'
      )
      .order('sort_order', { ascending: true })
      .order('code', { ascending: true });
    if (error) {
      queryError = `Unable to load terminals: ${error.message}`;
    } else {
      terminals = (data as AdminTerminalRow[] | null) ?? [];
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
        <TerminalsManagerClient initialTerminals={terminals} />
      )}
    </div>
  );
}
