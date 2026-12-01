import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessArea,
  canMakeHiringDecision,
  canTransitionApplicationStatus,
  containsForbiddenLocation,
  containsProhibitedApplicationKeys,
  getHomeLabelForPath,
  getHomeRouteForRole,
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

test('hiring decisions require authorized_management or admin', () => {
  const recruiterWithoutDecision = {
    role: 'recruiter' as const,
    accountStatus: 'active' as const,
    authorizedManagement: false,
    expiresAt: null,
  };
  assert.equal(canMakeHiringDecision(recruiterWithoutDecision), false);
  assert.equal(
    canTransitionApplicationStatus(recruiterWithoutDecision, 'screening_complete_management_review', 'hired').allowed,
    false
  );
  assert.equal(
    canTransitionApplicationStatus(recruiterWithoutDecision, 'new', 'ready_for_review').allowed,
    true
  );

  const authorizedRecruiter = { ...recruiterWithoutDecision, authorizedManagement: true };
  assert.equal(
    canTransitionApplicationStatus(authorizedRecruiter, 'screening_complete_management_review', 'hired').allowed,
    true
  );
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
