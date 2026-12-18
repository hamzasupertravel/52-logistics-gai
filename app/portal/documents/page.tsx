import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { getDriverDocumentsOverview } from '@/lib/compliance/documents-server';
import { MyDocumentsClient } from '@/components/portal/MyDocumentsClient';

export const dynamic = 'force-dynamic';

export default async function PortalDocumentsPage() {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const admin = createSupabaseAdminClient();
  const isStaffPreview = session.role !== 'driver';
  const driverRecord = session.role === 'driver' ? await ensureDriverRecord(session) : null;

  const overview = admin
    ? await getDriverDocumentsOverview(
        admin,
        driverRecord
          ? {
              id: driverRecord.id,
              terminal_id: driverRecord.terminal_id,
              is_flex: driverRecord.is_flex,
            }
          : null
      )
    : {
        today: '',
        largestIntervalDays: 90,
        actionNeededCount: 0,
        items: [],
      };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          {session.role === 'driver' && driverRecord?.terminalName
            ? driverRecord.terminalName
            : 'All Operating Terminals'}{' '}
          · Qualification &amp; Compliance Records
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          My Documents
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[#5C586E]">
          Upload and manage your required driver documents. New uploads are reviewed by
          management before taking effect.
        </p>
      </div>

      <MyDocumentsClient
        initialItems={overview.items}
        today={overview.today}
        isStaffPreview={isStaffPreview}
      />
    </div>
  );
}
