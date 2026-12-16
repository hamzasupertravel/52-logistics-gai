import { z } from 'zod';
import {
  APPLICATION_STATUSES,
  containsProhibitedApplicationKeys,
  type ApplicationStatus,
} from '@/lib/domain/rules';

export const PREFERRED_CONTACTS = ['email', 'phone', 'text'] as const;
export const CDL_STATUSES = [
  'active_cdl_a',
  'active_cdl_b',
  'permit',
  'in_progress',
  'none',
] as const;
export const CDL_CLASSES = ['Class A', 'Class B', 'Class C', 'None'] as const;
export const START_AVAILABILITY = ['immediate', 'two_weeks', 'flexible_date'] as const;
export const ACCOMMODATION_OPTIONS = ['yes', 'no', 'discuss'] as const;
export const DOT_MEDICAL_STATUSES = ['current', 'expiring_soon', 'expired', 'none'] as const;
export const CONTACT_EMPLOYER_OPTIONS = ['yes', 'no', 'after_offer'] as const;

export const FLEX_JOB_SLUG = 'flex-driver-program';
export const FLEX_TERMINAL_PREFERENCES = ['170', '176', 'either'] as const;
export const FLEX_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
export const FEDEX_ID_STATUSES = ['active', 'expired_or_former', 'none', 'unsure'] as const;

export const ALLOWED_ENDORSEMENTS = [
  'Doubles/Triples (T)',
  'Tanker (N)',
  'HazMat (H)',
  'Passenger (P)',
  'School Bus (S)',
] as const;

export const HOW_HEARD_OPTIONS = [
  'indeed',
  'facebook',
  'instagram',
  'google',
  'website',
  'employee_referral',
  'former_employee_referral',
  'other',
] as const;

export const LEGACY_HOW_HEARD_OPTIONS = [
  'social_media',
  'referral',
  'job_fair',
] as const;

export const ALL_HOW_HEARD_OPTIONS = [
  ...HOW_HEARD_OPTIONS,
  ...LEGACY_HOW_HEARD_OPTIONS,
] as const;

export type HowHeardOption = (typeof HOW_HEARD_OPTIONS)[number];
export type AllHowHeardOption = (typeof ALL_HOW_HEARD_OPTIONS)[number];

export const HOW_HEARD_LABELS: Record<AllHowHeardOption, string> = {
  indeed: 'Indeed',
  facebook: 'Facebook',
  instagram: 'Instagram',
  google: 'Google',
  website: 'Company Website',
  employee_referral: 'Current Employee Referral',
  former_employee_referral: 'Former Employee Referral',
  other: 'Other',
  social_media: 'Social Media',
  referral: 'Employee / Driver Referral',
  job_fair: 'Job Fair / Recruiting Event',
};

export function isReferralHowHeard(value: string): boolean {
  return value === 'employee_referral' || value === 'former_employee_referral';
}

export function shouldShowHowHeardDetail(value: string): boolean {
  return isReferralHowHeard(value) || value === 'other';
}

export function formatHowHeardDisplay(howHeard: unknown, howHeardDetail?: unknown): string {
  const raw = typeof howHeard === 'string' ? howHeard.trim() : '';
  const detail = typeof howHeardDetail === 'string' ? howHeardDetail.trim() : '';
  if (!raw) {
    return detail || 'Not specified';
  }
  const label = (HOW_HEARD_LABELS as Record<string, string>)[raw] ?? raw;
  if (!detail) return label;
  if (isReferralHowHeard(raw)) {
    return `${label} — Referring employee: ${detail}`;
  }
  return `${label} (${detail})`;
}

export const APPLICATION_FILE_KINDS = [
  'cdl_front',
  'cdl_back',
  'dot_medical_card',
  'resume',
  'docusign_supporting',
] as const;

export type ApplicationFileKind = (typeof APPLICATION_FILE_KINDS)[number];

export const APPLICANT_UPLOADABLE_FILE_KINDS = [
  'cdl_front',
  'cdl_back',
  'dot_medical_card',
  'resume',
] as const;

export type ApplicantUploadableFileKind = (typeof APPLICANT_UPLOADABLE_FILE_KINDS)[number];

export const APPLICATION_FILE_KIND_LABELS: Record<ApplicationFileKind, string> = {
  cdl_front: 'CDL front',
  cdl_back: 'CDL back',
  dot_medical_card: 'DOT medical card',
  resume: 'Resume',
  docusign_supporting: 'Supporting document',
};

export function formatApplicationFileKindLabel(fileKind: string): string {
  return (APPLICATION_FILE_KIND_LABELS as Record<string, string>)[fileKind] ?? fileKind;
}

export const ADDITIONAL_EMPLOYER_SCHEMA = z
  .object({
    employerName: z.string().trim().min(1, 'Employer name is required.').max(120),
    role: z.string().trim().min(1, 'Role is required.').max(120),
    startDate: z.string().trim().min(1, 'Start date is required.').max(40),
    endDate: z.string().trim().max(40).default(''),
    isCurrent: z.boolean().default(false),
    commercialRelevant: z.boolean().default(false),
    reasonForLeaving: z.string().trim().max(300).default(''),
  })
  .strict();

export const BASE_APPLICATION_ANSWERS_SCHEMA = z
  .object({
    // Step 1: Position and identity
    jobSlug: z.string().trim().min(1, 'Select an opening.').max(80),
    legalName: z.string().trim().max(140).default(''),
    preferredName: z.string().trim().max(80).default(''),
    email: z.string().trim().max(160).default(''),
    mobilePhone: z.string().trim().max(30).default(''),
    streetAddress: z.string().trim().max(160).default(''),
    city: z.string().trim().max(80).default(''),
    state: z.string().trim().max(2).default('PA'),
    zip: z.string().trim().max(12).default(''),
    preferredContact: z.enum(PREFERRED_CONTACTS).default('email'),
    age21Confirmed: z.boolean().default(false),
    age18Confirmed: z.boolean().optional(),
    howHeard: z.enum([...ALL_HOW_HEARD_OPTIONS, '']).default(''),
    howHeardDetail: z.string().trim().max(120).default(''),

    // Step 2: Eligibility and CDL
    authorizedToWork: z.enum(['yes', 'no', '']).default(''),
    cdlStatus: z.enum([...CDL_STATUSES, '']).default(''),
    cdlClass: z.enum([...CDL_CLASSES, '']).default(''),
    cdlState: z.string().trim().max(2).default(''),
    cdlExpiration: z.string().trim().max(20).default(''),
    endorsements: z.array(z.string().trim().max(40)).max(8).default([]),
    totalTractorTrailerYears: z.string().trim().max(30).default(''),
    tractorTrailerYearsLast3: z.string().trim().max(30).default(''),
    tractorTrailerYearsLast10: z.string().trim().max(30).default(''),
    doublesTriplesYears: z.string().trim().max(30).default(''),
    doublesTriplesEndorsement: z.enum(['yes', 'no', '']).default(''),
    commercialDrivingYears: z.string().trim().max(30).default(''),
    tractorTrailer2of3: z.enum(['yes', 'no', '']).default(''),
    tractorTrailer5of10: z.enum(['yes', 'no', '']).default(''),
    tractorTrailerMonths: z.string().trim().max(30).default(''),
    linehaulPdExperience: z.string().trim().max(1000).default(''),

    // Step 1/Flex selection
    isFlex: z.boolean().default(false),
    flexPreferredTerminal: z.string().trim().max(40).default(''),
    flexDaysAvailable: z.array(z.enum(FLEX_DAYS)).max(7).default([]),
    flexPreferredHours: z.string().trim().max(240).default(''),
    flexRestrictions: z.string().trim().max(500).default(''),
    flexNotes: z.string().trim().max(1000).default(''),
    fedexIdStatus: z.enum([...FEDEX_ID_STATUSES, '']).default(''),
    fedexIdNumber: z.string().trim().max(40).default(''),

    // Step 3: Safety and availability
    scheduleAvailability: z.string().trim().max(500).default(''),
    startAvailability: z.enum([...START_AVAILABILITY, '']).default(''),
    startDateNote: z.string().trim().max(120).default(''),
    meetJobFunctions: z.enum([...ACCOMMODATION_OPTIONS, '']).default(''),
    dotMedicalCardStatus: z.enum([...DOT_MEDICAL_STATUSES, '']).default(''),
    dotMedicalExpiration: z.string().trim().max(20).default(''),
    complySafetyAttendanceDrugAlcohol: z.boolean().default(false),

    // Step 4: Employment history
    currentEmployerName: z.string().trim().max(120).default(''),
    currentEmployerRole: z.string().trim().max(120).default(''),
    currentEmployerStart: z.string().trim().max(40).default(''),
    currentEmployerEnd: z.string().trim().max(40).default(''),
    currentEmployerIsCurrent: z.boolean().default(true),
    currentCommercialRelevant: z.boolean().default(true),
    reasonForLeaving: z.string().trim().max(400).default(''),
    permissionToContact: z.enum([...CONTACT_EMPLOYER_OPTIONS, '']).default(''),
    additionalEmployers: z.array(ADDITIONAL_EMPLOYER_SCHEMA).max(5).default([]),

    // Step 6: Certification & notices
    privacyNoticeAcknowledged: z.boolean().default(false),
    electronicConsentAccepted: z.boolean().default(false),
    certificationAccepted: z.boolean().default(false),
    typedSignature: z.string().trim().max(140).default(''),
  })
  .strict();

export type ApplicationFormPayload = z.infer<typeof BASE_APPLICATION_ANSWERS_SCHEMA>;

export const SAVE_APPLICATION_SCHEMA = BASE_APPLICATION_ANSWERS_SCHEMA.superRefine((data, ctx) => {
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['email'],
      message: 'Enter a valid email address before saving so we can generate your resume link.',
    });
  }
});

export const SUBMIT_APPLICATION_SCHEMA = BASE_APPLICATION_ANSWERS_SCHEMA.superRefine((data, ctx) => {
  const reqStr = (val: string, field: keyof ApplicationFormPayload, message: string) => {
    if (!val || val.trim().length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    }
  };

  reqStr(data.legalName, 'legalName', 'Legal full name is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['email'],
      message: 'A valid email address is required.',
    });
  }
  if (!/^[0-9()\-\s.+]{10,20}$/.test(data.mobilePhone)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['mobilePhone'],
      message: 'Enter a valid 10-digit mobile phone number.',
    });
  }
  reqStr(data.streetAddress, 'streetAddress', 'Street address is required.');
  reqStr(data.city, 'city', 'City is required.');
  if (!/^[A-Za-z]{2}$/.test(data.state)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['state'],
      message: 'Enter a 2-letter state abbreviation (e.g. PA).',
    });
  }
  if (!/^\d{5}(-\d{4})?$/.test(data.zip)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['zip'],
      message: 'Enter a valid 5-digit or 9-digit ZIP code.',
    });
  }
  if (!data.age21Confirmed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['age21Confirmed'],
      message: 'You must confirm that you are at least 21 years of age.',
    });
  }

  // Step 2
  if (data.authorizedToWork !== 'yes' && data.authorizedToWork !== 'no') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['authorizedToWork'],
      message: 'Select work authorization status.',
    });
  }
  if (!data.cdlStatus) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['cdlStatus'],
      message: 'Select your current CDL status.',
    });
  }
  if (!data.cdlClass) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['cdlClass'],
      message: 'Select your CDL class.',
    });
  }
  if (data.cdlStatus !== 'none' && !/^[A-Za-z]{2}$/.test(data.cdlState)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['cdlState'],
      message: 'Enter the 2-letter issuing state for your CDL or permit.',
    });
  }
  if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(data.cdlExpiration)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['cdlExpiration'],
      message: 'Enter CDL expiration as MM/YYYY.',
    });
  }

  const validateNumericYears = (
    raw: string,
    field:
      | 'totalTractorTrailerYears'
      | 'tractorTrailerYearsLast3'
      | 'tractorTrailerYearsLast10'
      | 'doublesTriplesYears',
    requiredMsg: string
  ): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: requiredMsg });
      return null;
    }
    if (!/^\d+(?:\.\d)?$/.test(trimmed)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: 'Enter a number between 0 and 60 with at most 1 decimal place.',
      });
      return null;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 60) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: 'Enter a number between 0 and 60.',
      });
      return null;
    }
    return parsed;
  };

  const totalYears = validateNumericYears(
    data.totalTractorTrailerYears,
    'totalTractorTrailerYears',
    'Enter total years of verifiable tractor-trailer experience (enter 0 if none).'
  );
  const last3Years = validateNumericYears(
    data.tractorTrailerYearsLast3,
    'tractorTrailerYearsLast3',
    'Enter years of tractor-trailer experience in the last 3 years (enter 0 if none).'
  );
  const last10Years = validateNumericYears(
    data.tractorTrailerYearsLast10,
    'tractorTrailerYearsLast10',
    'Enter years of tractor-trailer experience in the last 10 years (enter 0 if none).'
  );
  const doublesYears = validateNumericYears(
    data.doublesTriplesYears,
    'doublesTriplesYears',
    'Enter years of doubles/triples driving experience (enter 0 if none).'
  );

  if (last3Years !== null && last3Years > 3) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['tractorTrailerYearsLast3'],
      message: 'Experience within the last 3 years cannot exceed 3.',
    });
  }
  if (last10Years !== null && last10Years > 10) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['tractorTrailerYearsLast10'],
      message: 'Experience within the last 10 years cannot exceed 10.',
    });
  }
  if (last3Years !== null && last10Years !== null && last3Years > last10Years) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['tractorTrailerYearsLast3'],
      message: 'Experience in the last 3 years cannot exceed experience in the last 10 years.',
    });
  }
  if (last10Years !== null && totalYears !== null && last10Years > totalYears) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['tractorTrailerYearsLast10'],
      message: 'Experience in the last 10 years cannot exceed total tractor-trailer experience.',
    });
  }
  if (doublesYears !== null && totalYears !== null && doublesYears > totalYears) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['doublesTriplesYears'],
      message: 'Doubles/triples experience cannot exceed total tractor-trailer experience.',
    });
  }

  if (data.doublesTriplesEndorsement !== 'yes' && data.doublesTriplesEndorsement !== 'no') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['doublesTriplesEndorsement'],
      message: 'Select Yes or No for whether you hold a Doubles/Triples (T) endorsement.',
    });
  }

  // Step 3 & Flex fields (derived strictly from selected job)
  const applyingAsFlex = data.jobSlug === FLEX_JOB_SLUG;
  if (applyingAsFlex) {
    if (!data.fedexIdStatus) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fedexIdStatus'],
        message: 'Indicate your current FedEx ID status.',
      });
    }
  } else {
    reqStr(data.scheduleAvailability, 'scheduleAvailability', 'Describe your schedule availability.');
  }
  if (!data.startAvailability) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['startAvailability'],
      message: 'Select when you are available to start.',
    });
  }
  if (!data.meetJobFunctions) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['meetJobFunctions'],
      message: 'Indicate ability to perform job functions with or without reasonable accommodation.',
    });
  }
  if (!data.dotMedicalCardStatus) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dotMedicalCardStatus'],
      message: 'Select your DOT medical card status.',
    });
  }
  if (
    (data.dotMedicalCardStatus === 'current' || data.dotMedicalCardStatus === 'expiring_soon') &&
    !/^(0[1-9]|1[0-2])\/\d{4}$/.test(data.dotMedicalExpiration)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dotMedicalExpiration'],
      message: 'Enter DOT medical card expiration as MM/YYYY.',
    });
  }
  if (!data.complySafetyAttendanceDrugAlcohol) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['complySafetyAttendanceDrugAlcohol'],
      message: 'Confirm willingness to comply with safety, attendance, drug/alcohol, and qualification requirements.',
    });
  }

  // Step 4
  reqStr(
    data.currentEmployerName,
    'currentEmployerName',
    'Enter your current or most recent employer.'
  );
  reqStr(data.currentEmployerRole, 'currentEmployerRole', 'Enter your role or job title.');
  reqStr(data.currentEmployerStart, 'currentEmployerStart', 'Enter your start date (month/year).');
  if (!data.permissionToContact) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['permissionToContact'],
      message: 'Indicate whether recruiting may contact this employer.',
    });
  }

  // Step 6
  if (!data.privacyNoticeAcknowledged) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['privacyNoticeAcknowledged'],
      message: 'Acknowledge the Privacy Notice and Applicant Notice.',
    });
  }
  if (!data.electronicConsentAccepted) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['electronicConsentAccepted'],
      message: 'Consent to electronic records and communications.',
    });
  }
  if (!data.certificationAccepted) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['certificationAccepted'],
      message: 'Accept the truthful-information certification statement.',
    });
  }
  if (data.typedSignature.trim().length < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['typedSignature'],
      message: 'Type your full legal name as your electronic signature.',
    });
  }
});

export const DEFAULT_APPLICATION_CERTIFICATION_TEXT =
  'I certify that the information I have provided is true and complete to the best of my knowledge. I understand that submitting this application does not guarantee employment and that false, misleading, or omitted information may affect consideration or employment, subject to applicable law. I consent to electronic records and communications regarding this application. If I advance, I understand that required pre-employment qualifications and screening are administered through approved providers, including First Advantage, and that provider terms and notices will apply.';

export interface QualificationFlag {
  code: string;
  label: string;
  severity: 'info' | 'review';
}

export function isMonthYearInPast(mmYyyy: string, now: Date = new Date()): boolean {
  const match = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec(mmYyyy.trim());
  if (!match) return false;
  const month = Number(match[1]);
  const year = Number(match[2]);
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  return year < currentYear || (year === currentYear && month < currentMonth);
}

export function parseExperienceYearsNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 60 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || !/^\d+(?:\.\d)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 60 ? parsed : null;
}

export function deriveLegacyExperienceFields(
  payload: ApplicationFormPayload
): Pick<
  ApplicationFormPayload,
  'tractorTrailer2of3' | 'tractorTrailer5of10' | 'commercialDrivingYears'
> {
  const total = parseExperienceYearsNumber(payload.totalTractorTrailerYears);
  const last3 = parseExperienceYearsNumber(payload.tractorTrailerYearsLast3);
  const last10 = parseExperienceYearsNumber(payload.tractorTrailerYearsLast10);

  return {
    tractorTrailer2of3:
      last3 !== null ? (last3 >= 2 ? 'yes' : 'no') : payload.tractorTrailer2of3,
    tractorTrailer5of10:
      last10 !== null ? (last10 >= 5 ? 'yes' : 'no') : payload.tractorTrailer5of10,
    commercialDrivingYears:
      total !== null ? payload.totalTractorTrailerYears.trim() : payload.commercialDrivingYears,
  };
}

export const EXPERIENCE_NOT_MET_FLAG_LABEL =
  'Does not meet the minimum tractor-trailer experience (2 years in the last 3, or 5 years in the last 10) — recruiter review';

/**
 * Generates human-review qualification flags only — NEVER auto-hires or auto-rejects (SRS Section 8.1 & 9).
 */
export function evaluateQualificationFlags(
  payload: ApplicationFormPayload,
  now: Date = new Date(),
  options: { minDoublesTriplesYears?: number } = {}
): QualificationFlag[] {
  const flags: QualificationFlag[] = [];

  if (payload.authorizedToWork === 'no') {
    flags.push({
      code: 'work_authorization_review',
      label: 'Work authorization marked No — human eligibility review required',
      severity: 'review',
    });
  }
  if (payload.cdlStatus && payload.cdlStatus !== 'active_cdl_a') {
    flags.push({
      code: 'cdl_status_review',
      label: `CDL status (${payload.cdlStatus.replace(/_/g, ' ')}) — confirm position fit`,
      severity: 'review',
    });
  }
  if (payload.cdlExpiration && isMonthYearInPast(payload.cdlExpiration, now)) {
    flags.push({
      code: 'cdl_expiration_past',
      label: `CDL expiration (${payload.cdlExpiration}) is in the past — human review required`,
      severity: 'review',
    });
  }

  const last3Num = parseExperienceYearsNumber(payload.tractorTrailerYearsLast3);
  const last10Num = parseExperienceYearsNumber(payload.tractorTrailerYearsLast10);
  if (last3Num !== null && last10Num !== null) {
    if (last3Num < 2 && last10Num < 5) {
      flags.push({
        code: 'experience_requirement_not_met',
        label: EXPERIENCE_NOT_MET_FLAG_LABEL,
        severity: 'review',
      });
    }
  } else if (payload.tractorTrailer2of3 === 'no' && payload.tractorTrailer5of10 === 'no') {
    flags.push({
      code: 'experience_requirement_not_met',
      label: EXPERIENCE_NOT_MET_FLAG_LABEL,
      severity: 'review',
    });
  }

  const minDoublesTriplesYears =
    typeof options.minDoublesTriplesYears === 'number' &&
    Number.isFinite(options.minDoublesTriplesYears)
      ? Math.max(0, options.minDoublesTriplesYears)
      : 0;
  const doublesYearsNum = parseExperienceYearsNumber(payload.doublesTriplesYears);
  if (
    minDoublesTriplesYears > 0 &&
    doublesYearsNum !== null &&
    doublesYearsNum < minDoublesTriplesYears
  ) {
    flags.push({
      code: 'doubles_triples_experience_below_minimum',
      label: `Doubles/triples driving experience (${doublesYearsNum} yrs) is below the company minimum (${minDoublesTriplesYears} yrs) — recruiter review`,
      severity: 'review',
    });
  }

  const hasDoublesChecklist = payload.endorsements.some((e) => e.includes('Doubles/Triples'));
  if (payload.doublesTriplesEndorsement === 'no') {
    flags.push({
      code: 'no_doubles_triples_listed',
      label: 'Does not currently hold a Doubles/Triples (T) endorsement — recruiter review',
      severity: 'review',
    });
  }
  if (payload.doublesTriplesEndorsement === 'yes' && !hasDoublesChecklist) {
    flags.push({
      code: 'doubles_triples_endorsement_conflict',
      label:
        'Conflict: Doubles/Triples (T) endorsement question answered Yes, but not checked in endorsements list — recruiter review',
      severity: 'review',
    });
  } else if (payload.doublesTriplesEndorsement === 'no' && hasDoublesChecklist) {
    flags.push({
      code: 'doubles_triples_endorsement_conflict',
      label:
        'Conflict: Doubles/Triples (T) endorsement question answered No, but checked in endorsements list — recruiter review',
      severity: 'review',
    });
  }

  if (payload.dotMedicalCardStatus === 'expired' || payload.dotMedicalCardStatus === 'none') {
    flags.push({
      code: 'dot_medical_review',
      label: `DOT medical card status: ${payload.dotMedicalCardStatus} — confirm prior to qualification`,
      severity: 'review',
    });
  } else if (payload.dotMedicalCardStatus === 'expiring_soon') {
    flags.push({
      code: 'dot_medical_expiring',
      label: 'DOT medical card marked expiring soon',
      severity: 'info',
    });
  }
  if (payload.meetJobFunctions === 'discuss') {
    flags.push({
      code: 'accommodation_discussion',
      label: 'Requested interactive accommodation discussion',
      severity: 'info',
    });
  }
  if (payload.jobSlug === FLEX_JOB_SLUG) {
    if (payload.fedexIdStatus === 'active') {
      flags.push({
        code: 'flex_active_fedex_id',
        label: 'Flex applicant reports active FedEx ID — verify company/terminal authorization prior to dispatch',
        severity: 'info',
      });
    } else {
      flags.push({
        code: 'flex_requires_fadv_fedex_approval',
        label: 'Flex applicant without active FedEx ID — First Advantage and FedEx approval required before working',
        severity: 'review',
      });
    }
  } else if (!payload.doublesTriplesEndorsement && !hasDoublesChecklist) {
    flags.push({
      code: 'no_doubles_triples_listed',
      label: 'Doubles/Triples (T) endorsement not listed — verify for linehaul assignments',
      severity: 'info',
    });
  }

  return flags;
}

export const REQUIRED_DOCUMENT_KINDS: readonly ApplicantUploadableFileKind[] = [
  'resume',
  'cdl_front',
  'cdl_back',
  'dot_medical_card',
] as const;

export function getRequiredDocumentKinds(_params?: {
  cdlUploadEnabled?: boolean;
  dotMedicalUploadEnabled?: boolean;
}): ApplicantUploadableFileKind[] {
  // SRS 4.6: Resume, CDL front/back, and DOT medical card are always required regardless of legacy upload flags.
  return [...REQUIRED_DOCUMENT_KINDS];
}

export function evaluateMissingRequiredDocuments(params: {
  uploadedFileKinds: readonly string[];
  cdlUploadEnabled?: boolean;
  dotMedicalUploadEnabled?: boolean;
}): {
  ok: boolean;
  missingKinds: ApplicantUploadableFileKind[];
  missingLabels: string[];
  message: string | null;
} {
  const present = new Set(params.uploadedFileKinds);
  const required = getRequiredDocumentKinds();
  const missingKinds = required.filter((kind) => !present.has(kind));
  const missingLabels = missingKinds.map((kind) => APPLICATION_FILE_KIND_LABELS[kind]);
  return {
    ok: missingKinds.length === 0,
    missingKinds,
    missingLabels,
    message:
      missingLabels.length > 0
        ? `Upload required document(s) before submitting: ${missingLabels.join(', ')}.`
        : null,
  };
}

export function assertNoProhibitedPayloadKeys(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const obj = raw as Record<string, unknown>;
  return containsProhibitedApplicationKeys(obj);
}

/**
 * Neutralize CSV spreadsheet formula injection and wrap cleanly in RFC 4180 quotes.
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const trimmed = str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const safe = /^[=+\-@\t]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function isValidApplicationStatus(value: string): value is ApplicationStatus {
  return (APPLICATION_STATUSES as readonly string[]).includes(value);
}

export const RESUME_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const DOCUMENT_IMAGE_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
] as const;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
] as const;

export function resolveUploadMimeType(file: { name: string; type: string }): string {
  const declared = file.type.trim().toLowerCase();
  if (declared && (ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(declared)) {
    return declared;
  }
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'doc') return 'application/msword';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'heif') return 'image/heif';
  return declared;
}

export function getResumeUploadValidationError(file: { name: string; type: string }): string | null {
  const mimeType = resolveUploadMimeType(file);
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.doc') || mimeType === 'application/msword') {
    return 'Older Word (.doc) files are not accepted for résumés. Save it as PDF or .docx first.';
  }
  if (!(RESUME_UPLOAD_MIME_TYPES as readonly string[]).includes(mimeType)) {
    return 'Unsupported format for Resume. Upload only a PDF or Word (.docx) file.';
  }
  return null;
}

export function toTypedUploadFile(file: File, mimeType: string): File {
  return new File([file], file.name, { type: mimeType });
}

export const MAX_APPLICATION_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_RESUME_FILE_BYTES = 10 * 1024 * 1024;

export const EMPTY_APPLICATION_FORM: ApplicationFormPayload = {
  jobSlug: 't170-linehaul-sun-thu',
  isFlex: false,
  flexPreferredTerminal: '',
  flexDaysAvailable: [],
  flexPreferredHours: '',
  flexRestrictions: '',
  flexNotes: '',
  fedexIdStatus: '',
  fedexIdNumber: '',
  legalName: '',
  preferredName: '',
  email: '',
  mobilePhone: '',
  streetAddress: '',
  city: '',
  state: 'PA',
  zip: '',
  preferredContact: 'email',
  age21Confirmed: false,
  howHeard: '',
  howHeardDetail: '',
  authorizedToWork: '',
  cdlStatus: '',
  cdlClass: '',
  cdlState: 'PA',
  cdlExpiration: '',
  endorsements: [],
  totalTractorTrailerYears: '',
  tractorTrailerYearsLast3: '',
  tractorTrailerYearsLast10: '',
  doublesTriplesYears: '',
  doublesTriplesEndorsement: '',
  commercialDrivingYears: '',
  tractorTrailer2of3: '',
  tractorTrailer5of10: '',
  tractorTrailerMonths: '',
  linehaulPdExperience: '',
  scheduleAvailability: '',
  startAvailability: '',
  startDateNote: '',
  meetJobFunctions: '',
  dotMedicalCardStatus: '',
  dotMedicalExpiration: '',
  complySafetyAttendanceDrugAlcohol: false,
  currentEmployerName: '',
  currentEmployerRole: '',
  currentEmployerStart: '',
  currentEmployerEnd: '',
  currentEmployerIsCurrent: true,
  currentCommercialRelevant: true,
  reasonForLeaving: '',
  permissionToContact: '',
  additionalEmployers: [],
  privacyNoticeAcknowledged: false,
  electronicConsentAccepted: false,
  certificationAccepted: false,
  typedSignature: '',
};
