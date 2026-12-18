import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { getAdminDriverDocumentHistory } from '@/lib/compliance/documents-server';
import { DriverDocumentHistoryClient } from '@/components/admin/DriverDocumentHistoryClient';

export const dynamic = 'force-dynamic';

export default async function AdminDriverDocumentHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireRole(['admin'], { requireMfa: true });
  const { id } = await params;

  if (!z.string().uuid().safeParse(id).success) {
    notFound();
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return (
      <div className="space-y-6">
        <DatabaseQueryErrorAlert
          title="Unable to load driver documents"
          message={MISSING_SUPABASE_SECRET_ERROR}
        />
      </div>
    );
  }

  const data = await getAdminDriverDocumentHistory(admin, id);
  if (!data) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Link
              href="/admin/drivers"
              className="inline-flex items-center gap-1 font-semibold text-[#200C78] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Drivers</span>
            </Link>
            <span className="text-[#DDD9CF]">|</span>
            <Link
              href={`/admin/driver-documents?tab=all&driverId=${data.driver.id}`}
              className="font-semibold text-[#5C586E] hover:text-[#200C78] hover:underline"
            >
              Open in Driver Documents
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
              {data.driver.name} — Documents
            </h1>
            {data.driver.isFlex && (
              <span className="border border-[#200C78]/30 bg-[#200C78]/10 px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#200C78]">
                Flex
              </span>
            )}
          </div>
          <p className="text-sm text-[#5C586E]">
            {data.driver.email}
            {data.driver.employeeCode ? ` · #${data.driver.employeeCode}` : ''} ·{' '}
            {data.driver.terminalName}
          </p>
        </div>
      </div>

      <DriverDocumentHistoryClient
        items={data.items}
        history={data.history}
        authorizedManagement={session.authorizedManagement && session.accountStatus === 'active'}
        currentUserId={session.userId}
      />
    </div>
  );
}
