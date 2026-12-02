import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canMakeHiringDecision, type ApplicationStatus } from '@/lib/domain/rules';
import { FlexPoolClient, type FlexPoolRow, type FlexTerminalOption } from '@/components/recruiter/FlexPoolClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function RecruiterFlexPoolPage() {
  const session = await requireRole(['recruiter', 'admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let rows: FlexPoolRow[] = [];
  let terminals: FlexTerminalOption[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [{ data, error }, { data: termRows, error: termErr }] = await Promise.all([
      admin
        .from('applications')
        .select(
          'id, reference_number, applicant_name, email, mobile_phone, status, terminal_id, terminals(name), flex_preferred_terminal, flex_days_available, flex_preferred_hours, flex_restrictions, flex_notes, fedex_id_status, fedex_id_number, flex_approved_at, submitted_at, created_at'
        )
        .eq('is_flex', true)
        .neq('status', 'incomplete')
        .not('submitted_at', 'is', null)
        .order('created_at', { ascending: false })
        .limit(200),
      admin
        .from('terminals')
        .select('id, code, name, city, state, is_active')
        .order('sort_order', { ascending: true }),
    ]);

    queryError = firstQueryErrorMessage([error, termErr], 'Failed to load Flex Driver Pool');
    if (!queryError) {
      terminals = (termRows as FlexTerminalOption[] | null) ?? [];
      rows = (data ?? []).map((r) => {
        const termRaw = r.terminals as unknown as { name?: string } | { name?: string }[] | null;
        const termObj = Array.isArray(termRaw) ? termRaw[0] : termRaw;
        return {
          id: r.id,
          reference_number: r.reference_number,
          applicant_name: r.applicant_name || 'Applicant',
          email: r.email || '',
          mobile_phone: r.mobile_phone || '',
          status: r.status as ApplicationStatus,
          terminal_id: r.terminal_id ?? null,
          assigned_terminal_name: termObj?.name || null,
          flex_preferred_terminal: r.flex_preferred_terminal || 'either',
          flex_days_available: Array.isArray(r.flex_days_available)
            ? r.flex_days_available.map(String)
            : [],
          flex_preferred_hours: r.flex_preferred_hours || '',
          flex_restrictions: r.flex_restrictions || '',
          flex_notes: r.flex_notes || '',
          fedex_id_status: r.fedex_id_status || 'none',
          fedex_id_number: r.fedex_id_number || null,
          flex_approved_at: r.flex_approved_at || null,
          submitted_at: r.submitted_at || null,
        };
      });
    }
  }

  const canApproveFlex = canMakeHiringDecision({
    role: session.role,
    accountStatus: session.accountStatus,
    authorizedManagement: session.authorizedManagement,
    expiresAt: session.expiresAt,
  });

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Flex Driver Pool
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Filter Flex Driver Program candidates by preferred terminal, pipeline status, available
          days Sunday–Saturday, FedEx ID authorization readiness, and management approval state.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load Flex Driver Pool" message={queryError} />
      ) : (
        <FlexPoolClient rows={rows} terminals={terminals} canApproveFlex={canApproveFlex} />
      )}
    </div>
  );
}
