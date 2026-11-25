import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoProhibitedPayloadKeys,
  EMPTY_APPLICATION_FORM,
  evaluateQualificationFlags,
  sanitizeCsvCell,
  SAVE_APPLICATION_SCHEMA,
  SUBMIT_APPLICATION_SCHEMA,
} from './validation';
import { canTransitionApplicationStatus } from '../domain/rules';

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

test('full submit schema requires certification, signature, and valid Harrisburg/PA contact fields', () => {
  const incomplete = SUBMIT_APPLICATION_SCHEMA.safeParse(EMPTY_APPLICATION_FORM);
  assert.equal(incomplete.success, false);

  const valid = SUBMIT_APPLICATION_SCHEMA.safeParse({
    ...EMPTY_APPLICATION_FORM,
    jobSlug: 'linehaul-urr-sun-thu',
    legalName: 'Jordan Vance',
    email: 'jordan.vance@example.com',
    mobilePhone: '717-555-0142',
    city: 'Harrisburg',
    state: 'PA',
    zip: '17104',
    preferredContact: 'email',
    age18Confirmed: true,
    authorizedToWork: 'yes',
    cdlStatus: 'active_cdl_a',
    cdlClass: 'Class A',
    cdlState: 'PA',
    endorsements: ['Doubles/Triples (T)'],
    commercialDrivingYears: '4',
    tractorTrailerMonths: '48',
    scheduleAvailability: 'Available Sun-Thu 9:30 AM until finished',
    startAvailability: 'two_weeks',
    meetJobFunctions: 'yes',
    dotMedicalCardStatus: 'current',
    dotMedicalExpiration: '08/2027',
    complySafetyAttendanceDrugAlcohol: true,
    currentEmployerName: 'Keystone Freight',
    currentEmployerRole: 'Linehaul Driver',
    currentEmployerStart: '02/2022',
    permissionToContact: 'yes',
    privacyNoticeAcknowledged: true,
    electronicConsentAccepted: true,
    certificationAccepted: true,
    typedSignature: 'Jordan Vance',
  });
  assert.equal(valid.success, true);
});

test('CSV cell sanitizer neutralizes spreadsheet formula injection', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+123456'), `"'+123456"`);
  assert.equal(sanitizeCsvCell('Harrisburg, PA'), `"Harrisburg, PA"`);
});

test('recruiter cannot mark hired or rejected without authorized_management or admin role', () => {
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
    canTransitionApplicationStatus(regularRecruiter, 'screening_complete_management_review', 'hired').allowed,
    false
  );
  assert.equal(
    canTransitionApplicationStatus(
      { ...regularRecruiter, authorizedManagement: true },
      'screening_complete_management_review',
      'hired'
    ).allowed,
    true
  );
});
