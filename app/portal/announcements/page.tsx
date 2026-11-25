import { redirect } from 'next/navigation';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getAnnouncementsData } from '@/lib/portal/data';
import { AnnouncementFeedClient } from '@/components/portal/AnnouncementFeedClient';

export const dynamic = 'force-dynamic';

export default async function PortalAnnouncementsPage() {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const announcements = await getAnnouncementsData(session);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          52 Logistics, Inc. · Operations &amp; Terminal Notices
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Announcements &amp; Updates
        </h1>
      </div>

      <AnnouncementFeedClient
        announcements={announcements}
        isDriverAccount={session.role === 'driver'}
        defaultSignerName={session.fullName || ''}
      />
    </div>
  );
}
