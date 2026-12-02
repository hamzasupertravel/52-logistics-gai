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
    const [{ data }, { data: lessonRows }, terminalRows] = await Promise.all([
      admin.from('system_resources').select('*').order('sort_order', { ascending: true }),
      admin
        .from('system_lessons')
        .select('system_resource_id, version_number, approval_state, source_url, visual_walkthrough_url'),
      listAllTerminalsForAdmin(admin),
    ]);

    const lessonBySysId = new Map<
      string,
      {
        version_number: number;
        approval_state: string;
        source_url: string | null;
        visual_walkthrough_url: string | null;
      }
    >();
    for (const l of lessonRows ?? []) {
      lessonBySysId.set(String(l.system_resource_id), {
        version_number: Number(l.version_number ?? 1),
        approval_state: String(l.approval_state ?? 'draft'),
        source_url: (l.source_url as string | null) ?? null,
        visual_walkthrough_url: (l.visual_walkthrough_url as string | null) ?? null,
      });
    }

    resources = ((data as AdminSystemResourceRow[] | null) ?? []).map((r) => ({
      ...r,
      lessonSummary: lessonBySysId.get(r.id) ?? null,
    }));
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
            Access, edit guided orientation lessons and quizzes, and test external links.
          </p>
        </div>
        {session.role === 'admin' && (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/systems/progress"
              className="inline-flex min-h-[40px] items-center border border-[#200C78] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
            >
              Systems Progress Board
            </Link>
            <Link
              href="/admin/systems/verification"
              className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
            >
              Practical Verification Queue
            </Link>
          </div>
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
