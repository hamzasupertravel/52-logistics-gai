import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AppRole } from '@/lib/domain/rules';

export type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export function isMissingColumnError(
  err: { code?: string; message?: string } | null | undefined,
  columnName?: string
): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = err.message ?? '';
  const isColErr =
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('Could not find the') ||
    msg.includes('does not exist');
  if (!isColErr) return false;
  if (!columnName) return true;
  return msg.includes(columnName);
}

export interface DisableUserAccessParams {
  userId: string;
  disabledReason: string;
  nowIso?: string;
  profileUpdates?: {
    role?: AppRole;
    authorized_management?: boolean;
    expires_at?: string | null;
  };
}

export interface DisabledProfileRow {
  id: string;
  email: string;
  full_name: string;
  role: AppRole;
  account_status: string;
  authorized_management: boolean;
  expires_at: string | null;
}

export type DisableUserAccessResult =
  | { ok: true; user: DisabledProfileRow | null }
  | { ok: false; error: string; status: number };

/**
 * Shared portal access removal used by Users, Drivers, and Offboarding.
 * Bans the auth user, marks profiles.account_status = 'inactive_disabled',
 * and disables any matching drivers row without deleting training,
 * acknowledgement, or audit records.
 */
export async function disableUserAccess(
  admin: AdminClient,
  params: DisableUserAccessParams
): Promise<DisableUserAccessResult> {
  const { error: banErr } = await admin.auth.admin.updateUserById(params.userId, {
    ban_duration: '876000h',
  });
  if (banErr) {
    return {
      ok: false,
      error: `Failed to revoke user authentication access: ${banErr.message}`,
      status: 500,
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const profilePatch: Record<string, unknown> = {
    ...(params.profileUpdates ?? {}),
    account_status: 'inactive_disabled',
  };

  const [{ data: updatedProfile, error: profErr }, { error: drvErr }] = await Promise.all([
    admin
      .from('profiles')
      .update(profilePatch)
      .eq('id', params.userId)
      .select('id, email, full_name, role, account_status, authorized_management, expires_at')
      .single(),
    admin
      .from('drivers')
      .update({
        disabled_at: nowIso,
        disabled_reason: params.disabledReason,
      })
      .eq('id', params.userId),
  ]);

  if (profErr || drvErr) {
    return {
      ok: false,
      error: profErr?.message || drvErr?.message || 'Unable to update disabled status.',
      status: 500,
    };
  }

  return {
    ok: true,
    user: (updatedProfile as DisabledProfileRow | null) ?? null,
  };
}

export type OwnerSafeguardResult =
  | { ok: true }
  | { ok: false; error: string; status: number };

/**
 * Prevents an administrator from disabling/demoting themselves and ensures at least
 * one active administrator with authorized_management = true remains enabled.
 */
export async function assertOwnerSafeguards(
  admin: AdminClient,
  params: { targetUserIds: string[]; actorId: string }
): Promise<OwnerSafeguardResult> {
  const uniqueTargetIds = Array.from(new Set(params.targetUserIds));
  if (uniqueTargetIds.includes(params.actorId)) {
    return {
      ok: false,
      error: 'You cannot disable or remove admin access from your own active account.',
      status: 400,
    };
  }

  const { data: activeAuthorizedAdmins, error } = await admin
    .from('profiles')
    .select('id')
    .eq('role', 'admin')
    .eq('account_status', 'active')
    .eq('authorized_management', true);

  if (error) {
    return {
      ok: false,
      error: `Unable to verify administrator safeguards: ${error.message}`,
      status: 500,
    };
  }

  const targetSet = new Set(uniqueTargetIds);
  const remainingAuthorizedAdmins = (activeAuthorizedAdmins ?? []).filter(
    (row) => !targetSet.has(String(row.id))
  );

  if (remainingAuthorizedAdmins.length < 1) {
    return {
      ok: false,
      error:
        'At least one active administrator with Authorized Management sign-off must remain active. Keep or promote another authorized administrator before applying this change.',
      status: 409,
    };
  }

  return { ok: true };
}

