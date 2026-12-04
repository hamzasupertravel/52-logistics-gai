import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  OffboardingClient,
  type OffboardingCaseDetail,
  type ProfileSummary,
} from '@/components/admin/OffboardingClient';
import {
  mapOffboardingCaseRow,
  mapOffboardingItemRow,
} from '@/lib/domain/offboarding';

export const dynamic = 'force-dynamic';

export default async function AdminOffboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ caseId?: string }>;
}) {
  const session = await requireRole(['admin'], { requireMfa: true });
  if (!session.authorizedManagement) {
    redirect('/forbidden');
  }

  const params = await searchParams;
  const admin = createSupabaseAdminClient();
  let cases: OffboardingCaseDetail[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [casesRes, itemsRes, profilesRes] = await Promise.all([
      admin.from('offboarding_cases').select('*').order('created_at', { ascending: false }),
      admin.from('offboarding_items').select('*'),
      admin.from('profiles').select('id, email, full_name, role'),
    ]);

    queryError = firstQueryErrorMessage(
      [casesRes.error, itemsRes.error, profilesRes.error],
      'Unable to load offboarding cases'
    );

    const profileMap = new Map<string, ProfileSummary>();
    for (const p of (profilesRes.data ?? []) as Array<Record<string, unknown>>) {
      profileMap.set(String(p.id), {
        id: String(p.id),
        email: String(p.email ?? ''),
        full_name: String(p.full_name ?? ''),
        role: String(p.role ?? ''),
      });
    }

    const itemsByCase = new Map<string, OffboardingCaseDetail['items']>();
    (itemsRes.data ?? []).forEach((row, idx) => {
      const mapped = mapOffboardingItemRow(row as Record<string, unknown>, idx);
      const list = itemsByCase.get(mapped.case_id) ?? [];
      list.push({
        ...mapped,
        resolvedByProfile: mapped.resolved_by
          ? profileMap.get(mapped.resolved_by) ?? null
          : null,
      });
      itemsByCase.set(mapped.case_id, list);
    });

    cases = (casesRes.data ?? []).map((row) => {
      const c = mapOffboardingCaseRow(row as Record<string, unknown>);
      const items = (itemsByCase.get(c.id) ?? []).sort((a, b) => a.sort_order - b.sort_order);
      return {
        ...c,
        subject: profileMap.get(c.user_id) ?? null,
        startedByProfile: c.started_by ? profileMap.get(c.started_by) ?? null : null,
        closedByProfile: c.closed_by ? profileMap.get(c.closed_by) ?? null : null,
        items,
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Offboarding &amp; Access Recovery
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Track company property return and downstream account revocation. Open items remain
          escalated until resolved by authorized management; training and audit records are retained.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load offboarding cases" message={queryError} />
      ) : (
        <OffboardingClient
          cases={cases}
          initialCaseId={params.caseId ?? null}
          currentUserId={session.userId}
        />
      )}
    </div>
  );
}
