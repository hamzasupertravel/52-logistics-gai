import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_BADGE_CLASSES,
  APPLICATION_STATUS_LABELS,
  MANAGEMENT_ONLY_STATUSES,
  canAccessArea,
  canMakeHiringDecision,
  canTransitionApplicationStatus,
  containsForbiddenLocation,
  containsProhibitedApplicationKeys,
  getHomeLabelForPath,
  getHomeRouteForRole,
  isManagementOnlyStatus,
  isMfaRequiredForRole,
  isProfileActive,
  isSafeExternalUrl,
} from './rules';
import { generateSecureToken, hashToken, verifyTokenHash } from '../security/tokens';

test('inactive or expired profiles are blocked immediately', () => {
  assert.equal(
    isProfileActive({
      role: 'driver',
      accountStatus: 'inactive_disabled',
      authorizedManagement: false,
      expiresAt: null,
    }),
    false
  );

  assert.equal(
    isProfileActive(
      {
        role: 'temp_developer',
        accountStatus: 'active',
        authorizedManagement: false,
        expiresAt: '2026-01-01T00:00:00Z',
      },
      new Date('2026-06-01T00:00:00Z')
    ),
    false
  );
});

test('role isolation enforces permitted areas strictly', () => {
  const driver = {
    role: 'driver' as const,
    accountStatus: 'active' as const,
    authorizedManagement: false,
    expiresAt: null,
  };
  assert.equal(canAccessArea(driver, 'portal'), true);
  assert.equal(canAccessArea(driver, 'recruiter'), false);
  assert.equal(canAccessArea(driver, 'admin'), false);

  const recruiter = {
    role: 'recruiter' as const,
    accountStatus: 'active' as const,
    authorizedManagement: false,
    expiresAt: null,
  };
  assert.equal(canAccessArea(recruiter, 'recruiter'), true);
  assert.equal(canAccessArea(recruiter, 'admin'), false);
  assert.equal(canAccessArea(recruiter, 'portal'), false);
});

test('MFA is mandatory for admins and recruiters', () => {
  assert.equal(isMfaRequiredForRole('admin'), true);
  assert.equal(isMfaRequiredForRole('recruiter'), true);
  assert.equal(isMfaRequiredForRole('driver'), false);
});

test('SRS v4.6 defines all 15 application statuses and exact labels', () => {
  assert.equal(APPLICATION_STATUSES.length, 15);
  assert.deepEqual([...APPLICATION_STATUSES], [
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
  ]);
  assert.deepEqual(APPLICATION_STATUS_LABELS, {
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
  });
  assert.ok(APPLICATION_STATUS_BADGE_CLASSES.fadv_package_prepared.includes('bg-[#E8F4FD]'));
  assert.equal(isManagementOnlyStatus('fadv_package_prepared'), false);
  assert.deepEqual([...MANAGEMENT_ONLY_STATUSES], [
    'ready_for_hiring',
    'hired',
    'rejected',
    'fadv_not_cleared',
  ]);
});

test('management-only hiring decisions and FADV package skip override follow role authorization', () => {
  const recruiterWithoutDecision = {
    role: 'recruiter' as const,
    accountStatus: 'active' as const,
    authorizedManagement: false,
    expiresAt: null,
  };
  assert.equal(canMakeHiringDecision(recruiterWithoutDecision), false);

  for (const status of MANAGEMENT_ONLY_STATUSES) {
    const res = canTransitionApplicationStatus(
      recruiterWithoutDecision,
      'screening_complete_management_review',
      status
    );
    assert.equal(res.allowed, false, `Expected ${status} to be blocked without authorization`);
    assert.equal(res.reason, 'Only authorized management may record this hiring decision.');
  }

  // Standard recruiters cannot jump directly from ready_to_invite_fadv -> fadv_invitation_sent
  const skipBlocked = canTransitionApplicationStatus(
    recruiterWithoutDecision,
    'ready_to_invite_fadv',
    'fadv_invitation_sent'
  );
  assert.equal(skipBlocked.allowed, false);
  assert.match(skipBlocked.reason || '', /Prepare the First Advantage document package/);

  // Standard recruiters CAN move ready_to_invite_fadv -> fadv_package_prepared -> fadv_invitation_sent
  assert.equal(
    canTransitionApplicationStatus(
      recruiterWithoutDecision,
      'ready_to_invite_fadv',
      'fadv_package_prepared'
    ).allowed,
    true
  );
  assert.equal(
    canTransitionApplicationStatus(
      recruiterWithoutDecision,
      'fadv_package_prepared',
      'fadv_invitation_sent'
    ).allowed,
    true
  );

  for (const status of ['ready_for_review', 'additional_info_required', 'withdrawn', 'archived'] as const) {
    assert.equal(
      canTransitionApplicationStatus(recruiterWithoutDecision, 'new', status).allowed,
      true,
      `Expected ${status} to be allowed for standard recruiters`
    );
  }

  const authorizedRecruiter = { ...recruiterWithoutDecision, authorizedManagement: true };
  for (const status of APPLICATION_STATUSES) {
    assert.equal(
      canTransitionApplicationStatus(authorizedRecruiter, 'ready_to_invite_fadv', status).allowed,
      true,
      `Expected ${status} to be allowed for authorized management`
    );
  }

  const adminUser = {
    role: 'admin' as const,
    accountStatus: 'active' as const,
    authorizedManagement: false,
    expiresAt: null,
  };
  for (const status of APPLICATION_STATUSES) {
    assert.equal(
      canTransitionApplicationStatus(adminUser, 'ready_to_invite_fadv', status).allowed,
      true,
      `Expected ${status} to be allowed for admin`
    );
  }
});

test('location integrity rejects Metuchen and Fairless Hills', () => {
  assert.equal(containsForbiddenLocation('Terminal 170 Lewisberry & Terminal 176 Middletown'), false);
  assert.equal(containsForbiddenLocation('Operations in Metuchen, NJ'), true);
  assert.equal(containsForbiddenLocation('Fairless   Hills Yard'), true);
});

test('prohibited sensitive fields are detected on application payloads', () => {
  assert.deepEqual(containsProhibitedApplicationKeys({ legal_name: 'Jane Doe', cdl_class: 'A' }), []);
  assert.deepEqual(containsProhibitedApplicationKeys({ legal_name: 'Jane', ssn: '123', dob: '1990-01-01' }), [
    'ssn',
    'dob',
  ]);
});

test('token generation and verification require >= 32 bytes and match sha256', () => {
  assert.throws(() => generateSecureToken(16));
  const raw = generateSecureToken(32);
  const hashed = hashToken(raw);
  assert.notEqual(raw, hashed);
  assert.equal(verifyTokenHash(raw, hashed), true);
  assert.equal(verifyTokenHash(`${raw}x`, hashed), false);
});

test('external URL guard rejects non-https schemes', () => {
  assert.equal(isSafeExternalUrl('https://apps.apple.com/us/app/motive-driver/id706401738'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('http://example.com'), false);
});

test('global Home control resolves contextually per workspace', () => {
  assert.deepEqual(getHomeLabelForPath('/portal/academy'), { href: '/portal', label: 'Portal Home' });
  assert.deepEqual(getHomeLabelForPath('/recruiter/applications'), {
    href: '/recruiter',
    label: 'Recruiter Dashboard',
  });
  assert.deepEqual(getHomeLabelForPath('/admin/settings'), { href: '/admin', label: 'Admin Dashboard' });
  assert.deepEqual(getHomeLabelForPath('/careers'), { href: '/', label: 'Home' });
  assert.equal(getHomeRouteForRole('driver'), '/portal');
});
