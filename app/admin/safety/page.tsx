import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  SafetyManagerClient,
  type AdminSafetyTopicRow,
} from '@/components/admin/SafetyManagerClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminSafetyPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let topics: AdminSafetyTopicRow[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const { data, error } = await admin
      .from('safety_resources')
      .select('*')
      .order('sort_order', { ascending: true });
    queryError = firstQueryErrorMessage([error], 'Failed to load Safety Center topics');
    if (!queryError) {
      topics = (data as AdminSafetyTopicRow[] | null) ?? [];
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Safety Center Topics
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Review, edit, and approve all 9 Safety Center guidance topics with authoritative source
          citations and driver acknowledgement requirements.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load Safety Center topics" message={queryError} />
      ) : (
        <SafetyManagerClient topics={topics} isAdmin={session.role === 'admin'} />
      )}
    </div>
  );
}
