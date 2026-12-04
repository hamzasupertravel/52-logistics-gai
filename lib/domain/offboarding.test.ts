import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCloseOffboardingCase,
  DEFAULT_OFFBOARDING_ITEMS,
  isOffboardingItemResolved,
  mapOffboardingCaseRow,
  mapOffboardingItemRow,
  OFFBOARDING_REASON_CATEGORIES,
} from './offboarding';

test('OFFBOARDING_REASON_CATEGORIES lists all 8 required categories', () => {
  assert.deepEqual(
    [...OFFBOARDING_REASON_CATEGORIES],
    [
      'resignation',
      'end_of_contract',
      'performance',
      'safety',
      'security',
      'qualification',
      'administrative',
      'other',
    ]
  );
});

test('DEFAULT_OFFBOARDING_ITEMS includes all 11 standard and downstream account items', () => {
  assert.equal(DEFAULT_OFFBOARDING_ITEMS.length, 11);

  const downstream = DEFAULT_OFFBOARDING_ITEMS.filter(
    (item) => item.item_kind === 'downstream_account'
  ).map((item) => item.label);

  assert.deepEqual(downstream, [
    'Motive account disabled',
    'Whip Around account disabled',
    'MyFleetAI/Linehaul Central account disabled',
    'Trip Buddy/AVR/gate access removed',
  ]);

  const kinds = DEFAULT_OFFBOARDING_ITEMS.map((item) => item.item_kind);
  for (const requiredKind of [
    'company_badge',
    'third_party_credential',
    'keys_access_devices',
    'scanner_phone',
    'documents',
    'vehicle_assignment',
    'other_property',
  ]) {
    assert.ok(kinds.includes(requiredKind as (typeof kinds)[number]), `missing ${requiredKind}`);
  }
});

test('isOffboardingItemResolved and canCloseOffboardingCase require all items non-open', () => {
  assert.equal(isOffboardingItemResolved('open'), false);
  assert.equal(isOffboardingItemResolved('returned'), true);
  assert.equal(isOffboardingItemResolved('revoked'), true);
  assert.equal(isOffboardingItemResolved('not_applicable'), true);

  assert.equal(canCloseOffboardingCase([]), false);
  assert.equal(
    canCloseOffboardingCase([
      { status: 'returned' },
      { status: 'open' },
      { status: 'revoked' },
    ]),
    false
  );
  assert.equal(
    canCloseOffboardingCase([
      { status: 'returned' },
      { status: 'revoked' },
      { status: 'not_applicable' },
    ]),
    true
  );
});

test('row mappers normalize fallback column aliases safely', () => {
  const c = mapOffboardingCaseRow({
    id: 'case-1',
    user_id: 'user-1',
    reason_category: 'security',
    effective_at: '2026-12-01T10:00:00.000Z',
    status: 'open',
    initiated_by: 'admin-1',
  });
  assert.equal(c.started_by, 'admin-1');
  assert.equal(c.reason_category, 'security');

  const item = mapOffboardingItemRow({
    id: 'item-1',
    case_id: 'case-1',
    item_type: 'downstream_account',
    title: 'Motive account disabled',
    status: 'revoked',
    notes: 'Confirmed in admin console',
  });
  assert.equal(item.item_kind, 'downstream_account');
  assert.equal(item.label, 'Motive account disabled');
  assert.equal(item.note, 'Confirmed in admin console');
  assert.equal(item.status, 'revoked');
});
