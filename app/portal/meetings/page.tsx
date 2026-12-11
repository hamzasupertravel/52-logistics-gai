import { requireRole } from '@/lib/auth/guards';
import { getSafetyMeetingsData } from '@/lib/portal/data';
import { MeetingActionClient } from '@/components/portal/MeetingActionClient';
import { ProtectedContent } from '@/components/security/ProtectedContent';

export const dynamic = 'force-dynamic';

export default async function PortalMeetingsPage() {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const { driverRecord, meetings, isRosterManager, rosterDrivers } =
    await getSafetyMeetingsData(session);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          {session.role === 'driver' && driverRecord?.terminalName
            ? driverRecord.terminalName
            : 'All Operating Terminals'}{' '}
          · Scheduled Briefings &amp; Remote Reviews
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Safety Meetings
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[#5C586E]">
          Meeting records keep Viewed, Attended (in-person roster), and Acknowledged (electronic signature) states strictly separate.
        </p>
      </div>

      <ProtectedContent>
        <MeetingActionClient
          meetings={meetings}
          isDriverAccount={session.role === 'driver'}
          isRosterManager={isRosterManager}
          rosterDrivers={rosterDrivers}
          defaultSignerName={session.fullName || ''}
        />
      </ProtectedContent>
    </div>
  );
}
