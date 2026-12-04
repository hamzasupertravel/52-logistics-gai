import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hasSupabaseConfig } from '@/lib/env';
import {
  type AccountStatus,
  type AppRole,
  isMfaRequiredForRole,
  isProfileActive,
} from '@/lib/domain/rules';

export interface SessionContext {
  configured: boolean;
  userId: string;
  email: string;
  fullName: string;
  preferredName: string;
  role: AppRole;
  accountStatus: AccountStatus;
  authorizedManagement: boolean;
  expiresAt: string | null;
  mfaEnrolled: boolean;
  aal: 'aal1' | 'aal2';
  nextLevel: 'aal1' | 'aal2';
}

export async function getCurrentSessionContext(): Promise<{
  configured: boolean;
  session: SessionContext | null;
  inactiveReason?: 'disabled' | 'expired' | 'missing_profile';
}> {
  if (!hasSupabaseConfig()) {
    return { configured: false, session: null };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { configured: false, session: null };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    const errCode = (userError as { code?: string } | null)?.code || '';
    const errMsg = userError?.message || '';
    if (errCode === 'user_banned' || /banned/i.test(errMsg)) {
      return { configured: true, session: null, inactiveReason: 'disabled' };
    }
    return { configured: true, session: null };
  }

  const bannedUntil = (user as { banned_until?: string | null }).banned_until;
  if (bannedUntil) {
    const bannedTs = Date.parse(bannedUntil);
    if (!Number.isNaN(bannedTs) && bannedTs > Date.now()) {
      return { configured: true, session: null, inactiveReason: 'disabled' };
    }
  }

  interface ProfileRow {
    id: string;
    email: string;
    full_name: string;
    preferred_name: string;
    role: AppRole;
    account_status: AccountStatus;
    authorized_management: boolean;
    expires_at: string | null;
    mfa_enrolled: boolean;
  }

  let profileData: ProfileRow | null = null;

  const { data: ownProfile } = await supabase
    .from('profiles')
    .select('id, email, full_name, preferred_name, role, account_status, authorized_management, expires_at, mfa_enrolled')
    .eq('id', user.id)
    .maybeSingle();

  profileData = (ownProfile as ProfileRow | null) ?? null;

  if (!profileData) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { data: adminProfile } = await admin
        .from('profiles')
        .select('id, email, full_name, preferred_name, role, account_status, authorized_management, expires_at, mfa_enrolled')
        .eq('id', user.id)
        .maybeSingle();
      profileData = (adminProfile as ProfileRow | null) ?? null;
    }
  }

  if (!profileData) {
    return { configured: true, session: null, inactiveReason: 'missing_profile' };
  }

  if (profileData.account_status === 'inactive_disabled') {
    return { configured: true, session: null, inactiveReason: 'disabled' };
  }

  if (
    !isProfileActive({
      role: profileData.role,
      accountStatus: profileData.account_status,
      authorizedManagement: profileData.authorized_management,
      expiresAt: profileData.expires_at,
    })
  ) {
    return { configured: true, session: null, inactiveReason: 'expired' };
  }

  const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const aal = (aalData?.currentLevel === 'aal2' ? 'aal2' : 'aal1') as 'aal1' | 'aal2';
  const nextLevel = (aalData?.nextLevel === 'aal2' ? 'aal2' : 'aal1') as 'aal1' | 'aal2';

  return {
    configured: true,
    session: {
      configured: true,
      userId: profileData.id,
      email: profileData.email,
      fullName: profileData.full_name,
      preferredName: profileData.preferred_name,
      role: profileData.role,
      accountStatus: profileData.account_status,
      authorizedManagement: profileData.authorized_management,
      expiresAt: profileData.expires_at,
      mfaEnrolled: profileData.mfa_enrolled,
      aal,
      nextLevel,
    },
  };
}

export async function requireRole(
  allowedRoles: AppRole[],
  options: { requireMfa?: boolean } = {}
): Promise<SessionContext> {
  const { configured, session, inactiveReason } = await getCurrentSessionContext();

  if (!configured) {
    redirect('/auth?error=unconfigured');
  }

  if (inactiveReason === 'disabled') {
    redirect('/forbidden?reason=disabled');
  }

  if (inactiveReason === 'expired') {
    redirect('/forbidden?reason=expired');
  }

  if (!session) {
    redirect('/auth');
  }

  if (!allowedRoles.includes(session.role)) {
    redirect('/forbidden');
  }

  const mfaNeeded = options.requireMfa ?? isMfaRequiredForRole(session.role);
  if (mfaNeeded && session.aal !== 'aal2') {
    redirect('/auth/mfa');
  }

  return session;
}
