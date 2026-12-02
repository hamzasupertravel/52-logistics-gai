import Link from 'next/link';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  SystemsManagerClient,
  type AdminSystemResourceRow,
} from '@/components/admin/SystemsManagerClient';
import { listAllTerminalsForAdmin } from '@/lib/admin/terminals';
import type { TerminalSummary } from '@/lib/domain/terminals';

export const dynamic = 'force-dynamic';

export default async function AdminSystemsPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let resources: AdminSystemResourceRow[] = [];
  let terminals: TerminalSummary[] = [];
  if (admin) {
    const [{ data }, terminalRows] = await Promise.all([
      admin.from('system_resources').select('*').order('sort_order', { ascending: true }),
      listAllTerminalsForAdmin(admin),
    ]);
    resources = (data as AdminSystemResourceRow[] | null) ?? [];
    terminals = terminalRows as TerminalSummary[];
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Apps, Systems &amp; Restricted Procedures
          </h1>
          <p className="mt-1 text-sm text-[#5C586E]">
            Configure Motive, Whip Around, MyFleetAI, Trip Buddy, FedEx AVR, and Terminal Gate
            Access. Restricted procedures remain invisible to public routes and emails.
          </p>
        </div>
        {session.role === 'admin' && (
          <Link
            href="/admin/systems/verification"
            className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
          >
            Practical Verification Queue
          </Link>
        )}
      </div>

      <SystemsManagerClient
        resources={resources}
        terminals={terminals}
        isAdmin={session.role === 'admin'}
      />
    </div>
  );
}
