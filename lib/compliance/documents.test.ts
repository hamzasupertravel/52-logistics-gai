import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarDays,
  addCalendarYears,
  diffCalendarDays,
  documentNeedsAction,
  documentState,
  effectiveDocument,
  extractLargestReminderInterval,
  pendingDocument,
  requiredTypesForDriver,
  todayInEastern,
  validateDocumentDates,
  type DocumentRequirementRecord,
  type DocumentTypeRecord,
  type DriverComplianceSubject,
  type DriverDocumentRecord,
} from '@/lib/compliance/documents';

const CDL_TYPE: DocumentTypeRecord = {
  id: '00000000-0000-4000-8000-000000000001',
  key: 'cdl_front',
  name: 'CDL (Front)',
  category: 'cdl',
  description: 'Front of commercial driver license.',
  requires_issue_date: true,
  requires_expiry: true,
  mandatory_qualification: true,
  active: true,
  sort_order: 1,
};

const W4_TYPE: DocumentTypeRecord = {
  id: '00000000-0000-4000-8000-000000000002',
  key: 'w4_form',
  name: 'W-4 Form',
  category: 'employment',
  description: 'Completed W-4 withholding form.',
  requires_issue_date: false,
  requires_expiry: false,
  mandatory_qualification: false,
  active: true,
  sort_order: 2,
};

const FLEX_CERT_TYPE: DocumentTypeRecord = {
  id: '00000000-0000-4000-8000-000000000003',
  key: 'flex_route_cert',
  name: 'Flex Multi-Terminal Ack',
  category: 'certification',
  description: 'Flex driver acknowledgement.',
  requires_issue_date: false,
  requires_expiry: false,
  mandatory_qualification: false,
  active: true,
  sort_order: 3,
};

const INACTIVE_TYPE: DocumentTypeRecord = {
  id: '00000000-0000-4000-8000-000000000004',
  key: 'retired_form',
  name: 'Retired Form',
  category: 'other',
  description: 'No longer used.',
  requires_issue_date: false,
  requires_expiry: false,
  mandatory_qualification: false,
  active: false,
  sort_order: 99,
};

function makeDoc(overrides: Partial<DriverDocumentRecord>): DriverDocumentRecord {
  return {
    id: overrides.id ?? '11111111-1111-4111-8111-111111111111',
    driver_id: overrides.driver_id ?? '22222222-2222-4222-8222-222222222222',
    document_type_id: overrides.document_type_id ?? CDL_TYPE.id,
    version: overrides.version ?? 1,
    status: overrides.status ?? 'pending_review',
    original_filename: overrides.original_filename ?? 'test.pdf',
    mime_type: overrides.mime_type ?? 'application/pdf',
    byte_size: overrides.byte_size ?? 1024,
    issue_date: overrides.issue_date ?? null,
    expiration_date: overrides.expiration_date ?? null,
    uploaded_by: overrides.uploaded_by ?? '22222222-2222-4222-8222-222222222222',
    uploaded_at: overrides.uploaded_at ?? '2026-04-01T12:00:00Z',
    reviewed_by: overrides.reviewed_by ?? null,
    reviewed_at: overrides.reviewed_at ?? null,
    rejection_reason: overrides.rejection_reason ?? null,
  };
}

test('todayInEastern formats the calendar date in America/New_York across UTC midnight', () => {
  // 2026-03-09 03:30 UTC is 2026-03-08 23:30 EDT in New York
  assert.equal(todayInEastern(new Date('2026-03-09T03:30:00Z')), '2026-03-08');
  // 2026-03-09 05:00 UTC is 2026-03-09 01:00 EDT in New York
  assert.equal(todayInEastern(new Date('2026-03-09T05:00:00Z')), '2026-03-09');
  // Standard time (EST = UTC-5): 2026-01-15 04:30 UTC is 2026-01-14 23:30 EST
  assert.equal(todayInEastern(new Date('2026-01-15T04:30:00Z')), '2026-01-14');
});

test('documentState covers all 6 states and exact expiry boundaries', () => {
  const today = '2026-05-01';

  // 1. upload_required when nothing uploaded
  const reqEval = documentState(CDL_TYPE, [], today);
  assert.equal(reqEval.state, 'upload_required');
  assert.equal(reqEval.daysLeft, null);

  // 2. pending_review when only pending uploaded
  const pendDoc = makeDoc({ version: 1, status: 'pending_review', expiration_date: '2027-01-01' });
  const pendEval = documentState(CDL_TYPE, [pendDoc], today);
  assert.equal(pendEval.state, 'pending_review');
  assert.equal(pendEval.effective, null);
  assert.equal(pendEval.pending?.id, pendDoc.id);

  // 3. rejected when newest is rejected and nothing is verified
  const rejDoc = makeDoc({
    id: 'rej-1',
    version: 2,
    status: 'rejected',
    rejection_reason: 'Photo is blurry.',
  });
  const rejEval = documentState(CDL_TYPE, [pendDoc, rejDoc], today);
  assert.equal(rejEval.state, 'rejected');
  assert.equal(rejEval.latest?.rejection_reason, 'Photo is blurry.');

  // 4. verified when expiration > today + 90 days (91 days left)
  const day91 = addCalendarDays(today, 91);
  const ver91 = makeDoc({ id: 'ver-91', version: 1, status: 'verified', expiration_date: day91 });
  const ver91Eval = documentState(CDL_TYPE, [ver91], today);
  assert.equal(ver91Eval.state, 'verified');
  assert.equal(ver91Eval.daysLeft, 91);

  // 5a. expiring boundary: exactly 90 days left
  const day90 = addCalendarDays(today, 90);
  const ver90 = makeDoc({ id: 'ver-90', version: 1, status: 'verified', expiration_date: day90 });
  const ver90Eval = documentState(CDL_TYPE, [ver90], today);
  assert.equal(ver90Eval.state, 'expiring');
  assert.equal(ver90Eval.daysLeft, 90);

  // 5b. expiring boundary: 1 day left
  const tomorrow = addCalendarDays(today, 1);
  const ver1Eval = documentState(
    CDL_TYPE,
    [makeDoc({ status: 'verified', expiration_date: tomorrow })],
    today
  );
  assert.equal(ver1Eval.state, 'expiring');
  assert.equal(ver1Eval.daysLeft, 1);

  // 5c. expiring boundary: today (0 days left)
  const ver0Eval = documentState(
    CDL_TYPE,
    [makeDoc({ status: 'verified', expiration_date: today })],
    today
  );
  assert.equal(ver0Eval.state, 'expiring');
  assert.equal(ver0Eval.daysLeft, 0);

  // 6. expired boundary: yesterday (-1 day left)
  const yesterday = addCalendarDays(today, -1);
  const expEval = documentState(
    CDL_TYPE,
    [makeDoc({ status: 'verified', expiration_date: yesterday })],
    today
  );
  assert.equal(expEval.state, 'expired');
  assert.equal(expEval.daysLeft, -1);

  // Custom largest interval from settings
  const customInterval = extractLargestReminderInterval({ days: [60, 30, 15, 7, 0] });
  assert.equal(customInterval, 60);
  assert.equal(
    documentState(CDL_TYPE, [ver90], today, customInterval).state,
    'verified'
  );
  assert.equal(extractLargestReminderInterval(null), 90);

  // Non-expiring type stays verified
  const w4Eval = documentState(
    W4_TYPE,
    [makeDoc({ document_type_id: W4_TYPE.id, status: 'verified', expiration_date: null })],
    today
  );
  assert.equal(w4Eval.state, 'verified');
  assert.equal(w4Eval.daysLeft, null);
});

test('replacement pending version keeps existing verified document in force', () => {
  const today = '2026-05-01';
  const v1 = makeDoc({
    id: 'doc-v1',
    version: 1,
    status: 'verified',
    expiration_date: addCalendarDays(today, 25),
    uploaded_at: '2025-05-01T12:00:00Z',
  });
  const v2 = makeDoc({
    id: 'doc-v2',
    version: 2,
    status: 'pending_review',
    expiration_date: addCalendarDays(today, 390),
    uploaded_at: '2026-05-01T12:00:00Z',
  });

  assert.equal(effectiveDocument([v1, v2])?.id, 'doc-v1');
  assert.equal(pendingDocument([v1, v2])?.id, 'doc-v2');

  const evalResult = documentState(CDL_TYPE, [v1, v2], today);
  assert.equal(evalResult.state, 'expiring');
  assert.equal(evalResult.daysLeft, 25);
  assert.equal(evalResult.effective?.id, 'doc-v1');
  assert.equal(evalResult.pending?.id, 'doc-v2');

  // Pending replacement clears immediate driver upload prompt
  assert.equal(
    documentNeedsAction({ state: evalResult.state, hasPendingReplacement: true }),
    false
  );
  assert.equal(
    documentNeedsAction({ state: evalResult.state, hasPendingReplacement: false }),
    true
  );

  // Even if replacement v2 is rejected, v1 remains effective until superseded/expired
  const v2Rejected = makeDoc({
    id: 'doc-v2-rej',
    version: 2,
    status: 'rejected',
    rejection_reason: 'Cut off edge',
  });
  const afterRejectEval = documentState(CDL_TYPE, [v1, v2Rejected], today);
  assert.equal(afterRejectEval.effective?.id, 'doc-v1');
  assert.equal(afterRejectEval.state, 'expiring');
});

test('requiredTypesForDriver filters by scope (all, terminal, flex, driver) and active flags', () => {
  const T170 = 'aaaa1170-1111-4111-8111-111111111170';
  const T176 = 'aaaa1176-1111-4111-8111-111111111176';
  const DRIVER_A_ID = '33333333-3333-4333-8333-333333333331';
  const DRIVER_FLEX_ID = '33333333-3333-4333-8333-333333333332';

  const DRIVER_SPECIFIC_TYPE: DocumentTypeRecord = {
    ...W4_TYPE,
    id: '00000000-0000-4000-8000-000000000005',
    key: 'custom_order',
    name: 'Specific Request',
    sort_order: 4,
  };

  const TERMINAL_170_TYPE: DocumentTypeRecord = {
    ...W4_TYPE,
    id: '00000000-0000-4000-8000-000000000006',
    key: 't170_badge',
    name: 'T170 Badge',
    sort_order: 5,
  };

  const types = [CDL_TYPE, W4_TYPE, FLEX_CERT_TYPE, INACTIVE_TYPE, DRIVER_SPECIFIC_TYPE, TERMINAL_170_TYPE];

  const requirements: DocumentRequirementRecord[] = [
    { id: 'r1', document_type_id: CDL_TYPE.id, scope: 'all', terminal_id: null, driver_id: null, active: true },
    { id: 'r2', document_type_id: TERMINAL_170_TYPE.id, scope: 'terminal', terminal_id: T170, driver_id: null, active: true },
    { id: 'r3', document_type_id: FLEX_CERT_TYPE.id, scope: 'flex', terminal_id: null, driver_id: null, active: true },
    { id: 'r4', document_type_id: DRIVER_SPECIFIC_TYPE.id, scope: 'driver', terminal_id: null, driver_id: DRIVER_A_ID, active: true },
    { id: 'r5', document_type_id: W4_TYPE.id, scope: 'all', terminal_id: null, driver_id: null, active: false },
    { id: 'r6', document_type_id: INACTIVE_TYPE.id, scope: 'all', terminal_id: null, driver_id: null, active: true },
  ];

  const driver170: DriverComplianceSubject = {
    id: DRIVER_A_ID,
    terminal_id: T170,
    is_flex: false,
  };
  const driverFlex176: DriverComplianceSubject = {
    id: DRIVER_FLEX_ID,
    terminal_id: T176,
    is_flex: true,
  };

  assert.deepEqual(
    requiredTypesForDriver(requirements, driver170, types).map((t) => t.key),
    ['cdl_front', 'custom_order', 't170_badge']
  );

  assert.deepEqual(
    requiredTypesForDriver(requirements, driverFlex176, types).map((t) => t.key),
    ['cdl_front', 'flex_route_cert']
  );
});

test('validateDocumentDates enforces ISO format, expiry rules, and bounds', () => {
  const today = '2026-05-10';

  // Invalid date format
  const badFmt = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: '05/10/2027',
  });
  assert.equal(badFmt.ok, false);

  // Invalid leap date
  const badCal = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: '2025-02-29',
  });
  assert.equal(badCal.ok, false);

  // Missing required expiration
  const missingExp = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: null,
  });
  assert.equal(missingExp.ok, false);

  // Earlier than today - 30 days rejected; exact today - 30 days accepted
  const tooOldExp = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: addCalendarDays(today, -31),
  });
  assert.equal(tooOldExp.ok, false);
  if (!tooOldExp.ok) {
    assert.match(tooOldExp.error, /30 days ago/);
  }

  const graceEdge = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: addCalendarDays(today, -30),
  });
  assert.equal(graceEdge.ok, true);

  // More than 20 years ahead rejected; exact 20 years accepted
  const tooFar = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: addCalendarDays(addCalendarYears(today, 20), 1),
  });
  assert.equal(tooFar.ok, false);

  const farEdge = validateDocumentDates({
    today,
    requiresExpiry: true,
    expirationDate: addCalendarYears(today, 20),
  });
  assert.equal(farEdge.ok, true);

  // Issue date in the future rejected
  const futureIssue = validateDocumentDates({
    today,
    requiresExpiry: false,
    issueDate: addCalendarDays(today, 1),
    expirationDate: null,
  });
  assert.equal(futureIssue.ok, false);

  // Issue date after expiration date rejected
  const invertedDates = validateDocumentDates({
    today,
    requiresExpiry: true,
    issueDate: addCalendarDays(today, -5),
    expirationDate: addCalendarDays(today, -10),
  });
  assert.equal(invertedDates.ok, false);

  // Valid pair
  assert.equal(diffCalendarDays(today, addCalendarDays(today, 10)), 10);
  const valid = validateDocumentDates({
    today,
    requiresExpiry: true,
    issueDate: '2024-01-15',
    expirationDate: '2028-01-15',
  });
  assert.deepEqual(valid, {
    ok: true,
    issueDate: '2024-01-15',
    expirationDate: '2028-01-15',
  });
});
