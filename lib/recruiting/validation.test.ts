import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoProhibitedPayloadKeys,
  EMPTY_APPLICATION_FORM,
  evaluateQualificationFlags,
  FLEX_JOB_SLUG,
  isValidApplicationStatus,
  sanitizeCsvCell,
  SAVE_APPLICATION_SCHEMA,
  SUBMIT_APPLICATION_SCHEMA,
} from './validation';
import {
  APPLICATION_STATUSES,
  MANAGEMENT_ONLY_STATUSES,
  canTransitionApplicationStatus,
} from '../domain/rules';

test('prohibited identity and screening fields are rejected from application payloads', () => {
  assert.deepEqual(
    assertNoProhibitedPayloadKeys({ legalName: 'Alex Driver', ssn: '123-45-6789', dl_number: 'PA123' }),
    ['ssn', 'dl_number']
  );
  assert.deepEqual(
    assertNoProhibitedPayloadKeys({ ...EMPTY_APPLICATION_FORM }),
    []
  );
});

test('strict Zod schema rejects unknown prohibited fields cleanly', () => {
  const res = SAVE_APPLICATION_SCHEMA.safeParse({
    ...EMPTY_APPLICATION_FORM,
    email: 'driver@example.com',
    dob: '1990-01-01',
  });
  assert.equal(res.success, false);
});

test('qualification evaluation flags gaps for human review without auto-rejecting', () => {
  const flags = evaluateQualificationFlags({
    ...EMPTY_APPLICATION_FORM,
    authorizedToWork: 'yes',
    cdlStatus: 'permit',
    tractorTrailerMonths: '3',
    dotMedicalCardStatus: 'expired',
    endorsements: [],
  });
  const codes = flags.map((f) => f.code);
  assert.ok(codes.includes('cdl_status_review'));
  assert.ok(codes.includes('tractor_trailer_experience_under_12m'));
  assert.ok(codes.includes('dot_medical_review'));
  assert.ok(codes.includes('no_doubles_triples_listed'));
});

test('full submit schema requires certification, signature, 21+ confirmation, and valid PA contact fields', () => {
  const incomplete = SUBMIT_APPLICATION_SCHEMA.safeParse(EMPTY_APPLICATION_FORM);
  assert.equal(incomplete.success, false);

  const validPayload = {
    ...EMPTY_APPLICATION_FORM,
    jobSlug: 't170-linehaul-sun-thu',
    legalName: 'Jordan Vance',
    email: 'jordan.vance@example.com',
    mobilePhone: '717-555-0142',
    city: 'Lewisberry',
    state: 'PA',
    zip: '17339',
    preferredContact: 'email' as const,
    age21Confirmed: true,
    authorizedToWork: 'yes' as const,
    cdlStatus: 'active_cdl_a' as const,
    cdlClass: 'Class A' as const,
    cdlState: 'PA',
    endorsements: ['Doubles/Triples (T)'],
    commercialDrivingYears: '4',
    tractorTrailerMonths: '48',
    scheduleAvailability: 'Available Sun-Thu 9:30 AM until finished',
    startAvailability: 'two_weeks' as const,
    meetJobFunctions: 'yes' as const,
    dotMedicalCardStatus: 'current' as const,
    dotMedicalExpiration: '08/2027',
    complySafetyAttendanceDrugAlcohol: true,
    currentEmployerName: 'Keystone Freight',
    currentEmployerRole: 'Linehaul Driver',
    currentEmployerStart: '02/2022',
    permissionToContact: 'yes' as const,
    privacyNoticeAcknowledged: true,
    electronicConsentAccepted: true,
    certificationAccepted: true,
    typedSignature: 'Jordan Vance',
  };
  const valid = SUBMIT_APPLICATION_SCHEMA.safeParse(validPayload);
  assert.equal(valid.success, true);

  const underage = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...validPayload,
    age21Confirmed: false,
  });
  assert.equal(underage.success, false);
  if (!underage.success) {
    assert.ok(
      underage.error.issues.some(
        (i) => i.path[0] === 'age21Confirmed' && i.message.includes('21')
      )
    );
  }

  const withLegacyField = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...validPayload,
    age18Confirmed: true,
  });
  assert.equal(withLegacyField.success, true);

  // Client isFlex: true on a scheduled job must still enforce scheduleAvailability
  const spoofedFlex = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...validPayload,
    isFlex: true,
    scheduleAvailability: '',
    flexPreferredTerminal: '170',
    flexDaysAvailable: ['Monday'],
    fedexIdStatus: 'active',
  });
  assert.equal(spoofedFlex.success, false);
});

test('Flex Driver applications require terminal preference, days Sunday-Saturday, and FedEx ID status', () => {
  const baseValid = {
    ...EMPTY_APPLICATION_FORM,
    jobSlug: FLEX_JOB_SLUG,
    isFlex: true,
    legalName: 'Casey Morgan',
    email: 'casey.morgan@example.com',
    mobilePhone: '717-555-0199',
    city: 'Middletown',
    state: 'PA',
    zip: '17057',
    preferredContact: 'text' as const,
    age21Confirmed: true,
    authorizedToWork: 'yes' as const,
    cdlStatus: 'active_cdl_a' as const,
    cdlClass: 'Class A' as const,
    cdlState: 'PA',
    commercialDrivingYears: '3',
    tractorTrailerMonths: '36',
    startAvailability: 'immediate' as const,
    meetJobFunctions: 'yes' as const,
    dotMedicalCardStatus: 'current' as const,
    dotMedicalExpiration: '11/2027',
    complySafetyAttendanceDrugAlcohol: true,
    currentEmployerName: 'Regional Express',
    currentEmployerRole: 'CDL Driver',
    currentEmployerStart: '05/2023',
    permissionToContact: 'after_offer' as const,
    privacyNoticeAcknowledged: true,
    electronicConsentAccepted: true,
    certificationAccepted: true,
    typedSignature: 'Casey Morgan',
  };

  const missingFlexFields = SUBMIT_APPLICATION_SCHEMA.safeParse(baseValid);
  assert.equal(missingFlexFields.success, false);

  const validFlexPayload = {
    ...baseValid,
    flexPreferredTerminal: 'either' as const,
    flexDaysAvailable: ['Saturday', 'Sunday'] as ('Saturday' | 'Sunday')[],
    flexPreferredHours: 'Daytime 6 AM - 4 PM',
    flexRestrictions: 'Primary job Mon-Fri',
    fedexIdStatus: 'none' as const,
  };
  const validFlex = SUBMIT_APPLICATION_SCHEMA.safeParse(validFlexPayload);
  assert.equal(validFlex.success, true);

  const flagsWithoutFedexId = evaluateQualificationFlags(validFlexPayload);
  assert.ok(flagsWithoutFedexId.some((f) => f.code === 'flex_requires_fadv_fedex_approval'));

  const flagsWithFedexId = evaluateQualificationFlags({
    ...validFlexPayload,
    fedexIdStatus: 'active',
    fedexIdNumber: 'FX-904218',
  });
  assert.ok(flagsWithFedexId.some((f) => f.code === 'flex_active_fedex_id'));

  const validFlexWithNumber = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...validFlexPayload,
    fedexIdStatus: 'active',
    fedexIdNumber: 'FX-904218',
  });
  assert.equal(validFlexWithNumber.success, true);
});

test('CSV cell sanitizer neutralizes spreadsheet formula injection', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+123456'), `"'+123456"`);
  assert.equal(sanitizeCsvCell('Lewisberry, PA'), `"Lewisberry, PA"`);
});

test('isValidApplicationStatus accepts all 14 SRS v4.5 statuses and rejects unknown values', () => {
  assert.equal(APPLICATION_STATUSES.length, 14);
  for (const status of APPLICATION_STATUSES) {
    assert.equal(isValidApplicationStatus(status), true);
  }
  assert.equal(isValidApplicationStatus('unknown_status'), false);
  assert.equal(isValidApplicationStatus(''), false);
});

test('recruiter cannot set management-only statuses without authorized_management or admin role, but can set withdrawn or archived', () => {
  const regularRecruiter = {
    role: 'recruiter' as const,
    accountStatus: 'active' as const,
    authorizedManagement: false,
    expiresAt: null,
  };
  assert.equal(
    canTransitionApplicationStatus(regularRecruiter, 'ready_for_review', 'ready_to_invite_fadv').allowed,
    true
  );
  assert.equal(
    canTransitionApplicationStatus(regularRecruiter, 'ready_for_review', 'additional_info_required').allowed,
    true
  );
  assert.equal(
    canTransitionApplicationStatus(regularRecruiter, 'ready_for_review', 'withdrawn').allowed,
    true
  );
  assert.equal(
    canTransitionApplicationStatus(regularRecruiter, 'ready_for_review', 'archived').allowed,
    true
  );

  for (const lockedStatus of MANAGEMENT_ONLY_STATUSES) {
    const blocked = canTransitionApplicationStatus(
      regularRecruiter,
      'screening_complete_management_review',
      lockedStatus
    );
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'Only authorized management may record this hiring decision.');

    assert.equal(
      canTransitionApplicationStatus(
        { ...regularRecruiter, authorizedManagement: true },
        'screening_complete_management_review',
        lockedStatus
      ).allowed,
      true
    );
  }
});
