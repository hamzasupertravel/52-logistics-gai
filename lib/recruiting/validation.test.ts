import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPLICATION_FILE_KINDS,
  assertNoProhibitedPayloadKeys,
  EMPTY_APPLICATION_FORM,
  evaluateMissingRequiredDocuments,
  evaluateQualificationFlags,
  FLEX_JOB_SLUG,
  formatApplicationFileKindLabel,
  isValidApplicationStatus,
  resolveUploadMimeType,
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
    assertNoProhibitedPayloadKeys({
      legalName: 'Alex Driver',
      ssn: '123-45-6789',
      dl_number: 'PA123',
      drivers_license_image: 'data:image/png;base64,...',
    }),
    ['ssn', 'dl_number', 'drivers_license_image']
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

test('qualification evaluation flags gaps (including past CDL expiration and 2-in-3/5-in-10 experience rule) for human review without auto-rejecting', () => {
  const fixedNow = new Date('2026-12-01T12:00:00Z');
  const flaggedBothNo = evaluateQualificationFlags(
    {
      ...EMPTY_APPLICATION_FORM,
      authorizedToWork: 'yes',
      cdlStatus: 'permit',
      cdlExpiration: '06/2025',
      tractorTrailer2of3: 'no',
      tractorTrailer5of10: 'no',
      tractorTrailerMonths: '3',
      dotMedicalCardStatus: 'expired',
      endorsements: [],
    },
    fixedNow
  );
  const codes = flaggedBothNo.map((f) => f.code);
  assert.ok(codes.includes('cdl_status_review'));
  assert.ok(codes.includes('cdl_expiration_past'));
  const expFlag = flaggedBothNo.find((f) => f.code === 'experience_requirement_not_met');
  assert.ok(expFlag);
  assert.equal(
    expFlag?.label,
    'Does not meet the 2-in-3 or 5-in-10 tractor-trailer experience rule - human review'
  );
  assert.ok(codes.includes('dot_medical_review'));
  assert.ok(codes.includes('no_doubles_triples_listed'));

  // Does NOT flag experience_requirement_not_met if at least one of 2-in-3 or 5-in-10 is "yes"
  const meets2of3Only = evaluateQualificationFlags(
    {
      ...EMPTY_APPLICATION_FORM,
      authorizedToWork: 'yes',
      cdlStatus: 'active_cdl_a',
      cdlExpiration: '08/2028',
      tractorTrailer2of3: 'yes',
      tractorTrailer5of10: 'no',
      tractorTrailerMonths: '0',
      dotMedicalCardStatus: 'current',
      endorsements: ['Doubles/Triples (T)'],
    },
    fixedNow
  );
  assert.equal(
    meets2of3Only.some((f) => f.code === 'experience_requirement_not_met'),
    false
  );
  assert.equal(
    meets2of3Only.some((f) => f.code === 'cdl_expiration_past'),
    false
  );
});

test('full submit schema requires streetAddress, cdlExpiration, tractorTrailer2of3/5of10, certification, signature, and 21+ confirmation; allows optional howHeard', () => {
  const incomplete = SUBMIT_APPLICATION_SCHEMA.safeParse(EMPTY_APPLICATION_FORM);
  assert.equal(incomplete.success, false);

  const validPayload = {
    ...EMPTY_APPLICATION_FORM,
    jobSlug: 't170-linehaul-sun-thu',
    legalName: 'Jordan Vance',
    email: 'jordan.vance@example.com',
    mobilePhone: '717-555-0142',
    streetAddress: '510 Industrial Dr',
    city: 'Lewisberry',
    state: 'PA',
    zip: '17339',
    preferredContact: 'email' as const,
    age21Confirmed: true,
    howHeard: 'referral' as const,
    howHeardDetail: 'Referred by senior driver',
    authorizedToWork: 'yes' as const,
    cdlStatus: 'active_cdl_a' as const,
    cdlClass: 'Class A' as const,
    cdlState: 'PA',
    cdlExpiration: '08/2028',
    endorsements: ['Doubles/Triples (T)'],
    commercialDrivingYears: '4',
    tractorTrailer2of3: 'yes' as const,
    tractorTrailer5of10: 'no' as const,
    tractorTrailerMonths: '',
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

  // streetAddress is optional on save, required on submit
  const saveWithoutAddress = SAVE_APPLICATION_SCHEMA.safeParse({
    ...EMPTY_APPLICATION_FORM,
    email: 'jordan.vance@example.com',
  });
  assert.equal(saveWithoutAddress.success, true);

  const submitWithoutAddress = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...validPayload,
    streetAddress: '',
  });
  assert.equal(submitWithoutAddress.success, false);

  // Past CDL expiration does NOT block submit (only flags for human review)
  const submitPastCdlExp = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...validPayload,
    cdlExpiration: '01/2020',
  });
  assert.equal(submitPastCdlExp.success, true);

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
    streetAddress: '111 Fulling Mill Rd',
    city: 'Middletown',
    state: 'PA',
    zip: '17057',
    preferredContact: 'text' as const,
    age21Confirmed: true,
    authorizedToWork: 'yes' as const,
    cdlStatus: 'active_cdl_a' as const,
    cdlClass: 'Class A' as const,
    cdlState: 'PA',
    cdlExpiration: '09/2028',
    commercialDrivingYears: '3',
    tractorTrailer2of3: 'yes' as const,
    tractorTrailer5of10: 'yes' as const,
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

test('Step 5 required document rules, HEIC mime fallback, and exact labels', () => {
  assert.ok(APPLICATION_FILE_KINDS.includes('cdl_front'));
  assert.ok(APPLICATION_FILE_KINDS.includes('cdl_back'));
  assert.equal(formatApplicationFileKindLabel('cdl_front'), 'CDL front');
  assert.equal(formatApplicationFileKindLabel('cdl_back'), 'CDL back');
  assert.equal(formatApplicationFileKindLabel('dot_medical_card'), 'DOT medical card');
  assert.equal(formatApplicationFileKindLabel('resume'), 'Resume');

  assert.equal(resolveUploadMimeType({ name: 'cdl.heic', type: '' }), 'image/heic');
  assert.equal(resolveUploadMimeType({ name: 'card.HEIF', type: '' }), 'image/heif');

  const missingAll = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['resume'],
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
  });
  assert.equal(missingAll.ok, false);
  assert.deepEqual(missingAll.missingLabels, ['CDL front', 'CDL back', 'DOT medical card']);

  const partial = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['cdl_front', 'dot_medical_card'],
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
  });
  assert.equal(partial.ok, false);
  assert.deepEqual(partial.missingLabels, ['CDL back']);

  const allPresent = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['cdl_front', 'cdl_back', 'dot_medical_card'],
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
  });
  assert.equal(allPresent.ok, true);

  const disabledSettings = evaluateMissingRequiredDocuments({
    uploadedFileKinds: [],
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
  });
  assert.equal(disabledSettings.ok, true);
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
