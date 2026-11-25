import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  MediaManagerClient,
  type AdminMediaAssetRow,
} from '@/components/admin/MediaManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminMediaPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let assets: AdminMediaAssetRow[] = [];
  if (admin) {
    const { data } = await admin
      .from('media_assets')
      .select('*')
      .order('asset_set', { ascending: true })
      .order('original_filename', { ascending: true });
    assets = (data as AdminMediaAssetRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Media Asset Register &amp; Processing
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Upload verified master images to private storage, inspect SHA-256 checksums and
          dimensions, enforce Set B Harrisburg door-lettering holds, and generate approved WebP
          derivatives.
        </p>
      </div>

      <MediaManagerClient assets={assets} isAdmin={session.role === 'admin'} />
    </div>
  );
}
