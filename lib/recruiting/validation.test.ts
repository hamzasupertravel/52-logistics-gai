import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPLICATION_FILE_KINDS,
  assertNoProhibitedPayloadKeys,
  deriveLegacyExperienceFields,
  EMPTY_APPLICATION_FORM,
  evaluateMissingRequiredDocuments,
  evaluateQualificationFlags,
  EXPERIENCE_NOT_MET_FLAG_LABEL,
  FLEX_JOB_SLUG,
  formatApplicationFileKindLabel,
  formatHowHeardDisplay,
  getResumeUploadValidationError,
  HOW_HEARD_LABELS,
  HOW_HEARD_OPTIONS,
  isReferralHowHeard,
  isValidApplicationStatus,
  LEGACY_HOW_HEARD_OPTIONS,
  MAX_RESUME_FILE_BYTES,
  resolveUploadMimeType,
  RESUME_UPLOAD_MIME_TYPES,
  sanitizeCsvCell,
  SAVE_APPLICATION_SCHEMA,
  shouldShowHowHeardDetail,
  SUBMIT_APPLICATION_SCHEMA,
  toTypedUploadFile,
  type ApplicationFormPayload,
} from './validation';
import { verifyUploadedFileSignature } from './files';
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
      totalTractorTrailerYears: '3',
      tractorTrailerYearsLast3: '1',
      tractorTrailerYearsLast10: '3',
      doublesTriplesYears: '0',
      doublesTriplesEndorsement: 'no',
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
  assert.equal(expFlag?.label, EXPERIENCE_NOT_MET_FLAG_LABEL);
  assert.equal(
    expFlag?.label,
    'Does not meet the minimum tractor-trailer experience (2 years in the last 3, or 5 years in the last 10) — recruiter review'
  );
  assert.ok(codes.includes('dot_medical_review'));
  assert.ok(codes.includes('no_doubles_triples_listed'));

  // Does NOT flag experience_requirement_not_met if at least one of 2-in-3 or 5-in-10 is met
  const meets2of3Only = evaluateQualificationFlags(
    {
      ...EMPTY_APPLICATION_FORM,
      authorizedToWork: 'yes',
      cdlStatus: 'active_cdl_a',
      cdlExpiration: '08/2028',
      totalTractorTrailerYears: '3',
      tractorTrailerYearsLast3: '2',
      tractorTrailerYearsLast10: '3',
      doublesTriplesYears: '1',
      doublesTriplesEndorsement: 'yes',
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
  assert.equal(
    meets2of3Only.some((f) => f.code === 'doubles_triples_endorsement_conflict'),
    false
  );
});

test('full submit schema requires streetAddress, cdlExpiration, numeric experience, endorsement question, certification, signature, and 21+ confirmation; allows optional howHeard', () => {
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
    totalTractorTrailerYears: '4',
    tractorTrailerYearsLast3: '2.5',
    tractorTrailerYearsLast10: '4',
    doublesTriplesYears: '1.5',
    doublesTriplesEndorsement: 'yes' as const,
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

test('Simplified Flex Driver applications require FedEx ID status only and omit terminal/days/hours/schedule requirements', () => {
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
    totalTractorTrailerYears: '3',
    tractorTrailerYearsLast3: '2',
    tractorTrailerYearsLast10: '3',
    doublesTriplesYears: '1',
    doublesTriplesEndorsement: 'no' as const,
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

  // Still requires fedexIdStatus
  const missingFedexStatus = SUBMIT_APPLICATION_SCHEMA.safeParse(baseValid);
  assert.equal(missingFedexStatus.success, false);

  // Simplified Flex succeeds without flexPreferredTerminal, flexDaysAvailable, flexPreferredHours, flexRestrictions, flexNotes, or scheduleAvailability
  const simplifiedFlexPayload = {
    ...baseValid,
    fedexIdStatus: 'none' as const,
  };
  const simplifiedFlex = SUBMIT_APPLICATION_SCHEMA.safeParse(simplifiedFlexPayload);
  assert.equal(simplifiedFlex.success, true);

  // Legacy Flex drafts containing terminal/day preferences also remain valid
  const legacyFlexPayload = {
    ...baseValid,
    flexPreferredTerminal: 'either' as const,
    flexDaysAvailable: ['Saturday', 'Sunday'] as ('Saturday' | 'Sunday')[],
    flexPreferredHours: 'Daytime 6 AM - 4 PM',
    flexRestrictions: 'Primary job Mon-Fri',
    fedexIdStatus: 'none' as const,
  };
  assert.equal(SUBMIT_APPLICATION_SCHEMA.safeParse(legacyFlexPayload).success, true);

  const flagsWithoutFedexId = evaluateQualificationFlags(simplifiedFlexPayload);
  assert.ok(flagsWithoutFedexId.some((f) => f.code === 'flex_requires_fadv_fedex_approval'));

  const flagsWithFedexId = evaluateQualificationFlags({
    ...simplifiedFlexPayload,
    fedexIdStatus: 'active',
    fedexIdNumber: 'FX-904218',
  });
  assert.ok(flagsWithFedexId.some((f) => f.code === 'flex_active_fedex_id'));

  const validFlexWithNumber = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...simplifiedFlexPayload,
    fedexIdStatus: 'active',
    fedexIdNumber: 'FX-904218',
  });
  assert.equal(validFlexWithNumber.success, true);
});

test('HOW_HEARD_OPTIONS preserves exact SRS 4.6 order, legacy schema support, and detail helpers', () => {
  assert.deepEqual(
    [...HOW_HEARD_OPTIONS],
    [
      'indeed',
      'facebook',
      'instagram',
      'google',
      'website',
      'employee_referral',
      'former_employee_referral',
      'other',
    ]
  );
  assert.deepEqual(
    HOW_HEARD_OPTIONS.map((k) => HOW_HEARD_LABELS[k]),
    [
      'Indeed',
      'Facebook',
      'Instagram',
      'Google',
      'Company Website',
      'Current Employee Referral',
      'Former Employee Referral',
      'Other',
    ]
  );

  // Legacy values remain accepted by schema and mapped in labels, but omitted from HOW_HEARD_OPTIONS
  for (const legacy of LEGACY_HOW_HEARD_OPTIONS) {
    assert.equal((HOW_HEARD_OPTIONS as readonly string[]).includes(legacy), false);
    assert.ok(HOW_HEARD_LABELS[legacy]);
    const parsed = SAVE_APPLICATION_SCHEMA.safeParse({
      ...EMPTY_APPLICATION_FORM,
      howHeard: legacy,
    });
    assert.equal(parsed.success, true);
  }

  for (const opt of HOW_HEARD_OPTIONS) {
    const parsed = SAVE_APPLICATION_SCHEMA.safeParse({
      ...EMPTY_APPLICATION_FORM,
      howHeard: opt,
      howHeardDetail: 'Chris Driver',
    });
    assert.equal(parsed.success, true);
  }

  assert.equal(
    SAVE_APPLICATION_SCHEMA.safeParse({
      ...EMPTY_APPLICATION_FORM,
      howHeard: 'other',
      howHeardDetail: 'x'.repeat(121),
    }).success,
    false
  );

  assert.equal(isReferralHowHeard('employee_referral'), true);
  assert.equal(isReferralHowHeard('former_employee_referral'), true);
  assert.equal(isReferralHowHeard('other'), false);
  assert.equal(shouldShowHowHeardDetail('employee_referral'), true);
  assert.equal(shouldShowHowHeardDetail('former_employee_referral'), true);
  assert.equal(shouldShowHowHeardDetail('other'), true);
  assert.equal(shouldShowHowHeardDetail('indeed'), false);
  assert.equal(
    formatHowHeardDisplay('employee_referral', 'Pat Senior'),
    'Current Employee Referral — Referring employee: Pat Senior'
  );
  assert.equal(formatHowHeardDisplay('other', 'Truck stop billboard'), 'Other (Truck stop billboard)');
});

test('app/, components/, and lib/ contain zero occurrences of the retired screening phrase', () => {
  const forbiddenPattern = new RegExp('separate' + '\\s+' + 'screening', 'i');
  const roots = ['app', 'components', 'lib'];
  const matches: string[] = [];

  function scanDir(dirPath: string) {
    if (!fs.existsSync(dirPath)) return;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        scanDir(fullPath);
      } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (forbiddenPattern.test(content)) {
          matches.push(fullPath);
        }
      }
    }
  }

  for (const root of roots) {
    scanDir(path.resolve(process.cwd(), root));
  }
  assert.deepEqual(matches, []);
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
    uploadedFileKinds: [],
  });
  assert.equal(missingAll.ok, false);
  assert.deepEqual(missingAll.missingLabels, [
    'Resume',
    'CDL front',
    'CDL back',
    'DOT medical card',
  ]);

  const missingCdlAndDot = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['resume'],
  });
  assert.equal(missingCdlAndDot.ok, false);
  assert.deepEqual(missingCdlAndDot.missingLabels, ['CDL front', 'CDL back', 'DOT medical card']);

  const partial = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['resume', 'cdl_front', 'dot_medical_card'],
  });
  assert.equal(partial.ok, false);
  assert.deepEqual(partial.missingLabels, ['CDL back']);

  const missingResumeOnly = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['cdl_front', 'cdl_back', 'dot_medical_card'],
  });
  assert.equal(missingResumeOnly.ok, false);
  assert.deepEqual(missingResumeOnly.missingLabels, ['Resume']);

  const allPresent = evaluateMissingRequiredDocuments({
    uploadedFileKinds: ['resume', 'cdl_front', 'cdl_back', 'dot_medical_card'],
  });
  assert.equal(allPresent.ok, true);

  // Legacy upload flags are ignored; missing required documents are never waived
  const ignoredLegacySettings = evaluateMissingRequiredDocuments({
    uploadedFileKinds: [],
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
  });
  assert.equal(ignoredLegacySettings.ok, false);
  assert.deepEqual(ignoredLegacySettings.missingLabels, [
    'Resume',
    'CDL front',
    'CDL back',
    'DOT medical card',
  ]);
});

test('CSV cell sanitizer neutralizes spreadsheet formula injection', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+123456'), `"'+123456"`);
  assert.equal(sanitizeCsvCell('Lewisberry, PA'), `"Lewisberry, PA"`);
});

test('isValidApplicationStatus accepts all 15 SRS v4.6 statuses and rejects unknown values', () => {
  assert.equal(APPLICATION_STATUSES.length, 15);
  assert.equal(isValidApplicationStatus('fadv_package_prepared'), true);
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

test('toTypedUploadFile wraps application/octet-stream HEIC file as image/heic and server rejects disguised .exe', async () => {
  // Minimal MZ/PE header resembling a Windows .exe renamed to IMG_1.HEIC
  const exeBytes = new Uint8Array(128);
  exeBytes.set([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff]);
  // PE signature offset at 0x3c -> 0x40
  exeBytes[0x3c] = 0x40;
  exeBytes.set([0x50, 0x45, 0x00, 0x00], 0x40);

  const browserFile = new File([exeBytes], 'IMG_1.HEIC', { type: 'application/octet-stream' });
  const mimeType = resolveUploadMimeType(browserFile);
  assert.equal(mimeType, 'image/heic');

  const uploadBody = toTypedUploadFile(browserFile, mimeType);
  assert.ok(uploadBody instanceof File);
  assert.equal(uploadBody.name, 'IMG_1.HEIC');
  assert.equal(uploadBody.type, 'image/heic');
  assert.deepEqual(new Uint8Array(await uploadBody.arrayBuffer()), exeBytes);

  const storagePath = 'applications/app-1/fake-exe.heic';
  const deletedPaths: string[] = [];
  const origFetch = globalThis.fetch;
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevPub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://projref.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_1234567890abcdef';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key_1234567890';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();

    if (url.pathname === `/storage/v1/object/applicant-files/${storagePath}` && method === 'GET') {
      return new Response(Buffer.from(exeBytes), {
        status: 200,
        headers: { 'Content-Type': 'image/heic' },
      });
    }
    if (url.pathname === '/storage/v1/object/applicant-files' && method === 'DELETE') {
      const body = init?.body ? (JSON.parse(String(init.body)) as { prefixes?: string[] }) : {};
      if (Array.isArray(body.prefixes)) {
        deletedPaths.push(...body.prefixes);
      }
      return new Response(JSON.stringify([{ name: storagePath }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    const verification = await verifyUploadedFileSignature({
      storagePath,
      declaredMimeType: mimeType,
      fileKind: 'cdl_front',
    });
    assert.equal(verification.ok, false);
    if (!verification.ok) {
      assert.match(verification.error, /signature verification failed/i);
    }
    assert.deepEqual(deletedPaths, [storagePath]);
  } finally {
    globalThis.fetch = origFetch;
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevPub === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevPub;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
  }
});

test('numeric experience validation rules, legacy derivation, min_doubles_triples_years, and endorsement conflict flags', () => {
  const baseValid = {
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
    authorizedToWork: 'yes' as const,
    cdlStatus: 'active_cdl_a' as const,
    cdlClass: 'Class A' as const,
    cdlState: 'PA',
    cdlExpiration: '08/2028',
    endorsements: ['Doubles/Triples (T)'],
    totalTractorTrailerYears: '6.5',
    tractorTrailerYearsLast3: '2.5',
    tractorTrailerYearsLast10: '5.5',
    doublesTriplesYears: '1.5',
    doublesTriplesEndorsement: 'yes' as const,
    scheduleAvailability: 'Sun-Thu',
    startAvailability: 'immediate' as const,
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

  assert.equal(SUBMIT_APPLICATION_SCHEMA.safeParse(baseValid).success, true);

  const invalidCases: Array<[string, Partial<ApplicationFormPayload>]> = [
    ['more than 1 decimal', { totalTractorTrailerYears: '4.25' }],
    ['over 60 years', { totalTractorTrailerYears: '61' }],
    ['last3 over 3', { tractorTrailerYearsLast3: '3.1' }],
    ['last10 over 10', { tractorTrailerYearsLast10: '10.5', totalTractorTrailerYears: '12' }],
    ['last3 exceeds last10', { tractorTrailerYearsLast3: '2.5', tractorTrailerYearsLast10: '2.0' }],
    ['last10 exceeds total', { totalTractorTrailerYears: '4', tractorTrailerYearsLast10: '5' }],
    ['doubles exceeds total', { totalTractorTrailerYears: '2', tractorTrailerYearsLast10: '2', doublesTriplesYears: '2.5' }],
    ['missing doublesTriplesEndorsement', { doublesTriplesEndorsement: '' }],
  ];

  for (const [label, patch] of invalidCases) {
    assert.equal(
      SUBMIT_APPLICATION_SCHEMA.safeParse({ ...baseValid, ...patch }).success,
      false,
      `Expected schema failure for: ${label}`
    );
  }

  // Legacy fields derived from numeric experience
  const derived = deriveLegacyExperienceFields({
    ...baseValid,
    totalTractorTrailerYears: '5.5',
    tractorTrailerYearsLast3: '1.5',
    tractorTrailerYearsLast10: '5',
  });
  assert.equal(derived.tractorTrailer2of3, 'no');
  assert.equal(derived.tractorTrailer5of10, 'yes');
  assert.equal(derived.commercialDrivingYears, '5.5');

  // Meets 5-in-10 even when last 3 < 2 -> NO experience_requirement_not_met flag
  const meets5in10Only = evaluateQualificationFlags(
    {
      ...baseValid,
      tractorTrailerYearsLast3: '1.5',
      tractorTrailerYearsLast10: '5',
    },
    new Date('2026-12-01T12:00:00Z'),
    { minDoublesTriplesYears: 2 }
  );
  assert.equal(
    meets5in10Only.some((f) => f.code === 'experience_requirement_not_met'),
    false
  );
  assert.equal(
    meets5in10Only.some((f) => f.code === 'doubles_triples_experience_below_minimum'),
    true
  );

  // Conflict: doublesTriplesEndorsement = yes but checklist does NOT include Doubles/Triples (T)
  const conflictYesWithoutChecklist = evaluateQualificationFlags({
    ...baseValid,
    doublesTriplesEndorsement: 'yes',
    endorsements: ['Tanker (N)'],
  });
  assert.equal(
    conflictYesWithoutChecklist.some((f) => f.code === 'doubles_triples_endorsement_conflict'),
    true
  );

  // Conflict: doublesTriplesEndorsement = no but checklist DOES include Doubles/Triples (T)
  const conflictNoWithChecklist = evaluateQualificationFlags({
    ...baseValid,
    doublesTriplesEndorsement: 'no',
    endorsements: ['Doubles/Triples (T)'],
  });
  assert.equal(
    conflictNoWithChecklist.some((f) => f.code === 'doubles_triples_endorsement_conflict'),
    true
  );
  assert.equal(
    conflictNoWithChecklist.some((f) => f.code === 'no_doubles_triples_listed'),
    true
  );
});

test('resume upload rules enforce PDF/DOCX only, reject .doc and images, keep 10 MB max, and enforce signature check', async () => {
  assert.deepEqual([...RESUME_UPLOAD_MIME_TYPES], [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ]);
  assert.equal(MAX_RESUME_FILE_BYTES, 10 * 1024 * 1024);

  assert.equal(
    getResumeUploadValidationError({ name: 'resume.pdf', type: 'application/pdf' }),
    null
  );
  assert.equal(
    getResumeUploadValidationError({ name: 'resume.docx', type: '' }),
    null
  );

  const docErr = getResumeUploadValidationError({
    name: 'legacy_resume.doc',
    type: 'application/msword',
  });
  assert.ok(docErr && docErr.includes('Older Word (.doc)'));

  const imgErr = getResumeUploadValidationError({
    name: 'resume_photo.png',
    type: 'image/png',
  });
  assert.ok(imgErr && /PDF or Word \(\.docx\)/i.test(imgErr));

  // Server signature check rejects valid PNG bytes when fileKind === 'resume', rejects >10 MB resume,
  // while allowing PNG bytes for 'cdl_front'
  const pngHeader = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde,
  ]);
  const oversizedPdf = Buffer.alloc(MAX_RESUME_FILE_BYTES + 1, 0x25);
  const storagePath = 'applications/app-1/test.png';
  const oversizedPath = 'applications/app-1/huge.pdf';
  const origFetch = globalThis.fetch;
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevPub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://projref.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_1234567890abcdef';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key_1234567890';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.pathname === `/storage/v1/object/applicant-files/${storagePath}` && method === 'GET') {
      return new Response(Buffer.from(pngHeader), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }
    if (url.pathname === `/storage/v1/object/applicant-files/${oversizedPath}` && method === 'GET') {
      return new Response(oversizedPdf, {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      });
    }
    if (url.pathname === '/storage/v1/object/applicant-files' && method === 'DELETE') {
      return new Response(JSON.stringify([{ name: storagePath }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    const resumePngCheck = await verifyUploadedFileSignature({
      storagePath,
      declaredMimeType: 'application/pdf',
      fileKind: 'resume',
    });
    assert.equal(resumePngCheck.ok, false);
    if (!resumePngCheck.ok) {
      assert.match(resumePngCheck.error, /PDF or Word \(\.docx\)/i);
    }

    const resumeSizeCheck = await verifyUploadedFileSignature({
      storagePath: oversizedPath,
      declaredMimeType: 'application/pdf',
      fileKind: 'resume',
    });
    assert.equal(resumeSizeCheck.ok, false);
    if (!resumeSizeCheck.ok) {
      assert.match(resumeSizeCheck.error, /10 MB/);
    }

    const cdlPngCheck = await verifyUploadedFileSignature({
      storagePath,
      declaredMimeType: 'image/png',
      fileKind: 'cdl_front',
    });
    assert.equal(cdlPngCheck.ok, true);
  } finally {
    globalThis.fetch = origFetch;
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevPub === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevPub;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
  }
});
