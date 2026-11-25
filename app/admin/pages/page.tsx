import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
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

  if (admin) {
    const [{ data: pageRows }, { data: blockRows }] = await Promise.all([
      admin
        .from('pages')
        .select('slug, title, meta_description, approval_state, legal_draft_notice, updated_at')
        .order('slug', { ascending: true }),
      admin
        .from('content_blocks')
        .select('id, page_slug, block_key, title, body, approval_state, sort_order, version')
        .order('sort_order', { ascending: true }),
    ]);
    pages = (pageRows as AdminPageRow[] | null) ?? [];
    blocks = (blockRows as AdminContentBlockRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Pages &amp; Public Copy CMS
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage public page metadata, versioned copy blocks, and legal draft approval states
          (Harrisburg Terminal 170 only).
        </p>
      </div>

      <PagesManagerClient
        pages={pages}
        blocks={blocks}
        canApproveLegal={session.role === 'admin'}
      />
    </div>
  );
}
