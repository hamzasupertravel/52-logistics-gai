import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  SystemsManagerClient,
  type AdminSystemResourceRow,
} from '@/components/admin/SystemsManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminSystemsPage() {
  const session = await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let resources: AdminSystemResourceRow[] = [];
  if (admin) {
    const { data } = await admin
      .from('system_resources')
      .select('*')
      .order('sort_order', { ascending: true });
    resources = (data as AdminSystemResourceRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Apps, Systems &amp; Restricted Procedures
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Configure Motive, Whip Around, MyFleetAI, Trip Buddy, FedEx AVR, and Harrisburg Terminal
          Gate Access. Restricted procedures remain invisible to public routes and emails.
        </p>
      </div>

      <SystemsManagerClient resources={resources} isAdmin={session.role === 'admin'} />
    </div>
  );
}
