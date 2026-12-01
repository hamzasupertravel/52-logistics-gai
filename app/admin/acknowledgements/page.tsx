import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { Download, FileCheck2, Search } from 'lucide-react';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

interface AckRow {
  id: string;
  user_id: string;
  object_type: string;
  object_id: string;
  object_version: string;
  exact_statement: string;
  signature_name: string;
  status: string;
  signed_at: string;
  source_metadata: Record<string, unknown> | null;
  profiles: { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }> | null;
}

const OBJECT_TYPE_OPTIONS = [
  { value: 'all', label: 'All Record Types' },
  { value: 'handbook_version', label: 'Driver Handbook' },
  { value: 'module_version', label: 'Driver Academy Module' },
  { value: 'safety_resource', label: 'Safety Center Topic' },
  { value: 'safety_meeting', label: 'Safety Meeting' },
  { value: 'announcement', label: 'Announcement' },
  { value: 'gate_access', label: 'Gate Access Procedure' },
];

export default async function AdminAcknowledgementsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; q?: string }>;
}) {
  await requireRole(['admin'], { requireMfa: true });
  const params = await searchParams;
  const typeFilter = (params.type || 'all').trim();
  const queryText = (params.q || '').trim().toLowerCase();

  const admin = createSupabaseAdminClient();
  let rows: AckRow[] = [];
  let queryError: string | null = null;
  const titleMap = new Map<string, string>();

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    let query = admin
      .from('acknowledgements')
      .select(
        'id, user_id, object_type, object_id, object_version, exact_statement, signature_name, status, signed_at, source_metadata, profiles(full_name, email)'
      )
      .order('signed_at', { ascending: false })
      .limit(400);

    if (typeFilter !== 'all') {
      query = query.eq('object_type', typeFilter);
    }

    const [
      { data: ackData, error: ackErr },
      { data: handbooks, error: hbErr },
      { data: modVersions, error: mvErr },
      { data: safety, error: sfErr },
      { data: meetings, error: mtErr },
      { data: announcements, error: annErr },
    ] = await Promise.all([
      query,
      admin.from('handbook_versions').select('id, title'),
      admin.from('module_versions').select('id, title'),
      admin.from('safety_resources').select('id, topic'),
      admin.from('safety_meetings').select('id, title'),
      admin.from('announcements').select('id, title'),
    ]);

    queryError = firstQueryErrorMessage(
      [ackErr, hbErr, mvErr, sfErr, mtErr, annErr],
      'Failed to load acknowledgements ledger'
    );

    if (!queryError) {
      for (const h of handbooks ?? []) titleMap.set(`handbook_version:${h.id}`, h.title);
      for (const m of modVersions ?? []) titleMap.set(`module_version:${m.id}`, m.title);
      for (const s of safety ?? []) titleMap.set(`safety_resource:${s.id}`, s.topic);
      for (const mt of meetings ?? []) titleMap.set(`safety_meeting:${mt.id}`, mt.title);
      for (const a of announcements ?? []) titleMap.set(`announcement:${a.id}`, a.title);

      rows = (ackData as AckRow[] | null) ?? [];
    }
  }

  const enriched = rows
    .map((r) => {
      const pRaw = r.profiles;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      const meta = (r.source_metadata || {}) as Record<string, unknown>;
      const resolvedTitle =
        titleMap.get(`${r.object_type}:${r.object_id}`) ||
        String(meta.handbookTitle || meta.title || meta.topic || r.object_type.replace(/_/g, ' '));
      return {
        id: r.id,
        driverName: prof?.full_name || r.signature_name || 'Driver',
        driverEmail: prof?.email || '',
        objectType: r.object_type,
        objectTitle: resolvedTitle,
        objectVersion: r.object_version,
        signatureName: r.signature_name,
        exactStatement: r.exact_statement,
        signedAt: r.signed_at,
      };
    })
    .filter((item) => {
      if (!queryText) return true;
      return (
        item.driverName.toLowerCase().includes(queryText) ||
        item.driverEmail.toLowerCase().includes(queryText) ||
        item.objectTitle.toLowerCase().includes(queryText) ||
        item.signatureName.toLowerCase().includes(queryText)
      );
    });

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Immutable Acknowledgements Ledger
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Append-only record of driver electronic signatures across Driver Academy modules,
          handbook versions, safety resources, safety meetings, and announcements.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load acknowledgements ledger"
          message={queryError}
        />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Matching Receipts
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#200C78] tabular-nums">
                {enriched.length}
              </p>
            </div>
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Handbook Signatures
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#200C78] tabular-nums">
                {enriched.filter((r) => r.objectType === 'handbook_version').length}
              </p>
            </div>
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Record Protection
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-[#14532D]">
                <FileCheck2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Append-Only (Immutable)</span>
              </p>
            </div>
          </section>

          <form
            method="GET"
            className="flex flex-col gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <label
                htmlFor="ack-search"
                className="block text-xs font-semibold uppercase text-[#5C586E]"
              >
                Search Driver, Email, or Title
              </label>
              <div className="relative mt-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C586E]"
                  aria-hidden="true"
                />
                <input
                  id="ack-search"
                  name="q"
                  type="text"
                  defaultValue={params.q || ''}
                  placeholder="Name, email, or document title..."
                  className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] pl-9 pr-3 py-2 text-sm text-[#0E0B1F]"
                />
              </div>
            </div>
            <div className="sm:w-60">
              <label
                htmlFor="ack-type"
                className="block text-xs font-semibold uppercase text-[#5C586E]"
              >
                Record Type
              </label>
              <select
                id="ack-type"
                name="type"
                defaultValue={typeFilter}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
              >
                {OBJECT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="min-h-[40px] bg-[#200C78] px-5 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
            >
              Filter
            </button>
          </form>

          <section className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
            {enriched.length === 0 ? (
              <p className="p-6 text-sm text-[#5C586E]">
                No acknowledgement receipts match the selected filters.
              </p>
            ) : (
              <table className="min-w-full divide-y divide-[#DDD9CF] text-left text-xs">
                <thead className="bg-[#F7F6F2] text-[#5C586E]">
                  <tr>
                    <th className="px-4 py-3 font-semibold uppercase">Driver</th>
                    <th className="px-4 py-3 font-semibold uppercase">Category</th>
                    <th className="px-4 py-3 font-semibold uppercase">Document / Item</th>
                    <th className="px-4 py-3 font-semibold uppercase">Version</th>
                    <th className="px-4 py-3 font-semibold uppercase">Signed Legal Name</th>
                    <th className="px-4 py-3 font-semibold uppercase">Signed At (UTC)</th>
                    <th className="px-4 py-3 font-semibold uppercase">Receipt PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDD9CF]">
                  {enriched.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F7F6F2]/60">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0E0B1F]">{item.driverName}</p>
                        {item.driverEmail ? (
                          <p className="font-mono text-[11px] text-[#5C586E]">{item.driverEmail}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 uppercase text-[#5C586E]">
                        {item.objectType.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#0E0B1F]">
                        {item.objectTitle}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#0E0B1F] tabular-nums">
                        {item.objectVersion}
                      </td>
                      <td className="px-4 py-3 text-[#0E0B1F]">{item.signatureName}</td>
                      <td className="px-4 py-3 font-mono text-[#5C586E] tabular-nums">
                        {new Date(item.signedAt).toISOString().slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-3">
                        <a
                          href={`/api/admin/acknowledgements/${item.id}/receipt`}
                          className="inline-flex min-h-[34px] items-center gap-1.5 border border-[#200C78] px-3 py-1 text-[11px] font-bold uppercase text-[#200C78] hover:bg-[#200C78] hover:text-[#F7F6F2]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>PDF</span>
                        </a>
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
