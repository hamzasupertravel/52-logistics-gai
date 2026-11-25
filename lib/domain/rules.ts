export type AppRole =
  | 'public'
  | 'applicant'
  | 'recruiter'
  | 'driver'
  | 'content_manager'
  | 'admin'
  | 'temp_developer';

export type AccountStatus = 'invited' | 'active' | 'inactive_disabled';

export const APPLICATION_STATUSES = [
  'new',
  'incomplete',
  'ready_for_review',
  'ready_to_invite_fadv',
  'fadv_invitation_sent',
  'candidate_completing_fadv',
  'screening_complete_management_review',
  'hired',
  'rejected',
  'archived',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  new: 'New',
  incomplete: 'Incomplete',
  ready_for_review: 'Ready for Review',
  ready_to_invite_fadv: 'Ready to Invite to First Advantage',
  fadv_invitation_sent: 'First Advantage Invitation Sent',
  candidate_completing_fadv: 'Candidate Completing First Advantage',
  screening_complete_management_review: 'Screening Complete – Management Review',
  hired: 'Hired',
  rejected: 'Rejected',
  archived: 'Archived',
};

export interface ProfileAccessSubject {
  role: AppRole;
  accountStatus: AccountStatus;
  authorizedManagement: boolean;
  expiresAt: string | null;
}

export const PROHIBITED_APPLICATION_KEYS = [
  'ssn',
  'social_security_number',
  'dob',
  'date_of_birth',
  'drivers_license_number',
  'dl_number',
  'drivers_license_image',
  'mvr_result',
  'clearinghouse_result',
  'drug_test_result',
  'background_check_result',
] as const;

export function isProfileActive(profile: ProfileAccessSubject, now: Date = new Date()): boolean {
  if (profile.accountStatus !== 'active') return false;
  if (profile.expiresAt) {
    const exp = new Date(profile.expiresAt);
    if (Number.isNaN(exp.getTime()) || exp <= now) return false;
  }
  return true;
}

export function isMfaRequiredForRole(role: AppRole): boolean {
  return role === 'admin' || role === 'recruiter';
}

export function getHomeRouteForRole(role: AppRole): string {
  switch (role) {
    case 'admin':
    case 'content_manager':
    case 'temp_developer':
      return '/admin';
    case 'recruiter':
      return '/recruiter';
    case 'driver':
      return '/portal';
    default:
      return '/';
  }
}

export function getHomeLabelForPath(pathname: string): { href: string; label: string } {
  if (pathname.startsWith('/portal')) {
    return { href: '/portal', label: 'Portal Home' };
  }
  if (pathname.startsWith('/recruiter')) {
    return { href: '/recruiter', label: 'Recruiter Dashboard' };
  }
  if (pathname.startsWith('/admin')) {
    return { href: '/admin', label: 'Admin Dashboard' };
  }
  return { href: '/', label: 'Home' };
}

export function canAccessArea(
  profile: ProfileAccessSubject,
  area: 'portal' | 'recruiter' | 'admin',
  now: Date = new Date()
): boolean {
  if (!isProfileActive(profile, now)) return false;

  if (area === 'portal') {
    return profile.role === 'driver' || profile.role === 'admin' || profile.role === 'content_manager';
  }
  if (area === 'recruiter') {
    return profile.role === 'recruiter' || profile.role === 'admin';
  }
  if (area === 'admin') {
    return (
      profile.role === 'admin' ||
      profile.role === 'content_manager' ||
      profile.role === 'temp_developer'
    );
  }
  return false;
}

export function canMakeHiringDecision(profile: ProfileAccessSubject, now: Date = new Date()): boolean {
  if (!isProfileActive(profile, now)) return false;
  return profile.role === 'admin' || profile.authorizedManagement;
}

export function canTransitionApplicationStatus(
  profile: ProfileAccessSubject,
  fromStatus: ApplicationStatus,
  toStatus: ApplicationStatus,
  now: Date = new Date()
): { allowed: boolean; reason?: string } {
  if (!isProfileActive(profile, now)) {
    return { allowed: false, reason: 'Account is inactive or expired.' };
  }
  if (profile.role !== 'recruiter' && profile.role !== 'admin') {
    return { allowed: false, reason: 'Only recruiters or administrators can update application statuses.' };
  }
  if (fromStatus === toStatus) {
    return { allowed: true };
  }
  if ((toStatus === 'hired' || toStatus === 'rejected') && !canMakeHiringDecision(profile, now)) {
    return {
      allowed: false,
      reason: 'Only authorized management may record a Hired or Rejected decision.',
    };
  }
  return { allowed: true };
}

export function containsForbiddenLocation(input: string): boolean {
  if (!input) return false;
  return /\bmetuchen\b/i.test(input) || /fairless\s+hills/i.test(input);
}

export function assertNoForbiddenLocations(input: string, fieldName = 'content'): void {
  if (containsForbiddenLocation(input)) {
    throw new Error(`${fieldName} cannot reference legacy locations (Metuchen or Fairless Hills).`);
  }
}

export function containsProhibitedApplicationKeys(obj: Record<string, unknown>): string[] {
  const found: string[] = [];
  for (const key of Object.keys(obj)) {
    const normalized = key.trim().toLowerCase();
    if ((PROHIBITED_APPLICATION_KEYS as readonly string[]).includes(normalized)) {
      found.push(key);
    }
  }
  return found;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
