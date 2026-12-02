import Link from 'next/link';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { loadSystemsProgressBoardData } from '@/lib/admin/systems-progress';
import { SystemsProgressBoardClient } from '@/components/admin/SystemsProgressBoardClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';

export const dynamic = 'force-dynamic';

export default async function AdminSystemsProgressPage() {
  await requireRole(['admin']);
  const admin = createSupabaseAdminClient();
  const { rows, systems, terminals, queryError } = await loadSystemsProgressBoardData(admin);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Systems Orientation Progress Board
          </h1>
          <p className="mt-1 text-sm text-[#5C586E]">
            Monitor driver progress across guided system orientation lessons, due dates,
            expiration renewals, and practical verification records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/systems"
            className="inline-flex min-h-[40px] items-center border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase text-[#0E0B1F] hover:border-[#200C78]"
          >
            Apps &amp; Systems
          </Link>
          <Link
            href="/admin/systems/verification"
            className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
          >
            Practical Verification Queue
          </Link>
        </div>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load Systems Progress Board"
          message={queryError}
        />
      ) : (
        <SystemsProgressBoardClient rows={rows} systems={systems} terminals={terminals} />
      )}
    </div>
  );
}
