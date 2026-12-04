import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { isStaging } from '@/lib/env';
import {
  UsersManagerClient,
  type AdminUserProfileRow,
  type PendingInvitationRow,
} from '@/components/admin/UsersManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminUsersPage() {
  const session = await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let users: AdminUserProfileRow[] = [];
  let pendingInvites: PendingInvitationRow[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [profRes, inviteRes] = await Promise.all([
      admin
        .from('profiles')
        .select(
          'id, email, full_name, role, account_status, authorized_management, expires_at, mfa_enrolled, last_login_at'
        )
        .order('created_at', { ascending: false }),
      admin
        .from('user_invitations')
        .select('id, email, full_name, target_role, authorized_management, expires_at, created_at')
        .is('consumed_at', null)
        .is('revoked_at', null)
        .order('created_at', { ascending: false }),
    ]);

    queryError = firstQueryErrorMessage(
      [profRes.error, inviteRes.error],
      'Unable to load users and invitations'
    );
    users = (profRes.data as AdminUserProfileRow[] | null) ?? [];
    pendingInvites = (inviteRes.data as PendingInvitationRow[] | null) ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Users, Roles &amp; Expiring Access
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Issue single-use account invitations, manage role assignments and authorized management
          sign-off authority, and enforce temporary developer expiration dates.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load users and invitations"
          message={queryError}
        />
      ) : (
        <UsersManagerClient
          currentUserId={session.userId}
          authorizedManagement={session.authorizedManagement}
          users={users}
          pendingInvites={pendingInvites}
          isStaging={isStaging()}
        />
      )}
    </div>
  );
}
