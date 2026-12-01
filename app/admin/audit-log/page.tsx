import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { Search, Shield } from 'lucide-react';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

interface AuditRow {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  ip_hash: string | null;
  created_at: string;
}

export default async function AdminAuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string; entity_type?: string; actor_role?: string; q?: string }>;
}) {
  const session = await requireRole(['admin', 'temp_developer'], { requireMfa: true });
  const isTempDev = session.role === 'temp_developer';
  const params = await searchParams;
  const actionFilter = (params.action || '').trim();
  const entityFilter = (params.entity_type || '').trim();
  const roleFilter = (params.actor_role || '').trim();
  const searchQuery = (params.q || '').trim().toLowerCase();

  const admin = createSupabaseAdminClient();
  let rows: AuditRow[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    let query = admin
      .from('audit_log')
      .select(
        'id, actor_id, actor_email, actor_role, action, entity_type, entity_id, reason, metadata, ip_hash, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(300);

    if (actionFilter) query = query.eq('action', actionFilter);
    if (entityFilter) query = query.eq('entity_type', entityFilter);
    if (roleFilter) query = query.eq('actor_role', roleFilter);

    const { data, error } = await query;
    queryError = firstQueryErrorMessage([error], 'Failed to load audit log');
    if (!queryError) {
      rows = (data as AuditRow[] | null) ?? [];
    }
  }

  const filtered = rows.filter((row) => {
    if (!searchQuery) return true;
    const actorEmailDisplay = isTempDev ? '' : row.actor_email || '';
    return (
      row.action.toLowerCase().includes(searchQuery) ||
      row.entity_type.toLowerCase().includes(searchQuery) ||
      (row.entity_id || '').toLowerCase().includes(searchQuery) ||
      (row.reason || '').toLowerCase().includes(searchQuery) ||
      actorEmailDisplay.toLowerCase().includes(searchQuery)
    );
  });

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Immutable Audit Log
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Append-only security and operational event history. Raw secret tokens and restricted
          procedure codes are never written to audit records.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load audit log" message={queryError} />
      ) : (
        <>
          {isTempDev ? (
            <div className="flex items-start gap-2.5 border border-[#C67A00] bg-[#FEF3C7] p-4 text-xs text-[#78350F]">
              <Shield className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Temp Developer View:</strong> Actor email addresses and IP hashes are redacted
                in this view to protect personal data while preserving full technical event visibility.
              </p>
            </div>
          ) : null}

          <form
            method="GET"
            className="grid gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="lg:col-span-2">
              <label
                htmlFor="audit-q"
                className="block text-xs font-semibold uppercase text-[#5C586E]"
              >
                Search Action, Entity, or Reason
              </label>
              <div className="relative mt-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C586E]"
                  aria-hidden="true"
                />
                <input
                  id="audit-q"
                  name="q"
                  type="text"
                  defaultValue={params.q || ''}
                  placeholder="Filter audit records..."
                  className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] pl-9 pr-3 py-2 text-sm text-[#0E0B1F]"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="audit-action"
                className="block text-xs font-semibold uppercase text-[#5C586E]"
              >
                Exact Action
              </label>
              <input
                id="audit-action"
                name="action"
                type="text"
                defaultValue={actionFilter}
                placeholder="e.g. admin_setting_updated"
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
              />
            </div>
            <div>
              <label
                htmlFor="audit-entity"
                className="block text-xs font-semibold uppercase text-[#5C586E]"
              >
                Entity Type
              </label>
              <input
                id="audit-entity"
                name="entity_type"
                type="text"
                defaultValue={entityFilter}
                placeholder="e.g. applications, settings"
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
              />
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label
                  htmlFor="audit-role"
                  className="block text-xs font-semibold uppercase text-[#5C586E]"
                >
                  Actor Role
                </label>
                <select
                  id="audit-role"
                  name="actor_role"
                  defaultValue={roleFilter}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
                >
                  <option value="">All Roles</option>
                  <option value="admin">admin</option>
                  <option value="recruiter">recruiter</option>
                  <option value="content_manager">content_manager</option>
                  <option value="driver">driver</option>
                  <option value="temp_developer">temp_developer</option>
                  <option value="public">public</option>
                </select>
              </div>
              <button
                type="submit"
                className="min-h-[40px] bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
              >
                Apply
              </button>
            </div>
          </form>

          <section className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
            {filtered.length === 0 ? (
              <p className="p-6 text-sm text-[#5C586E]">No matching audit records found.</p>
            ) : (
              <table className="min-w-full divide-y divide-[#DDD9CF] text-left text-xs">
                <thead className="bg-[#F7F6F2] text-[#5C586E]">
                  <tr>
                    <th className="px-4 py-3 font-semibold uppercase">Timestamp (UTC)</th>
                    <th className="px-4 py-3 font-semibold uppercase">Actor</th>
                    <th className="px-4 py-3 font-semibold uppercase">Action</th>
                    <th className="px-4 py-3 font-semibold uppercase">Entity</th>
                    <th className="px-4 py-3 font-semibold uppercase">Details / Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDD9CF]">
                  {filtered.map((row) => (
                    <tr key={row.id} className="align-top hover:bg-[#F7F6F2]/60">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[#5C586E] tabular-nums">
                        {new Date(row.created_at).toISOString().slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold uppercase text-[#200C78]">
                          {row.actor_role || 'system'}
                        </p>
                        <p className="font-mono text-[11px] text-[#5C586E]">
                          {isTempDev ? '[redacted]' : row.actor_email || 'system'}
                        </p>
                        {!isTempDev && row.ip_hash ? (
                          <p className="font-mono text-[10px] text-[#5C586E]">
                            ip:{row.ip_hash.slice(0, 10)}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#0E0B1F]">
                        {row.action}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#0E0B1F]">
                        <span>{row.entity_type}</span>
                        {row.entity_id ? (
                          <span className="block text-[11px] text-[#5C586E]">{row.entity_id}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-[#5C586E]">
                        {row.reason ? <p className="text-[#0E0B1F]">{row.reason}</p> : null}
                        {row.metadata && Object.keys(row.metadata).length > 0 ? (
                          <p className="mt-1 break-all font-mono text-[11px]">
                            {JSON.stringify(row.metadata)}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
