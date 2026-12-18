import { z } from 'zod';
import { containsForbiddenLocation } from '@/lib/domain/rules';
import {
  COMPLETION_EVIDENCE_TYPES,
  SYSTEM_LESSON_SOURCE_VALUES,
} from '@/lib/domain/system-lessons';

export const APPROVAL_STATUS_VALUES = [
  'draft',
  'under_review',
  'approved',
  'retired',
] as const;

export const JOB_STATUS_VALUES = [
  'draft',
  'pending_approval',
  'published',
  'paused',
  'archived',
] as const;

export const MEDIA_APPROVAL_STATES = [
  'pending',
  'hold_owner_confirmation',
  'approved',
  'rejected',
  'archived',
] as const;

export const ANNOUNCEMENT_CATEGORIES = [
  'company',
  'safety',
  'terminal_fedex_communication',
  'operations',
  'training',
  'urgent',
] as const;

export const ANNOUNCEMENT_PRIORITIES = ['normal', 'high', 'critical'] as const;

export const STAFF_ROLES = [
  'driver',
  'recruiter',
  'content_manager',
  'admin',
  'temp_developer',
] as const;

/**
 * Checks multiple fields for legacy location references (Metuchen / Fairless Hills).
 * Returns the first offending field label or null.
 */
export function findForbiddenLocationField(
  fields: Record<string, string | null | undefined>
): string | null {
  for (const [label, value] of Object.entries(fields)) {
    if (value && containsForbiddenLocation(value)) {
      return `${label} cannot reference legacy locations (Metuchen or Fairless Hills).`;
    }
  }
  return null;
}

/**
 * Validates that an external URL is HTTPS and does not resolve to localhost or link-local/private IPv4 hosts (SSRF protection).
 */
export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (
        a === 10 ||
        a === 127 ||
        a === 0 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export const optionalHttpsUrlSchema = z
  .string()
  .trim()
  .max(500)
  .optional()
  .nullable()
  .transform((val) => (val && val.length > 0 ? val : null))
  .refine((val) => val === null || isSafePublicHttpsUrl(val), {
    message: 'External links must use a valid public https:// URL.',
  });

export const adminPageUpdateSchema = z.object({
  slug: z.string().trim().min(2).max(64),
  title: z.string().trim().min(3).max(160),
  metaDescription: z.string().trim().max(320).default(''),
  approvalState: z.enum(APPROVAL_STATUS_VALUES),
  legalDraftNotice: z.boolean(),
  blocks: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        blockKey: z.string().trim().min(2).max(80),
        title: z.string().trim().max(160).default(''),
        body: z.string().trim().max(12_000).default(''),
        approvalState: z.enum(APPROVAL_STATUS_VALUES).default('draft'),
        sortOrder: z.coerce.number().int().min(0).max(500).default(0),
      })
    )
    .optional(),
});

export const adminTerminalSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(1, 'Terminal code is required.')
    .max(24)
    .regex(/^[A-Za-z0-9-]+$/, 'Terminal code may only contain letters, numbers, and hyphens.'),
  name: z.string().trim().min(2).max(120),
  street: z.string().trim().min(3).max(160),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(40).default('PA'),
  zip: z.string().trim().min(5).max(20),
  operationTypes: z.string().trim().max(160).default(''),
  isActive: z.boolean().default(true),
  addressVerified: z.boolean().default(false),
  mapPinEnabled: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(200).default(0),
});

export const adminJobMutationSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(96)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens.'),
  title: z.string().trim().min(2).max(120),
  positionType: z.string().trim().min(2).max(80),
  daysSchedule: z.string().trim().min(2).max(120),
  hoursSchedule: z.string().trim().min(2).max(120),
  terminalId: z.string().uuid().optional().nullable(),
  terminalLocation: z.string().trim().min(2).max(160).default('Terminal 170 — Lewisberry, PA'),
  standardCopy: z.string().trim().min(10).max(2000),
  summary: z.string().trim().max(2000).default(''),
  paySummary: z.string().trim().max(1000).optional().nullable(),
  benefitsSummary: z.string().trim().max(2000).optional().nullable(),
  qualificationsSummary: z.string().trim().max(2000).optional().nullable(),
  detailsOwnerApproved: z.boolean().default(false),
  status: z.enum(JOB_STATUS_VALUES),
  sortOrder: z.coerce.number().int().min(0).max(200).default(0),
});

export const adminDriverUpdateSchema = z.object({
  driverId: z.string().uuid().optional(),
  action: z.enum([
    'update_details',
    'disable_access',
    'reactivate_access',
    'assign_onboarding',
    'assign_systems_orientation',
    'bulk_assign_systems_orientation',
  ]),
  employeeCode: z.string().trim().max(40).optional().nullable(),
  hireDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  terminalId: z.string().uuid().optional().nullable(),
  terminal: z.string().trim().min(3).max(160).optional(),
  isFlex: z.boolean().optional(),
  reason: z.string().trim().max(400).optional(),
});

export const adminUserInviteSchema = z.object({
  action: z.literal('invite').optional().default('invite'),
  email: z.string().trim().email('Enter a valid email address.'),
  fullName: z.string().trim().min(2).max(140),
  targetRole: z.enum(STAFF_ROLES),
  authorizedManagement: z.boolean().default(false),
  expiresAt: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  inviteExpiresInHours: z.coerce.number().int().min(1).max(168).default(72),
});

export const adminUserBulkDisableSchema = z.object({
  action: z.literal('bulk_disable'),
  userIds: z
    .array(z.string().uuid('Each selected user ID must be a valid UUID.'))
    .min(1, 'Select at least one user to disable.')
    .max(25, 'Bulk deactivation is limited to 25 users per request.')
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Duplicate user IDs are not allowed in bulk deactivation.',
    }),
  reason: z
    .string()
    .trim()
    .min(3, 'Provide an audit reason of at least 3 characters.')
    .max(500, 'Audit reason must be 500 characters or fewer.'),
});

export const adminUserUpdateSchema = z.object({
  action: z.literal('update_user'),
  userId: z.string().uuid(),
  role: z.enum(STAFF_ROLES),
  accountStatus: z.enum(['invited', 'active', 'inactive_disabled']),
  authorizedManagement: z.boolean(),
  expiresAt: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  reason: z.string().trim().min(3, 'Provide an audit reason for privilege or access updates.').max(400),
});

export const adminUserRevokeInviteSchema = z.object({
  action: z.literal('revoke_invite'),
  invitationId: z.string().uuid(),
  reason: z.string().trim().max(300).optional(),
});

export const quizQuestionInputSchema = z.object({
  id: z.string().trim().min(1).max(60),
  prompt: z.string().trim().min(5).max(500),
  options: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
  correctIndex: z.coerce.number().int().min(0).max(5),
});

export const adminAcademyMutationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save_module_version'),
    moduleId: z.string().uuid(),
    moduleTitle: z.string().trim().min(3).max(160),
    objective: z.string().trim().min(3).max(600),
    isRestricted: z.boolean(),
    moduleApprovalState: z.enum(APPROVAL_STATUS_VALUES),
    versionTitle: z.string().trim().min(3).max(160),
    contentMarkdown: z.string().trim().max(30_000).default(''),
    mediaUrl: optionalHttpsUrlSchema,
    transcriptMarkdown: z.string().trim().max(20_000).default(''),
    acknowledgementStatement: z.string().trim().min(10).max(1000),
    passingScore: z.coerce.number().int().min(50).max(100).default(80),
    maxAttempts: z.coerce.number().int().min(1).max(20).default(5),
    prerequisiteModuleId: z.string().uuid().optional().nullable(),
    dueDays: z.coerce.number().int().min(1).max(365).optional().nullable(),
    audience: z.string().trim().min(2).max(80).default('all_drivers'),
    versionApprovalState: z.enum(APPROVAL_STATUS_VALUES),
    quizTitle: z.string().trim().max(160).optional().default('Knowledge Check'),
    quizQuestions: z.array(quizQuestionInputSchema).max(30).optional().default([]),
    terminalIds: z.array(z.string().uuid()).default([]),
  }),
  z.object({
    action: z.literal('assign_module'),
    moduleId: z.string().uuid(),
    driverIds: z.array(z.string().uuid()).optional(),
    assignAllActive: z.boolean().default(true),
    dueDate: z.string().trim().optional().nullable(),
  }),
  z.object({
    action: z.literal('reset_driver_progress'),
    moduleId: z.string().uuid(),
    driverId: z.string().uuid(),
    reason: z.string().trim().min(5, 'A reset reason is required.').max(400),
  }),
]);

export const adminSystemResourceSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(120),
  resourceType: z.enum([
    'mobile_app',
    'web_portal',
    'telephone_procedure',
    'restricted_procedure',
    'external_reference',
  ]),
  purpose: z.string().trim().max(1000).default(''),
  accountCreator: z.string().trim().max(500).default(''),
  iosUrl: optionalHttpsUrlSchema,
  androidUrl: optionalHttpsUrlSchema,
  webUrl: optionalHttpsUrlSchema,
  phoneNumber: z.string().trim().max(40).optional().nullable(),
  trainingVideoUrl: optionalHttpsUrlSchema,
  firstLoginSteps: z.string().trim().max(4000).default(''),
  companyConfig: z.string().trim().max(4000).default(''),
  supportContact: z.string().trim().max(300).default(''),
  privacyWarning: z.string().trim().max(1000).default(''),
  isRestricted: z.boolean().default(false),
  isRequired: z.boolean().default(true),
  ownerApproved: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(100).default(0),
  terminalIds: z.array(z.string().uuid()).default([]),
});

const optionalDateStringSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((val) => (val && val.length > 0 ? val : null))
  .refine((val) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val), {
    message: 'Dates must use YYYY-MM-DD format.',
  });

const systemLessonQuizQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(60),
    prompt: z.string().trim().min(3, 'Question prompt must be at least 3 characters.').max(600),
    options: z.array(z.string().trim().min(1, 'Answer options cannot be blank.').max(300)).min(2).max(6),
    correctIndex: z.coerce.number().int().min(0).max(5),
  })
  .superRefine((q, ctx) => {
    if (q.correctIndex >= q.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctIndex'],
        message: 'Selected correct option is out of range for this question.',
      });
    }
  });

export const adminSystemLessonSchema = z.object({
  audience: z.string().trim().max(400).default(''),
  deviceRequirements: z.string().trim().max(600).default(''),
  estimatedMinutes: z
    .union([z.coerce.number().int().min(1).max(600), z.null(), z.literal('')])
    .optional()
    .transform((val) => (val === '' || val === undefined ? null : val)),
  prerequisites: z.string().trim().max(1000).default(''),
  helpContact: z.string().trim().max(400).default(''),
  privacyNotice: z.string().trim().max(2000).default(''),
  writtenStepsMarkdown: z.string().trim().max(40_000).default(''),
  visualWalkthroughUrl: optionalHttpsUrlSchema,
  visualTranscriptMarkdown: z.string().trim().max(20_000).default(''),
  troubleshootingMarkdown: z.string().trim().max(20_000).default(''),
  beforeOperateMarkdown: z.string().trim().max(20_000).default(''),
  parkedUseWarning: z.string().trim().max(1000).default(''),
  sourceLabel: z.enum(SYSTEM_LESSON_SOURCE_VALUES).default('official_provider_instruction'),
  sourceTitle: z.string().trim().max(300).default(''),
  sourceUrl: optionalHttpsUrlSchema,
  sourcePublisher: z.string().trim().max(200).default(''),
  sourceCheckedAt: optionalDateStringSchema,
  companyPolicyOverlay: z.string().trim().max(4000).default(''),
  ownerId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || z.string().uuid().safeParse(val).success, {
      message: 'Owner selection must be a valid user.',
    }),
  backupOwnerId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || z.string().uuid().safeParse(val).success, {
      message: 'Backup owner selection must be a valid user.',
    }),
  effectiveDate: optionalDateStringSchema,
  changeSummary: z.string().trim().max(1000).default(''),
  completionEvidence: z.enum(COMPLETION_EVIDENCE_TYPES).default('quiz'),
  passingScore: z.coerce.number().int().min(1).max(100).default(80),
  maxAttempts: z.coerce.number().int().min(1).max(20).default(5),
  dueDays: z
    .union([z.coerce.number().int().min(1).max(365), z.null(), z.literal('')])
    .optional()
    .transform((val) => (val === '' || val === undefined ? null : val)),
  renewalDays: z
    .union([z.coerce.number().int().min(1).max(3650), z.null(), z.literal('')])
    .optional()
    .transform((val) => (val === '' || val === undefined ? null : val)),
  isRestricted: z.boolean().default(false),
  terminalIds: z.array(z.string().uuid()).default([]),
  approvalState: z.enum(APPROVAL_STATUS_VALUES).default('draft'),
  quizTitle: z.string().trim().max(160).default('Knowledge Check'),
  quizQuestions: z.array(systemLessonQuizQuestionSchema).max(30).default([]),
});

export const adminSafetyResourceSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  topic: z.string().trim().min(2).max(160),
  sourceName: z.string().trim().max(160).default(''),
  sourceUrl: optionalHttpsUrlSchema,
  ownerName: z.string().trim().max(160).default('52 Logistics, Inc.'),
  summaryMarkdown: z.string().trim().max(4000).default(''),
  fullTextMarkdown: z.string().trim().max(30_000).default(''),
  mediaUrl: optionalHttpsUrlSchema,
  transcriptMarkdown: z.string().trim().max(15_000).default(''),
  versionLabel: z.string().trim().min(1).max(40).default('1.0'),
  reviewDate: z.string().trim().optional().nullable(),
  effectiveDate: z.string().trim().optional().nullable(),
  audience: z.string().trim().max(80).default('all_drivers'),
  status: z.enum(APPROVAL_STATUS_VALUES),
  isRestricted: z.boolean().default(false),
  requiresAcknowledgement: z.boolean().default(true),
  acknowledgementStatement: z.string().trim().max(1000).default(''),
  sortOrder: z.coerce.number().int().min(0).max(100).default(0),
  quizTitle: z.string().trim().max(160).optional().default('Safety Knowledge Check'),
  quizQuestions: z.array(quizQuestionInputSchema).max(20).optional().default([]),
  terminalIds: z.array(z.string().uuid()).default([]),
});

export const adminMeetingSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(180),
  scheduledAt: z.string().trim().optional().nullable(),
  audience: z.string().trim().max(80).default('all_drivers'),
  deliveryMode: z.enum(['in_person', 'remote_review', 'hybrid']),
  agenda: z.string().trim().max(4000).default(''),
  materialsUrl: optionalHttpsUrlSchema,
  materialsMarkdown: z.string().trim().max(20_000).default(''),
  attendanceMethod: z.string().trim().max(80).default('manager_roster'),
  acknowledgementStatement: z.string().trim().min(10).max(1000),
  dueDate: z.string().trim().optional().nullable(),
  status: z.enum(APPROVAL_STATUS_VALUES),
  requiresQuiz: z.boolean().default(false),
  quizTitle: z.string().trim().max(160).optional().default('Safety Meeting Verification'),
  quizQuestions: z.array(quizQuestionInputSchema).max(20).optional().default([]),
  assignAllDrivers: z.boolean().default(true),
  terminalIds: z.array(z.string().uuid()).default([]),
});

export const adminAnnouncementSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(180),
  category: z.enum(ANNOUNCEMENT_CATEGORIES),
  priority: z.enum(ANNOUNCEMENT_PRIORITIES),
  audience: z.string().trim().max(80).default('all_drivers'),
  sourceAttribution: z.string().trim().min(2).max(180).default('52 Logistics, Inc.'),
  sourceDate: z.string().trim().optional().nullable(),
  summary: z.string().trim().max(1000).default(''),
  contentMarkdown: z.string().trim().min(5).max(30_000),
  requiresAcknowledgement: z.boolean().default(false),
  acknowledgementStatement: z.string().trim().max(1000).default(''),
  deadlineAt: z.string().trim().optional().nullable(),
  publishAt: z.string().trim().optional().nullable(),
  expireAt: z.string().trim().optional().nullable(),
  status: z.enum(APPROVAL_STATUS_VALUES),
  bumpMaterialVersion: z.boolean().default(false),
  terminalIds: z.array(z.string().uuid()).default([]),
});

export const adminSocialLinkSchema = z
  .object({
    id: z.string().uuid().optional(),
    platform: z.string().trim().min(2).max(60),
    label: z.string().trim().min(2).max(100),
    url: z
      .string()
      .trim()
      .max(500)
      .refine(isSafePublicHttpsUrl, 'Social and job links must be valid public https:// URLs.'),
    accessibleLabel: z.string().trim().min(2).max(160),
    isActive: z.boolean(),
    ownerApproved: z.boolean(),
    sortOrder: z.coerce.number().int().min(0).max(100).default(0),
    verifierName: z.string().trim().max(120).optional().nullable(),
    verifiedAt: z
      .string()
      .trim()
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    placement: z.string().trim().min(2).max(80).default('footer'),
    campaignCode: z.string().trim().max(80).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.ownerApproved || val.isActive) {
      if (!val.verifierName || val.verifierName.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['verifierName'],
          message: 'Verifier name is required before activating or approving a social/Indeed link.',
        });
      }
      if (!val.verifiedAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['verifiedAt'],
          message:
            'Verified timestamp is required before activating or approving a social/Indeed link.',
        });
      }
    }
  });

export const adminMediaUpdateSchema = z.object({
  id: z.string().uuid(),
  unitNumber: z.string().trim().max(80).optional().nullable(),
  orientation: z.enum(['landscape', 'portrait', 'square', 'unknown']).default('unknown'),
  restrictions: z.string().trim().max(500).default(''),
  editInstructions: z.string().trim().max(1000).default(''),
  editedFilename: z.string().trim().max(160).optional().nullable(),
  pageUse: z.string().trim().max(240).default(''),
  altText: z.string().trim().max(320).default(''),
  approvalState: z.enum(MEDIA_APPROVAL_STATES),
  reuseLimits: z.string().trim().max(320).default(''),
  desktopFocalPoint: z
    .string()
    .trim()
    .regex(/^\d{1,3}%\s+\d{1,3}%$/, 'Use CSS focal percentages like "50% 50%".')
    .default('50% 50%'),
  mobileFocalPoint: z
    .string()
    .trim()
    .regex(/^\d{1,3}%\s+\d{1,3}%$/, 'Use CSS focal percentages like "50% 50%".')
    .default('50% 50%'),
  ownerConfirmationNote: z.string().trim().max(500).optional(),
  confirmHeldCityOverride: z.boolean().optional().default(false),
});

export const adminSettingsUpdateSchema = z.discriminatedUnion('key', [
  z.object({
    key: z.literal('company_address'),
    verified: z.boolean(),
    value: z.object({
      street: z.string().trim().min(3).max(160),
      city: z.string().trim().min(2).max(80),
      state: z.string().trim().min(2).max(40),
      zip: z.string().trim().min(5).max(20),
      terminal: z.string().trim().min(3).max(160),
      map_pin_enabled: z.boolean(),
    }),
  }),
  z.object({
    key: z.literal('brand_qualifier'),
    verified: z.boolean(),
    value: z.object({
      text: z.string().trim().min(20).max(1000),
      legal_status: z.string().trim().min(2).max(120),
    }),
  }),
  z.object({
    key: z.literal('contact_emails'),
    verified: z.boolean(),
    value: z.object({
      recruiting: z.string().trim().email(),
      office: z.string().trim().email(),
      domain: z.string().trim().min(3).max(120),
    }),
  }),
  z.object({
    key: z.literal('retention_policy'),
    verified: z.boolean(),
    value: z.object({
      incomplete_application_days: z.coerce.number().int().min(1).max(3650),
      resume_token_expiry_days: z.coerce.number().int().min(1).max(90),
      missing_item_token_expiry_days: z.coerce.number().int().min(1).max(90),
      rejected_application_retention_days: z.coerce.number().int().min(30).max(3650),
      audit_log_retention_days: z.coerce.number().int().min(365).max(7300),
      pending_legal_approval: z.boolean(),
    }),
  }),
  z.object({
    key: z.literal('fadv_portal_config'),
    verified: z.boolean(),
    value: z.object({
      employer_portal_url: z.string().trim().refine(isSafePublicHttpsUrl),
      candidates_info_url: z.string().trim().refine(isSafePublicHttpsUrl),
      minimum_data_export_enabled: z.boolean(),
      owner_confirmed: z.boolean(),
    }),
  }),
  z.object({
    key: z.literal('cdl_upload_enabled'),
    verified: z.boolean(),
    value: z.object({
      enabled: z.boolean(),
      reason: z.string().trim().max(400),
    }),
  }),
  z.object({
    key: z.literal('dot_medical_upload_enabled'),
    verified: z.boolean(),
    value: z.object({
      enabled: z.boolean(),
      reason: z.string().trim().max(400),
    }),
  }),
  z.object({
    key: z.literal('voluntary_demographics_enabled'),
    verified: z.boolean(),
    value: z.object({
      enabled: z.boolean(),
      reason: z.string().trim().max(400),
    }),
  }),
  z.object({
    key: z.literal('staging_banner'),
    verified: z.boolean(),
    value: z.object({
      show_staging_notice: z.boolean(),
      owner_uat_signed_off: z.boolean(),
    }),
  }),
  z.object({
    key: z.literal('staging_review_controls'),
    verified: z.boolean(),
    value: z.object({
      show_unapproved_compensation_in_staging: z.boolean(),
      show_flex_copy_in_staging: z.boolean(),
    }),
  }),
  z.object({
    key: z.literal('min_doubles_triples_years'),
    verified: z.boolean(),
    value: z.object({
      years: z.coerce.number().min(0, 'Enter 0 or more years.').max(20, 'Maximum threshold is 20 years.'),
    }),
  }),
  z.object({
    key: z.literal('document_reminder_intervals'),
    verified: z.boolean(),
    value: z.object({
      days: z
        .array(
          z
            .number({ message: 'Each reminder day must be a whole number.' })
            .int('Each reminder day must be a whole number.')
            .min(0, 'Reminder days must be between 0 and 365.')
            .max(365, 'Reminder days must be between 0 and 365.')
        )
        .min(1, 'Enter at least one reminder day between 0 and 365.')
        .max(12, 'Enter at most 12 reminder days.')
        .transform((arr) => Array.from(new Set(arr)).sort((a, b) => b - a)),
    }),
  }),
  z.object({
    key: z.literal('document_reminder_email_enabled'),
    verified: z.boolean(),
    value: z.object({
      enabled: z.boolean(),
    }),
  }),
]);

