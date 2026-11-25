import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  HandbookManagerClient,
  type AdminHandbookVersionRow,
} from '@/components/admin/HandbookManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminHandbookPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let versions: AdminHandbookVersionRow[] = [];
  if (admin) {
    const { data } = await admin
      .from('handbook_versions')
      .select('*')
      .order('created_at', { ascending: false });
    versions = (data as AdminHandbookVersionRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Driver Handbook Versions
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Upload official Driver Handbook PDFs or text versions, mark the approved current version,
          and trigger re-acknowledgement notices cleanly.
        </p>
      </div>

      <HandbookManagerClient versions={versions} isAdmin={session.role === 'admin'} />
    </div>
  );
}
