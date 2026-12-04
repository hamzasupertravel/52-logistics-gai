import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRelease,
  GATE_KEY_LABELS,
  GATE_KEYS,
  isAccessRestrictedStatus,
  mapReleaseGateRow,
  orderGateItems,
  REASON_CATEGORIES,
  RELEASE_STATUS_LABELS,
  RELEASE_STATUSES,
  type ReleaseGateKey,
} from './release-gate';

test('GATE_KEYS, statuses, and reason categories match SRS v4.5 section 34.2', () => {
  assert.deepEqual([...GATE_KEYS], [
    'employment_onboarding',
    'driver_qualification',
    'screening_clearance',
    'training',
    'credentials_access',
    'vehicle_systems',
  ]);
  assert.equal(GATE_KEY_LABELS.employment_onboarding, 'Employment/onboarding');
  assert.equal(GATE_KEY_LABELS.driver_qualification, 'Driver qualification');
  assert.equal(GATE_KEY_LABELS.screening_clearance, 'Screening/clearance');
  assert.equal(GATE_KEY_LABELS.training, 'Training');
  assert.equal(GATE_KEY_LABELS.credentials_access, 'Credentials/access');
  assert.equal(GATE_KEY_LABELS.vehicle_systems, 'Vehicle/systems');

  assert.deepEqual([...RELEASE_STATUSES], [
    'not_released',
    'released',
    'restricted',
    'suspended',
    'pending_investigation',
  ]);
  assert.equal(RELEASE_STATUS_LABELS.not_released, 'Not released');
  assert.equal(RELEASE_STATUS_LABELS.released, 'Released to service');
  assert.equal(RELEASE_STATUS_LABELS.restricted, 'Restricted');
  assert.equal(RELEASE_STATUS_LABELS.suspended, 'Suspended');
  assert.equal(RELEASE_STATUS_LABELS.pending_investigation, 'Pending investigation');

  assert.deepEqual([...REASON_CATEGORIES], [
    'qualification',
    'training',
    'clearance',
    'credential',
    'fitness',
    'safety',
    'security',
    'administrative',
    'other',
  ]);
});

test('canRelease returns true only when all six gate keys are verified', () => {
  assert.equal(canRelease([]), false);
  assert.equal(canRelease(null), false);

  const allVerified = GATE_KEYS.map((gate_key) => ({ gate_key, verified: true }));
  assert.equal(canRelease(allVerified), true);

  // Missing one key
  assert.equal(canRelease(allVerified.slice(0, 5)), false);

  // Duplicate key cannot spoof 6 items
  const duplicates = Array.from({ length: 6 }, () => ({
    gate_key: 'training' as ReleaseGateKey,
    verified: true,
  }));
  assert.equal(canRelease(duplicates), false);

  // One unverified gate blocks release
  const oneUnverified = allVerified.map((item) =>
    item.gate_key === 'vehicle_systems' ? { ...item, verified: false } : item
  );
  assert.equal(canRelease(oneUnverified), false);
});

test('isAccessRestrictedStatus returns true only for restricted, suspended, and pending_investigation', () => {
  assert.equal(isAccessRestrictedStatus('restricted'), true);
  assert.equal(isAccessRestrictedStatus('suspended'), true);
  assert.equal(isAccessRestrictedStatus('pending_investigation'), true);

  assert.equal(isAccessRestrictedStatus('not_released'), false);
  assert.equal(isAccessRestrictedStatus('released'), false);
  assert.equal(isAccessRestrictedStatus(null), false);
  assert.equal(isAccessRestrictedStatus(undefined), false);
  assert.equal(isAccessRestrictedStatus(''), false);
});

test('orderGateItems sorts by GATE_KEYS and fills missing keys as unverified', () => {
  const ordered = orderGateItems('drv-1', [
    { driver_id: 'drv-1', gate_key: 'vehicle_systems', verified: true, evidence_reference: 'Unit #1' },
    { driver_id: 'drv-1', gate_key: 'training', verified: false, evidence_reference: '' },
  ]);

  assert.deepEqual(
    ordered.map((i) => i.gate_key),
    [...GATE_KEYS]
  );
  assert.equal(ordered[5].verified, true);
  assert.equal(ordered[5].evidence_reference, 'Unit #1');
  assert.equal(ordered[0].verified, false);
});

test('mapReleaseGateRow reads status and status_reason_category DB columns', () => {
  const mapped = mapReleaseGateRow('drv-1', {
    driver_id: 'drv-1',
    status: 'suspended',
    release_scope: 'Terminal 170',
    limitations: 'None',
    status_reason_category: 'safety',
    released_by: null,
    released_at: null,
    status_changed_by: 'adm-1',
    status_changed_at: '2026-12-04T10:00:00.000Z',
  });
  assert.equal(mapped.release_status, 'suspended');
  assert.equal(mapped.reason_category, 'safety');

  const ignoresLegacyOnly = mapReleaseGateRow('drv-1', {
    driver_id: 'drv-1',
    release_status: 'released',
    reason_category: 'training',
  });
  assert.equal(ignoresLegacyOnly.release_status, 'not_released');
  assert.equal(ignoresLegacyOnly.reason_category, null);
});
