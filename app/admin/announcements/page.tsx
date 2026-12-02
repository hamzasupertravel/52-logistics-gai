import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  AnnouncementsManagerClient,
  type AdminAnnouncementRow,
} from '@/components/admin/AnnouncementsManagerClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { listAllTerminalsForAdmin } from '@/lib/admin/terminals';
import type { TerminalSummary } from '@/lib/domain/terminals';

export const dynamic = 'force-dynamic';

export default async function AdminAnnouncementsPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let rows: AdminAnnouncementRow[] = [];
  let terminals: TerminalSummary[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [{ data: list, error: listErr }, { data: acks, error: ackErr }, terminalRows] =
      await Promise.all([
        admin
          .from('announcements')
          .select('*')
          .order('updated_at', { ascending: false }),
        admin
          .from('acknowledgements')
          .select('object_id, object_version')
          .eq('object_type', 'announcement'),
        listAllTerminalsForAdmin(admin),
      ]);
    terminals = terminalRows as TerminalSummary[];

    queryError = firstQueryErrorMessage([listErr, ackErr], 'Failed to load announcements');

    if (!queryError) {
      const ackCountMap = new Map<string, number>();
      for (const ack of acks ?? []) {
        const key = `${ack.object_id}:${ack.object_version}`;
        ackCountMap.set(key, (ackCountMap.get(key) ?? 0) + 1);
      }

      rows = (list ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        category: item.category,
        priority: item.priority,
        audience: item.audience,
        source_attribution: item.source_attribution,
        source_date: item.source_date,
        summary: item.summary,
        content_markdown: item.content_markdown,
        attachment_path: item.attachment_path,
        requires_acknowledgement: Boolean(item.requires_acknowledgement),
        acknowledgement_statement: item.acknowledgement_statement,
        deadline_at: item.deadline_at,
        publish_at: item.publish_at,
        expire_at: item.expire_at,
        version: Number(item.version ?? 1),
        status: item.status,
        terminal_ids: (item.terminal_ids as string[] | null) ?? [],
        ackCount: ackCountMap.get(`${item.id}:${item.version ?? 1}`) ?? 0,
      }));
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Company Announcements
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Publish operational updates, terminal / FedEx communications, attachments, and
          versioned re-acknowledgement deadlines.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load announcements" message={queryError} />
      ) : (
        <AnnouncementsManagerClient
          announcements={rows}
          terminals={terminals}
          isAdmin={session.role === 'admin'}
          queryError={queryError}
        />
      )}
    </div>
  );
}
