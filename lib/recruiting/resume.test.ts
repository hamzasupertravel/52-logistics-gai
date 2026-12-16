import test from 'node:test';
import assert from 'node:assert/strict';
import { hashToken } from '@/lib/security/tokens';
import { EMPTY_APPLICATION_FORM } from '@/lib/recruiting/validation';
import { loadResumeApplicationByToken, resolveInitialResumeStep } from './resume';

const BASE_STEP1 = {
  ...EMPTY_APPLICATION_FORM,
  jobSlug: 't170-linehaul-sun-thu',
  legalName: 'Jordan Vance',
  email: 'jordan@example.com',
  mobilePhone: '717-555-0142',
  streetAddress: '510 Industrial Dr',
  city: 'Lewisberry',
  state: 'PA',
  zip: '17339',
  age21Confirmed: true,
};

const BASE_STEP2 = {
  ...BASE_STEP1,
  authorizedToWork: 'yes' as const,
  cdlStatus: 'active_cdl_a' as const,
  cdlClass: 'Class A' as const,
  cdlState: 'PA',
  cdlExpiration: '08/2028',
  totalTractorTrailerYears: '5',
  tractorTrailerYearsLast3: '2.5',
  tractorTrailerYearsLast10: '5',
  doublesTriplesYears: '2',
  doublesTriplesEndorsement: 'yes' as const,
};

const BASE_STEP3 = {
  ...BASE_STEP2,
  scheduleAvailability: 'Sun-Thu 9:30 AM until finished',
  startAvailability: 'immediate' as const,
  meetJobFunctions: 'yes' as const,
  dotMedicalCardStatus: 'current' as const,
  dotMedicalExpiration: '08/2027',
  complySafetyAttendanceDrugAlcohol: true,
};

const BASE_STEP4 = {
  ...BASE_STEP3,
  currentEmployerName: 'Keystone Freight',
  currentEmployerRole: 'Linehaul Driver',
  currentEmployerStart: '02/2022',
  permissionToContact: 'yes' as const,
};

test('resolveInitialResumeStep restarts on first incomplete step while preserving entered data and files', () => {
  // Missing resume -> stays on Step 1 even if Step 1 text fields are filled
  assert.equal(resolveInitialResumeStep(BASE_STEP1, []), 1);

  // Step 1 fields missing even if resume exists -> Step 1
  assert.equal(resolveInitialResumeStep({ email: 'jordan@example.com' }, ['resume']), 1);

  // Step 1 + resume complete -> advances to Step 2
  assert.equal(resolveInitialResumeStep(BASE_STEP1, ['resume']), 2);

  // Step 2 complete -> advances to Step 3
  assert.equal(resolveInitialResumeStep(BASE_STEP2, ['resume']), 3);

  // Step 3 complete -> advances to Step 4
  assert.equal(resolveInitialResumeStep(BASE_STEP3, ['resume']), 4);

  // Step 4 complete, CDL/DOT missing -> advances to Step 5
  assert.equal(resolveInitialResumeStep(BASE_STEP4, ['resume', 'cdl_front']), 5);

  // Steps 1-5 complete -> advances to Step 6
  assert.equal(
    resolveInitialResumeStep(BASE_STEP4, ['resume', 'cdl_front', 'cdl_back', 'dot_medical_card']),
    6
  );
});

test('loadResumeApplicationByToken hydrates draft, computes initialStep, and handles revoked/submitted tokens cleanly', async () => {
  const validToken = 'a'.repeat(64);
  const validHash = hashToken(validToken);
  const revokedToken = 'b'.repeat(64);
  const revokedHash = hashToken(revokedToken);
  let lastUsedUpdated = false;

  const mockAdmin = {
    from: (table: string) => {
      if (table === 'resume_tokens') {
        return {
          select: () => ({
            eq: (_col1: string, val1: string) => ({
              eq: () => ({
                maybeSingle: async () => {
                  if (val1 === validHash) {
                    return {
                      data: {
                        id: 'tok-1',
                        application_id: 'app-1',
                        expires_at: '2099-01-01T00:00:00Z',
                        revoked_at: null,
                      },
                      error: null,
                    };
                  }
                  if (val1 === revokedHash) {
                    return {
                      data: {
                        id: 'tok-2',
                        application_id: 'app-1',
                        expires_at: '2099-01-01T00:00:00Z',
                        revoked_at: '2026-12-10T00:00:00Z',
                      },
                      error: null,
                    };
                  }
                  return { data: null, error: null };
                },
              }),
            }),
          }),
          update: () => ({
            eq: async () => {
              lastUsedUpdated = true;
              return { error: null };
            },
          }),
        };
      }
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'app-1',
                  reference_number: '52L-2026-RES1',
                  status: 'incomplete',
                  answers: BASE_STEP2,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'application_files') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  {
                    id: 'file-1',
                    file_kind: 'resume',
                    original_filename: 'resume.pdf',
                    mime_type: 'application/pdf',
                    byte_size: 4096,
                    scan_status: 'verified',
                    uploaded_at: '2026-12-10T00:00:00Z',
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const validRes = await loadResumeApplicationByToken(
    mockAdmin as unknown as Parameters<typeof loadResumeApplicationByToken>[0],
    validToken,
    new Date('2026-12-15T00:00:00Z')
  );
  assert.equal(validRes.ok, true);
  if (validRes.ok) {
    assert.equal(validRes.referenceNumber, '52L-2026-RES1');
    assert.equal(validRes.initialStep, 3);
    assert.equal(validRes.hydratedFiles.length, 1);
    assert.equal(validRes.hydratedData.legalName, 'Jordan Vance');
  }
  assert.equal(lastUsedUpdated, true);

  // Older token revoked via request-resume-link on an incomplete draft -> Invalid or Expired (not "Already Submitted")
  const revokedIncompleteRes = await loadResumeApplicationByToken(
    mockAdmin as unknown as Parameters<typeof loadResumeApplicationByToken>[0],
    revokedToken,
    new Date('2026-12-15T00:00:00Z')
  );
  assert.equal(revokedIncompleteRes.ok, false);
  if (!revokedIncompleteRes.ok) {
    assert.equal(revokedIncompleteRes.errorTitle, 'Resume Link Invalid or Expired');
  }
});
