import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  getAdminDocumentRequirementsList,
  getAdminDocumentTypesList,
  getAdminDriverDocumentsList,
  type AdminDocumentRequirementRow,
  type AdminDocumentTypeRow,
  type AdminDriverOption,
  type AdminTerminalOption,
} from '@/lib/compliance/documents-server';
import { DriverDocumentsAdminClient } from '@/components/admin/DriverDocumentsAdminClient';

export const dynamic = 'force-dynamic';

type TabKey = 'queue' | 'all' | 'expiring' | 'types' | 'requirements';

function normalizeTab(raw: string | undefined): TabKey {
  if (
    raw === 'all' ||
    raw === 'expiring' ||
    raw === 'types' ||
    raw === 'requirements' ||
    raw === 'queue'
  ) {
    return raw;
  }
  return 'queue';
}

export default async function AdminDriverDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; driverId?: string }>;
}) {
  const session = await requireRole(['admin'], { requireMfa: true });
  const sp = await searchParams;
  const admin = createSupabaseAdminClient();

  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;
  let initialQueue: Awaited<ReturnType<typeof getAdminDriverDocumentsList>> = {
    items: [],
    total: 0,
    pendingCount: 0,
    page: 1,
    pageSize: 25,
  };
  let initialTypes: AdminDocumentTypeRow[] = [];
  let initialRequirements: AdminDocumentRequirementRow[] = [];
  let drivers: AdminDriverOption[] = [];
  let terminals: AdminTerminalOption[] = [];

  if (admin) {
    try {
      const [queueRes, typesRes, reqsRes, driversRes, terminalsRes] = await Promise.all([
        getAdminDriverDocumentsList(admin, { status: 'pending_review', page: 1 }),
        getAdminDocumentTypesList(admin),
        getAdminDocumentRequirementsList(admin),
        admin
          .from('drivers')
          .select('id, employee_code, is_flex, terminals(name), profiles(full_name, email)')
          .order('created_at', { ascending: false }),
        admin
          .from('terminals')
          .select('id, code, name, is_active')
          .order('sort_order', { ascending: true }),
      ]);

      initialQueue = queueRes;
      initialTypes = typesRes;
      initialRequirements = reqsRes;

      drivers = ((driversRes.data ?? []) as Array<{
        id: string;
        employee_code: string | null;
        is_flex: boolean;
        terminals: { name?: string | null } | Array<{ name?: string | null }> | null;
        profiles:
          | { full_name?: string | null; email?: string | null }
          | Array<{ full_name?: string | null; email?: string | null }>
          | null;
      }>).map((d) => {
        const prof = Array.isArray(d.profiles) ? d.profiles[0] : d.profiles;
        const term = Array.isArray(d.terminals) ? d.terminals[0] : d.terminals;
        return {
          id: d.id,
          name: prof?.full_name || prof?.email || 'Driver',
          email: prof?.email || '',
          employeeCode: d.employee_code ?? null,
          terminalName: term?.name || 'Terminal not assigned yet',
          isFlex: Boolean(d.is_flex),
        };
      });

      terminals = ((terminalsRes.data ?? []) as Array<{
        id: string;
        code: string;
        name: string;
        is_active: boolean;
      }>).map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        isActive: Boolean(t.is_active),
      }));
    } catch (err) {
      queryError = err instanceof Error ? err.message : 'Unable to load driver documents.';
    }
  }

  const initialDriverId = typeof sp.driverId === 'string' ? sp.driverId : '';
  const initialTab = sp.tab ? normalizeTab(sp.tab) : initialDriverId ? 'all' : 'queue';

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Driver Documents
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Review pending driver uploads, inspect watermarked copies, manage document types, and
          assign requirements across terminals or Flex drivers.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load driver documents" message={queryError} />
      ) : (
        <DriverDocumentsAdminClient
          initialTab={initialTab}
          initialDriverId={initialDriverId}
          initialQueue={initialQueue}
          initialTypes={initialTypes}
          initialRequirements={initialRequirements}
          drivers={drivers}
          terminals={terminals}
          authorizedManagement={session.authorizedManagement && session.accountStatus === 'active'}
          currentUserId={session.userId}
        />
      )}
    </div>
  );
}
