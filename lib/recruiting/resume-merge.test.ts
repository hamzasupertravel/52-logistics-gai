import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_APPLICATION_FORM, type ApplicationFormPayload } from './validation';
import { mergeAutofillSuggestions } from './resume-merge';
import type { ResumeSuggestions } from './resume-extract';

function makeForm(overrides: Partial<ApplicationFormPayload> = {}): ApplicationFormPayload {
  return {
    ...EMPTY_APPLICATION_FORM,
    endorsements: [...EMPTY_APPLICATION_FORM.endorsements],
    additionalEmployers: [...EMPTY_APPLICATION_FORM.additionalEmployers],
    flexDaysAvailable: [...EMPTY_APPLICATION_FORM.flexDaysAvailable],
    ...overrides,
  };
}

test('mergeAutofillSuggestions fills empty fields, treats default PA as fillable when address empty, and puts first employer in currentEmployer', () => {
  const form = makeForm();
  const suggestions: ResumeSuggestions = {
    legalName: { value: 'Jordan Alvarez', confidence: 'high' },
    mobilePhone: { value: '(614) 555-0192', confidence: 'high' },
    streetAddress: { value: '450 Oak Rd', confidence: 'high' },
    city: { value: 'Columbus', confidence: 'high' },
    state: { value: 'OH', confidence: 'high' },
    zip: { value: '43215', confidence: 'high' },
    cdlClass: { value: 'Class A', confidence: 'high' },
    endorsements: { value: ['Doubles/Triples (T)', 'Tanker (N)'], confidence: 'high' },
    totalTractorTrailerYears: { value: '8', confidence: 'high' },
    employers: {
      value: [
        {
          employerName: 'Keystone Freight Lines LLC',
          role: 'Linehaul Driver',
          startDate: '03/2021',
          endDate: '',
          isCurrent: true,
        },
        {
          employerName: 'Susquehanna Transport Co.',
          role: 'Regional Driver',
          startDate: '05/2018',
          endDate: '02/2021',
          isCurrent: false,
        },
      ],
      confidence: 'high',
    },
  };

  const result = mergeAutofillSuggestions(form, suggestions);
  assert.equal(result.form.legalName, 'Jordan Alvarez');
  assert.equal(result.form.mobilePhone, '(614) 555-0192');
  assert.equal(result.form.streetAddress, '450 Oak Rd');
  assert.equal(result.form.city, 'Columbus');
  assert.equal(result.form.state, 'OH');
  assert.equal(result.form.zip, '43215');
  assert.equal(result.form.cdlClass, 'Class A');
  assert.deepEqual(result.form.endorsements, ['Doubles/Triples (T)', 'Tanker (N)']);
  assert.equal(result.form.totalTractorTrailerYears, '8');

  // Doubles/Triples yes/no and experience sub-buckets remain untouched
  assert.equal(result.form.doublesTriplesEndorsement, '');
  assert.equal(result.form.tractorTrailerYearsLast3, '');
  assert.equal(result.form.tractorTrailerYearsLast10, '');
  assert.equal(result.form.doublesTriplesYears, '');

  assert.equal(result.form.currentEmployerName, 'Keystone Freight Lines LLC');
  assert.equal(result.form.currentEmployerRole, 'Linehaul Driver');
  assert.equal(result.form.currentEmployerStart, '03/2021');
  assert.equal(result.form.currentEmployerEnd, '');
  assert.equal(result.form.currentEmployerIsCurrent, true);

  assert.equal(result.form.additionalEmployers.length, 1);
  assert.deepEqual(result.form.additionalEmployers[0], {
    employerName: 'Susquehanna Transport Co.',
    role: 'Regional Driver',
    startDate: '05/2018',
    endDate: '02/2021',
    isCurrent: false,
    commercialRelevant: false,
    reasonForLeaving: '',
  });

  // previousValues stores prior 'PA' state so Undo autofill can restore cleanly
  assert.equal(result.previousValues.state, 'PA');
  assert.equal(result.previousValues.legalName, '');
  assert.ok(result.filledFields.includes('legalName'));
  assert.ok(result.filledFields.includes('state'));
  assert.ok(result.filledFields.includes('currentEmployerName'));
  assert.ok(result.filledFields.includes('additionalEmployers.0.employerName'));
});

test('mergeAutofillSuggestions NEVER overwrites applicant-typed values including non-empty state, endorsements, or currentEmployer', () => {
  const form = makeForm({
    legalName: 'Already Typed Name',
    city: 'Lancaster',
    state: 'PA',
    cdlClass: 'Class B',
    endorsements: ['HazMat (H)'],
    currentEmployerName: 'Existing Employer Corp',
    currentEmployerStart: '01/2022',
    currentEmployerEnd: '',
    currentEmployerIsCurrent: true,
    additionalEmployers: [
      {
        employerName: 'Susquehanna Transport Co.',
        role: 'Manual Role',
        startDate: '05/2018',
        endDate: '02/2021',
        isCurrent: false,
        commercialRelevant: true,
        reasonForLeaving: 'Better schedule',
      },
    ],
  });

  const suggestions: ResumeSuggestions = {
    legalName: { value: 'Different Name From Resume', confidence: 'high' },
    mobilePhone: { value: '(717) 555-0148', confidence: 'high' },
    streetAddress: { value: '123 Main St', confidence: 'high' },
    city: { value: 'Columbus', confidence: 'high' },
    state: { value: 'OH', confidence: 'high' },
    cdlClass: { value: 'Class A', confidence: 'high' },
    endorsements: { value: ['Doubles/Triples (T)'], confidence: 'high' },
    employers: {
      value: [
        {
          employerName: 'Keystone Freight Lines LLC',
          role: 'Linehaul Driver',
          startDate: '03/2021',
          endDate: '',
          isCurrent: true,
        },
        // Duplicate of existing additionalEmployer (same name + dates) -> skipped
        {
          employerName: 'Susquehanna Transport Co.',
          role: 'Different Resume Role',
          startDate: '05/2018',
          endDate: '02/2021',
          isCurrent: false,
        },
        // New unique employer -> appended
        {
          employerName: 'Valley Linehaul Inc.',
          role: 'OTR Driver',
          startDate: '01/2016',
          endDate: '04/2018',
          isCurrent: false,
        },
      ],
      confidence: 'high',
    },
  };

  const result = mergeAutofillSuggestions(form, suggestions);
  assert.equal(result.form.legalName, 'Already Typed Name');
  assert.equal(result.form.city, 'Lancaster');
  // Since city was already entered, PA must NOT be overwritten
  assert.equal(result.form.state, 'PA');
  assert.equal(result.form.cdlClass, 'Class B');
  assert.deepEqual(result.form.endorsements, ['HazMat (H)']);
  // Blank fields still fill
  assert.equal(result.form.mobilePhone, '(717) 555-0148');
  assert.equal(result.form.streetAddress, '123 Main St');
  // Current employer preserved
  assert.equal(result.form.currentEmployerName, 'Existing Employer Corp');
  // Existing additionalEmployer preserved, duplicate skipped, new one appended
  assert.equal(result.form.additionalEmployers.length, 2);
  assert.equal(result.form.additionalEmployers[0].reasonForLeaving, 'Better schedule');
  assert.equal(result.form.additionalEmployers[1].employerName, 'Valley Linehaul Inc.');
});

test('mergeAutofillSuggestions caps additionalEmployers at 5', () => {
  const form = makeForm();
  const suggestions: ResumeSuggestions = {
    employers: {
      value: Array.from({ length: 7 }, (_, i) => ({
        employerName: `Fake Carrier ${i + 1}`,
        role: 'CDL Driver',
        startDate: `01/${2024 - i}`,
        endDate: i === 0 ? '' : `12/${2024 - i}`,
        isCurrent: i === 0,
      })),
      confidence: 'high',
    },
  };

  const result = mergeAutofillSuggestions(form, suggestions);
  assert.equal(result.form.currentEmployerName, 'Fake Carrier 1');
  assert.equal(result.form.additionalEmployers.length, 5);
  assert.equal(result.form.additionalEmployers[4].employerName, 'Fake Carrier 6');
});
