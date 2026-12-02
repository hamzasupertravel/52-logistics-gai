import { redirect } from 'next/navigation';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { ensureDriverRecord, getSystemResourcesData } from '@/lib/portal/data';
import { getSystemLessonsDirectoryMap } from '@/lib/portal/system-lessons';
import { SystemLinksClient } from '@/components/portal/SystemLinksClient';

export const dynamic = 'force-dynamic';

export default async function PortalSystemsPage() {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const [systems, driverRecord] = await Promise.all([
    getSystemResourcesData(session),
    session.role === 'driver' ? ensureDriverRecord(session) : Promise.resolve(null),
  ]);

  const lessonSummaryBySystemId = await getSystemLessonsDirectoryMap(session, systems);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          {session.role === 'driver' && driverRecord?.terminalName
            ? driverRecord.terminalName
            : 'All Operating Terminals'}{' '}
          · Driver Systems &amp; Tools
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Required Apps &amp; Systems Directory
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[#5C586E]">
          Use only approved official iOS, Android, web, and telephone channels listed below. Items awaiting owner or FedEx confirmation remain marked Pending Approval without unverified links or restricted codes.
        </p>
      </div>

      <SystemLinksClient
        systems={systems}
        lessonSummaryBySystemId={lessonSummaryBySystemId}
        isStaffPreview={session.role === 'admin' || session.role === 'content_manager'}
      />
    </div>
  );
}
