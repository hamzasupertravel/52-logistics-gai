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
  'ready_for_review',
  'ready_to_invite_fadv',
  'fadv_package_prepared',
  'fadv_invitation_sent',
  'candidate_completing_fadv',
  'screening_complete_management_review',
  'ready_for_hiring',
  'hired',
  'incomplete',
  'additional_info_required',
  'rejected',
  'fadv_not_cleared',
  'withdrawn',
  'archived',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  new: 'Application Submitted',
  ready_for_review: 'Recruiter Review',
  ready_to_invite_fadv: 'Qualified for First Advantage',
  fadv_package_prepared: 'First Advantage Document Package Prepared',
  fadv_invitation_sent: 'First Advantage Initiated',
  candidate_completing_fadv: 'First Advantage In Progress',
  screening_complete_management_review: 'First Advantage Completed / FedEx Approval Confirmed',
  ready_for_hiring: 'Ready for Hiring',
  hired: 'Hired / Driver Onboarding',
  incomplete: 'Incomplete Application',
  additional_info_required: 'Additional Information Required',
  rejected: 'Does Not Meet Qualifications',
  fadv_not_cleared: 'First Advantage Not Cleared',
  withdrawn: 'Application Withdrawn',
  archived: 'Archived',
};

export const MANAGEMENT_ONLY_STATUSES = [
  'ready_for_hiring',
  'hired',
  'rejected',
  'fadv_not_cleared',
] as const;

export type ManagementOnlyStatus = (typeof MANAGEMENT_ONLY_STATUSES)[number];

export function isManagementOnlyStatus(status: ApplicationStatus): boolean {
  return (MANAGEMENT_ONLY_STATUSES as readonly string[]).includes(status);
}

export const FADV_PACKAGE_ALLOWED_STATUSES = [
  'ready_to_invite_fadv',
  'fadv_package_prepared',
  'fadv_invitation_sent',
  'candidate_completing_fadv',
  'screening_complete_management_review',
  'ready_for_hiring',
] as const;

export type FadvPackageAllowedStatus = (typeof FADV_PACKAGE_ALLOWED_STATUSES)[number];

export function isStatusAllowedForFadvPackage(status: string): boolean {
  return (FADV_PACKAGE_ALLOWED_STATUSES as readonly string[]).includes(status);
}

export const APPLICATION_STATUS_BADGE_CLASSES: Record<ApplicationStatus, string> = {
  new: 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]',
  ready_for_review: 'border-[#200C78]/40 bg-[#E0E7FF] text-[#200C78]',
  ready_to_invite_fadv: 'border-[#0369A1]/40 bg-[#E0F2FE] text-[#075985]',
  fadv_package_prepared: 'border-[#0284C7]/45 bg-[#E8F4FD] text-[#0369A1]',
  fadv_invitation_sent: 'border-[#0284C7]/40 bg-[#F0F9FF] text-[#0369A1]',
  candidate_completing_fadv: 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]',
  screening_complete_management_review: 'border-[#7C3AED]/40 bg-[#F3E8FF] text-[#5B21B6]',
  ready_for_hiring: 'border-[#047857]/40 bg-[#D1FAE5] text-[#065F46]',
  hired: 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]',
  incomplete: 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]',
  additional_info_required: 'border-[#B34100]/40 bg-[#FFEDD5] text-[#9A3412]',
  rejected: 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#7F1D1D]',
  fadv_not_cleared: 'border-[#DC2626]/40 bg-[#FEE2E2] text-[#991B1B]',
  withdrawn: 'border-[#5C586E]/40 bg-[#E5E7EB] text-[#374151]',
  archived: 'border-[#DDD9CF] bg-[#F3F4F6] text-[#5C586E]',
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
  if (
    fromStatus === 'ready_to_invite_fadv' &&
    toStatus === 'fadv_invitation_sent' &&
    !canMakeHiringDecision(profile, now)
  ) {
    return {
      allowed: false,
      reason:
        'Prepare the First Advantage document package before advancing to First Advantage Initiated, or have authorized management record the transition with a reason.',
    };
  }
  if (isManagementOnlyStatus(toStatus) && !canMakeHiringDecision(profile, now)) {
    return {
      allowed: false,
      reason: 'Only authorized management may record this hiring decision.',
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

export type LinkProbeOutcome = 'ok' | 'blocked' | 'failed';

export function classifyHttpLinkOutcome(status: number): LinkProbeOutcome {
  if (status >= 200 && status < 400) return 'ok';
  if (status === 401 || status === 403 || status === 429) return 'blocked';
  return 'failed';
}
