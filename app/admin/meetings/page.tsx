import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  MeetingsManagerClient,
  type AdminMeetingRow,
} from '@/components/admin/MeetingsManagerClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { listAllTerminalsForAdmin } from '@/lib/admin/terminals';
import type { TerminalSummary } from '@/lib/domain/terminals';

export const dynamic = 'force-dynamic';

export default async function AdminMeetingsPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let meetings: AdminMeetingRow[] = [];
  let terminals: TerminalSummary[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      { data: meetingRows, error: meetingErr },
      { data: attendanceRows, error: attErr },
      terminalRows,
    ] = await Promise.all([
      admin.from('safety_meetings').select('*').order('scheduled_at', { ascending: false }),
      admin.from('meeting_attendance').select('meeting_id, state'),
      listAllTerminalsForAdmin(admin),
    ]);
    terminals = terminalRows as TerminalSummary[];

    queryError = firstQueryErrorMessage(
      [meetingErr, attErr],
      'Failed to load safety meetings and attendance'
    );

    if (!queryError) {
      const countsMap = new Map<
        string,
        { assigned: number; acknowledged: number; overdue: number }
      >();
      for (const att of attendanceRows ?? []) {
        const c = countsMap.get(att.meeting_id) ?? {
          assigned: 0,
          acknowledged: 0,
          overdue: 0,
        };
        c.assigned += 1;
        if (att.state === 'acknowledged') c.acknowledged += 1;
        if (att.state === 'overdue') c.overdue += 1;
        countsMap.set(att.meeting_id, c);
      }

      meetings = (meetingRows ?? []).map((m) => ({
        ...m,
        attendanceCounts: countsMap.get(m.id) ?? {
          assigned: 0,
          acknowledged: 0,
          overdue: 0,
        },
      })) as AdminMeetingRow[];
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Safety Meetings &amp; Compliance Rosters
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Schedule in-person or self-paced safety meetings, assign active drivers, track
          acknowledgements, and send compliance reminders.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load safety meetings" message={queryError} />
      ) : (
        <MeetingsManagerClient
          meetings={meetings}
          terminals={terminals}
          isAdmin={session.role === 'admin'}
        />
      )}
    </div>
  );
}
