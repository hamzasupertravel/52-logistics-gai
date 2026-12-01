import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  HandbookManagerClient,
  type AdminHandbookVersionRow,
} from '@/components/admin/HandbookManagerClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminHandbookPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let versions: AdminHandbookVersionRow[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const { data, error } = await admin
      .from('handbook_versions')
      .select('*')
      .order('created_at', { ascending: false });
    queryError = firstQueryErrorMessage([error], 'Failed to load handbook versions');
    if (!queryError) {
      versions = (data as AdminHandbookVersionRow[] | null) ?? [];
    }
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

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load handbook versions" message={queryError} />
      ) : (
        <HandbookManagerClient versions={versions} isAdmin={session.role === 'admin'} />
      )}
    </div>
  );
}
