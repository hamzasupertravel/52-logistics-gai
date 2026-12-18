import { terminalApplies } from '@/lib/domain/terminals';

export const EASTERN_TIME_ZONE = 'America/New_York';
export const DEFAULT_LARGEST_REMINDER_DAYS = 90;
export const MAX_DRIVER_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export const DRIVER_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
] as const;

export type DriverDocumentMimeType = (typeof DRIVER_DOCUMENT_MIME_TYPES)[number];

export type DocumentCategory =
  | 'cdl'
  | 'medical'
  | 'fedex_id'
  | 'endorsement'
  | 'certification'
  | 'employment'
  | 'other';

export type DocumentRequirementScope = 'all' | 'terminal' | 'flex' | 'driver';

export type DriverDocumentStatus =
  | 'pending_review'
  | 'verified'
  | 'rejected'
  | 'superseded';

export type DocumentComplianceState =
  | 'upload_required'
  | 'pending_review'
  | 'rejected'
  | 'verified'
  | 'expiring'
  | 'expired';

export interface DocumentTypeRecord {
  id: string;
  key: string;
  name: string;
  category: DocumentCategory;
  description: string;
  requires_issue_date: boolean;
  requires_expiry: boolean;
  mandatory_qualification: boolean;
  active: boolean;
  sort_order: number;
}

export interface DocumentRequirementRecord {
  id: string;
  document_type_id: string;
  scope: DocumentRequirementScope;
  terminal_id: string | null;
  driver_id: string | null;
  active: boolean;
  document_type?: DocumentTypeRecord | null;
}

export interface DriverDocumentRecord {
  id: string;
  driver_id: string;
  document_type_id: string;
  version: number;
  status: DriverDocumentStatus;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  issue_date: string | null;
  expiration_date: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
}

export interface DriverComplianceSubject {
  id: string;
  terminal_id: string | null;
  is_flex: boolean;
}

export interface DocumentStateEvaluation {
  state: DocumentComplianceState;
  daysLeft: number | null;
  effective: DriverDocumentRecord | null;
  pending: DriverDocumentRecord | null;
  latest: DriverDocumentRecord | null;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function isValidIsoDate(value: string): boolean {
  return parseIsoDateParts(value) !== null;
}

/**
 * Always produces the current calendar date (YYYY-MM-DD) in America/New_York.
 */
export function todayInEastern(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(isoDate: string, days: number): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addCalendarYears(isoDate: string, years: number): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const targetYear = parts.year + years;
  const maxDayInMonth = new Date(Date.UTC(targetYear, parts.month, 0)).getUTCDate();
  const clampedDay = Math.min(parts.day, maxDayInMonth);
  const y = String(targetYear).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(clampedDay).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffCalendarDays(fromIso: string, toIso: string): number {
  const from = parseIsoDateParts(fromIso);
  const to = parseIsoDateParts(toIso);
  if (!from || !to) {
    throw new Error('Invalid ISO date comparison.');
  }
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function extractLargestReminderInterval(
  settingValue: unknown,
  fallbackDays = DEFAULT_LARGEST_REMINDER_DAYS
): number {
  if (!settingValue || typeof settingValue !== 'object') {
    return fallbackDays;
  }
  const rawDays = (settingValue as { days?: unknown }).days;
  if (!Array.isArray(rawDays)) {
    return fallbackDays;
  }
  const valid = rawDays
    .map((n) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null))
    .filter((n): n is number => n !== null);
  if (valid.length === 0) {
    return fallbackDays;
  }
  return Math.max(...valid);
}

function compareVersionsDesc(a: DriverDocumentRecord, b: DriverDocumentRecord): number {
  if (a.version !== b.version) {
    return b.version - a.version;
  }
  return String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || ''));
}

export function sortVersionsNewestFirst(
  versions: readonly DriverDocumentRecord[]
): DriverDocumentRecord[] {
  return [...versions].sort(compareVersionsDesc);
}

export function effectiveDocument(
  versions: readonly DriverDocumentRecord[]
): DriverDocumentRecord | null {
  const verified = versions.filter((v) => v.status === 'verified');
  if (verified.length === 0) return null;
  return sortVersionsNewestFirst(verified)[0] ?? null;
}

export function pendingDocument(
  versions: readonly DriverDocumentRecord[]
): DriverDocumentRecord | null {
  const pending = versions.filter((v) => v.status === 'pending_review');
  if (pending.length === 0) return null;
  return sortVersionsNewestFirst(pending)[0] ?? null;
}

export function documentState(
  type: Pick<DocumentTypeRecord, 'requires_expiry'>,
  versions: readonly DriverDocumentRecord[],
  today: string,
  largestIntervalDays: number = DEFAULT_LARGEST_REMINDER_DAYS
): DocumentStateEvaluation {
  const sorted = sortVersionsNewestFirst(versions);
  const effective = effectiveDocument(sorted);
  const pending = pendingDocument(sorted);
  const latest = sorted[0] ?? null;

  if (sorted.length === 0) {
    return {
      state: 'upload_required',
      daysLeft: null,
      effective: null,
      pending: null,
      latest: null,
    };
  }

  if (effective) {
    let daysLeft: number | null = null;
    if (effective.expiration_date && isValidIsoDate(effective.expiration_date)) {
      daysLeft = diffCalendarDays(today, effective.expiration_date);
      if (daysLeft < 0) {
        return { state: 'expired', daysLeft, effective, pending, latest };
      }
      if (daysLeft <= largestIntervalDays) {
        return { state: 'expiring', daysLeft, effective, pending, latest };
      }
      return { state: 'verified', daysLeft, effective, pending, latest };
    }
    // Fallback if requires_expiry type somehow has null expiration_date
    return {
      state: type.requires_expiry ? 'expiring' : 'verified',
      daysLeft: null,
      effective,
      pending,
      latest,
    };
  }

  if (latest?.status === 'rejected') {
    return {
      state: 'rejected',
      daysLeft: null,
      effective: null,
      pending,
      latest,
    };
  }

  if (pending) {
    return {
      state: 'pending_review',
      daysLeft: null,
      effective: null,
      pending,
      latest,
    };
  }

  return {
    state: 'upload_required',
    daysLeft: null,
    effective: null,
    pending: null,
    latest,
  };
}

export function requiredTypesForDriver(
  requirements: readonly DocumentRequirementRecord[],
  driver: DriverComplianceSubject,
  types?: readonly DocumentTypeRecord[]
): DocumentTypeRecord[] {
  const typeById = new Map<string, DocumentTypeRecord>();
  if (types) {
    for (const t of types) {
      if (t.active) {
        typeById.set(t.id, t);
      }
    }
  } else {
    for (const req of requirements) {
      if (req.document_type && req.document_type.active) {
        typeById.set(req.document_type.id, req.document_type);
      }
    }
  }

  const matched = new Map<string, DocumentTypeRecord>();
  for (const req of requirements) {
    if (!req.active) continue;
    const docType = typeById.get(req.document_type_id);
    if (!docType || !docType.active) continue;

    let applies = false;
    if (req.scope === 'all') {
      applies = true;
    } else if (req.scope === 'terminal') {
      applies =
        req.terminal_id !== null &&
        terminalApplies([req.terminal_id], driver.terminal_id);
    } else if (req.scope === 'flex') {
      applies = Boolean(driver.is_flex);
    } else if (req.scope === 'driver') {
      applies = req.driver_id !== null && req.driver_id === driver.id;
    }

    if (applies) {
      matched.set(docType.id, docType);
    }
  }

  return Array.from(matched.values()).sort((a, b) => {
    if (a.sort_order !== b.sort_order) {
      return a.sort_order - b.sort_order;
    }
    return a.name.localeCompare(b.name);
  });
}

export function validateDocumentDates(params: {
  today: string;
  requiresExpiry: boolean;
  issueDate?: string | null;
  expirationDate?: string | null;
}):
  | { ok: true; issueDate: string | null; expirationDate: string | null }
  | { ok: false; error: string } {
  const rawIssue = params.issueDate?.trim() || null;
  const rawExp = params.expirationDate?.trim() || null;

  if (rawIssue !== null && !isValidIsoDate(rawIssue)) {
    return {
      ok: false,
      error: 'Issue date must be a valid calendar date in YYYY-MM-DD format.',
    };
  }

  if (rawExp !== null && !isValidIsoDate(rawExp)) {
    return {
      ok: false,
      error: 'Expiration date must be a valid calendar date in YYYY-MM-DD format.',
    };
  }

  if (params.requiresExpiry && !rawExp) {
    return {
      ok: false,
      error: 'Expiration date is required for this document type.',
    };
  }

  if (rawExp) {
    const earliestAllowed = addCalendarDays(params.today, -30);
    if (rawExp < earliestAllowed) {
      return {
        ok: false,
        error: `Expiration date cannot be earlier than 30 days ago (${earliestAllowed}). Upload a current document.`,
      };
    }
    const latestAllowed = addCalendarYears(params.today, 20);
    if (rawExp > latestAllowed) {
      return {
        ok: false,
        error: `Expiration date cannot be more than 20 years ahead (${latestAllowed}).`,
      };
    }
  }

  if (rawIssue) {
    if (rawIssue > params.today) {
      return {
        ok: false,
        error: 'Issue date cannot be in the future.',
      };
    }
    if (rawExp && rawIssue > rawExp) {
      return {
        ok: false,
        error: 'Issue date cannot be after the expiration date.',
      };
    }
  }

  return {
    ok: true,
    issueDate: rawIssue,
    expirationDate: rawExp,
  };
}

export function formatDocumentStateLabel(
  state: DocumentComplianceState,
  daysLeft: number | null
): string {
  switch (state) {
    case 'upload_required':
      return 'Upload Required';
    case 'pending_review':
      return 'Pending Review';
    case 'rejected':
      return 'Rejected';
    case 'verified':
      return 'Verified';
    case 'expired':
      return 'Expired';
    case 'expiring':
      if (daysLeft === null) return 'Expiring Soon';
      if (daysLeft === 0) return 'Expires today';
      if (daysLeft === 1) return 'Expires in 1 day';
      return `Expires in ${daysLeft} days`;
  }
}

export function documentNeedsAction(params: {
  state: DocumentComplianceState;
  hasPendingReplacement: boolean;
}): boolean {
  if (params.hasPendingReplacement) return false;
  return (
    params.state === 'upload_required' ||
    params.state === 'rejected' ||
    params.state === 'expired' ||
    params.state === 'expiring'
  );
}

export const DOCUMENT_CATEGORIES = [
  'cdl',
  'medical',
  'fedex_id',
  'endorsement',
  'certification',
  'employment',
  'other',
] as const;

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  cdl: 'CDL',
  medical: 'Medical',
  fedex_id: 'FedEx ID',
  endorsement: 'Endorsement',
  certification: 'Certification',
  employment: 'Employment',
  other: 'Other',
};

export const DRIVER_DOCUMENT_STATUS_LABELS: Record<DriverDocumentStatus, string> = {
  pending_review: 'Pending Review',
  verified: 'Verified',
  rejected: 'Rejected',
  superseded: 'Superseded',
};

export function mapDriverDocumentReviewError(rawMessage: string | null | undefined): {
  status: 400 | 403 | 409;
  error: string;
} {
  const msg = (rawMessage || '').trim();
  if (/cannot review their own/i.test(msg)) {
    return { status: 409, error: 'You cannot review your own document.' };
  }
  if (/authorized management/i.test(msg)) {
    return {
      status: 403,
      error: 'Only active administrators marked as authorized management can review documents.',
    };
  }
  if (/needs an expiration date/i.test(msg) || /expiration date before it can be verified/i.test(msg)) {
    return {
      status: 400,
      error: 'This document type needs an expiration date before it can be verified.',
    };
  }
  if (/rejection must include an explanation/i.test(msg)) {
    return {
      status: 400,
      error: 'A rejection must include an explanation (3 to 500 characters).',
    };
  }
  if (/cannot change status/i.test(msg) || /only be superseded/i.test(msg)) {
    return {
      status: 409,
      error: 'This document can no longer be reviewed because its status has already changed.',
    };
  }
  if (/must record the administrator/i.test(msg)) {
    return { status: 400, error: 'A review must record the administrator who made it.' };
  }
  return {
    status: 409,
    error: msg || 'Unable to complete document review.',
  };
}

