import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  SocialLinksManagerClient,
  type AdminSocialLinkRow,
} from '@/components/admin/SocialLinksManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminSocialLinksPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let links: AdminSocialLinkRow[] = [];
  if (admin) {
    const { data } = await admin
      .from('social_links')
      .select('*')
      .order('sort_order', { ascending: true });
    links = (data as AdminSocialLinkRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Social &amp; Indeed Links
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage official HTTPS social profiles and Indeed links. Links appear publicly only after
          being marked active, owner-approved, and passing a health probe.
        </p>
      </div>

      <SocialLinksManagerClient links={links} isAdmin={session.role === 'admin'} />
    </div>
  );
}
