import { redirect } from 'next/navigation';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getHandbookData } from '@/lib/portal/data';
import { HandbookViewerClient } from '@/components/portal/HandbookViewerClient';

export const dynamic = 'force-dynamic';

export default async function PortalHandbookPage() {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const { currentVersion, allVersions, signedAcknowledgement } = await getHandbookData(session);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          52 Logistics, Inc. · Policy &amp; Electronic Signature
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Driver Handbook
        </h1>
      </div>

      <HandbookViewerClient
        currentVersion={currentVersion}
        signedAcknowledgement={signedAcknowledgement}
        isDriverAccount={session.role === 'driver'}
        defaultSignerName={session.fullName || ''}
      />

      {allVersions.length > 1 && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="text-base font-bold text-[#0E0B1F]">Version History</h2>
          <ul className="mt-3 divide-y divide-[#DDD9CF] text-sm">
            {allVersions.map((ver) => (
              <li key={ver.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-semibold text-[#0E0B1F]">{ver.title}</p>
                  <p className="text-xs text-[#5C586E]">{ver.change_summary}</p>
                </div>
                <span className="font-mono text-xs text-[#5C586E] tabular-nums">
                  v{ver.version_label} · {ver.approval_state}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
