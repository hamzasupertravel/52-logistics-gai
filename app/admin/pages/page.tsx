import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  PagesManagerClient,
  type AdminContentBlockRow,
  type AdminPageRow,
} from '@/components/admin/PagesManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminPagesEditorPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let pages: AdminPageRow[] = [];
  let blocks: AdminContentBlockRow[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [pagesRes, blocksRes] = await Promise.all([
      admin
        .from('pages')
        .select('slug, title, meta_description, approval_state, legal_draft_notice, updated_at')
        .order('slug', { ascending: true }),
      admin
        .from('content_blocks')
        .select('id, page_slug, block_key, title, body, approval_state, sort_order, version')
        .order('sort_order', { ascending: true }),
    ]);

    queryError = firstQueryErrorMessage(
      [pagesRes.error, blocksRes.error],
      'Unable to load pages and public copy'
    );
    pages = (pagesRes.data as AdminPageRow[] | null) ?? [];
    blocks = (blocksRes.data as AdminContentBlockRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Pages &amp; Public Copy CMS
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage public page metadata, versioned copy blocks, and legal draft approval states
          (Terminals 170 &amp; 176 only).
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load pages and public copy"
          message={queryError}
        />
      ) : (
        <PagesManagerClient
          pages={pages}
          blocks={blocks}
          canApproveLegal={session.role === 'admin'}
        />
      )}
    </div>
  );
}
