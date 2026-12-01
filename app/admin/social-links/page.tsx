import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  SocialLinksManagerClient,
  type AdminSocialLinkRow,
} from '@/components/admin/SocialLinksManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminSocialLinksPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let links: AdminSocialLinkRow[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const { data, error } = await admin
      .from('social_links')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) {
      queryError = `Unable to load social and Indeed links: ${error.message}`;
    } else {
      links = (data as AdminSocialLinkRow[] | null) ?? [];
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Social &amp; Indeed Links
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage official HTTPS social profiles and Indeed links. No external profile URL may be
          guessed; links appear publicly only after being marked active, owner-approved, assigned a
          verifier name and timestamp, and passing a health probe.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load social and Indeed links"
          message={queryError}
        />
      ) : (
        <SocialLinksManagerClient links={links} isAdmin={session.role === 'admin'} />
      )}
    </div>
  );
}
