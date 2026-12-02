import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTerminalAssignmentLabels,
  getSelectableTerminals,
  resolveTerminalName,
  shouldShowTerminalMapPin,
  terminalApplies,
} from './terminals';

const T170 = '11111111-1111-4111-8111-111111111170';
const T176 = '11111111-1111-4111-8111-111111111176';

test('terminalApplies: empty, null, or undefined itemTerminalIds applies to all viewers (including unassigned)', () => {
  assert.equal(terminalApplies([], T170), true);
  assert.equal(terminalApplies([], T176), true);
  assert.equal(terminalApplies([], null), true);
  assert.equal(terminalApplies([], undefined), true);
  assert.equal(terminalApplies(null, T170), true);
  assert.equal(terminalApplies(null, null), true);
  assert.equal(terminalApplies(undefined, null), true);
});

test('terminalApplies: terminal-specific item applies only to matching viewer terminal', () => {
  assert.equal(terminalApplies([T170], T170), true);
  assert.equal(terminalApplies([T170], T176), false);
  assert.equal(terminalApplies([T170], null), false);
  assert.equal(terminalApplies([T170], undefined), false);

  assert.equal(terminalApplies([T170, T176], T170), true);
  assert.equal(terminalApplies([T170, T176], T176), true);
  assert.equal(terminalApplies([T170, T176], null), false);
});

test('resolveTerminalName resolves joined terminal name and falls back cleanly without free-text column', () => {
  assert.equal(resolveTerminalName({ name: 'Terminal 170 – Lewisberry, PA' }), 'Terminal 170 – Lewisberry, PA');
  assert.equal(resolveTerminalName([{ name: 'Terminal 176 – Middletown, PA' }]), 'Terminal 176 – Middletown, PA');
  assert.equal(resolveTerminalName(null), 'Terminal not assigned yet');
  assert.equal(resolveTerminalName({ name: '' }), 'Terminal not assigned yet');
});

test('getSelectableTerminals excludes deactivated terminals unless already assigned', () => {
  const terminals = [
    { id: T170, code: '170', name: 'Terminal 170', is_active: true },
    { id: T176, code: '176', name: 'Terminal 176', is_active: false },
  ];
  assert.deepEqual(
    getSelectableTerminals(terminals, []).map((t) => t.id),
    [T170]
  );
  assert.deepEqual(
    getSelectableTerminals(terminals, [T176]).map((t) => t.id),
    [T170, T176]
  );
});

test('shouldShowTerminalMapPin requires both map_pin_enabled and address_verified', () => {
  assert.equal(shouldShowTerminalMapPin({ map_pin_enabled: true, address_verified: true }), true);
  assert.equal(shouldShowTerminalMapPin({ map_pin_enabled: true, address_verified: false }), false);
  assert.equal(shouldShowTerminalMapPin({ map_pin_enabled: false, address_verified: true }), false);
  assert.equal(shouldShowTerminalMapPin({ map_pin_enabled: false, address_verified: false }), false);
});

test('formatTerminalAssignmentLabels formats All terminals and terminal chips', () => {
  const terminals = [
    { id: T170, code: '170', name: 'Terminal 170 – Lewisberry, PA', is_active: true },
    { id: T176, code: '176', name: 'Terminal 176 – Middletown, PA', is_active: false },
  ];
  assert.deepEqual(formatTerminalAssignmentLabels([], terminals), [
    { id: null, label: 'All terminals', inactive: false },
  ]);
  assert.deepEqual(formatTerminalAssignmentLabels([T170, T176], terminals), [
    { id: T170, label: 'Terminal 170', inactive: false },
    { id: T176, label: 'Terminal 176', inactive: true },
  ]);
});
