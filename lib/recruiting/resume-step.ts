import {
  EMPTY_APPLICATION_FORM,
  FLEX_JOB_SLUG,
  SUBMIT_APPLICATION_SCHEMA,
  evaluateMissingRequiredDocuments,
  type ApplicationFormPayload,
} from '@/lib/recruiting/validation';

const RESUME_STEP_FIELDS: Record<number, (keyof ApplicationFormPayload)[]> = {
  1: [
    'jobSlug',
    'legalName',
    'email',
    'mobilePhone',
    'streetAddress',
    'city',
    'state',
    'zip',
    'age21Confirmed',
  ],
  2: [
    'authorizedToWork',
    'cdlStatus',
    'cdlClass',
    'cdlState',
    'cdlExpiration',
    'totalTractorTrailerYears',
    'tractorTrailerYearsLast3',
    'tractorTrailerYearsLast10',
    'doublesTriplesYears',
    'doublesTriplesEndorsement',
  ],
  3: [
    'scheduleAvailability',
    'startAvailability',
    'meetJobFunctions',
    'dotMedicalCardStatus',
    'dotMedicalExpiration',
    'complySafetyAttendanceDrugAlcohol',
  ],
  4: ['currentEmployerName', 'currentEmployerRole', 'currentEmployerStart', 'permissionToContact'],
  5: [],
  6: [
    'privacyNoticeAcknowledged',
    'electronicConsentAccepted',
    'certificationAccepted',
    'typedSignature',
  ],
};

/**
 * Determines which wizard step (1..6) a resumed application should start on:
 * the first step with incomplete required fields or missing documents.
 */
export function resolveInitialResumeStep(
  initialData: Partial<ApplicationFormPayload> | null | undefined,
  uploadedFileKinds: readonly string[] = []
): number {
  if (!initialData) return 1;

  const jobSlug = initialData.jobSlug || EMPTY_APPLICATION_FORM.jobSlug || 't170-linehaul-sun-thu';
  const normalized: ApplicationFormPayload = {
    ...EMPTY_APPLICATION_FORM,
    ...initialData,
    jobSlug,
    isFlex: jobSlug === FLEX_JOB_SLUG,
  };

  const parsed = SUBMIT_APPLICATION_SCHEMA.safeParse(normalized);
  const issueKeys = new Set<string>();
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path[0]) {
        issueKeys.add(String(issue.path[0]));
      }
    }
  }

  // Step 1 requires uploaded resume + Step 1 identity/contact fields (plus fedexIdStatus if Flex)
  if (!uploadedFileKinds.includes('resume')) {
    return 1;
  }
  const step1Fields = normalized.isFlex
    ? [...RESUME_STEP_FIELDS[1], 'fedexIdStatus' as keyof ApplicationFormPayload]
    : RESUME_STEP_FIELDS[1];
  if (step1Fields.some((f) => issueKeys.has(f))) {
    return 1;
  }

  // Step 2
  if (RESUME_STEP_FIELDS[2].some((f) => issueKeys.has(f))) {
    return 2;
  }

  // Step 3 (Flex applicants do not fill scheduleAvailability)
  const step3Fields = normalized.isFlex
    ? RESUME_STEP_FIELDS[3].filter((f) => f !== 'scheduleAvailability')
    : RESUME_STEP_FIELDS[3];
  if (step3Fields.some((f) => issueKeys.has(f))) {
    return 3;
  }

  // Step 4
  if (
    RESUME_STEP_FIELDS[4].some((f) => issueKeys.has(f)) ||
    issueKeys.has('additionalEmployers')
  ) {
    return 4;
  }

  // Step 5 (required documents)
  const docCheck = evaluateMissingRequiredDocuments({ uploadedFileKinds });
  if (!docCheck.ok) {
    return 5;
  }

  return 6;
}
