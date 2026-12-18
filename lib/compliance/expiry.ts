import {
  addCalendarDays,
  diffCalendarDays,
  isValidIsoDate,
  todayInEastern,
} from '@/lib/compliance/documents';

export const DEFAULT_REMINDER_INTERVALS: readonly number[] = [90, 60, 30, 15, 7, 1, 0];
export const MAX_REMINDER_INTERVALS = 12;
export const MIN_INTERVAL_DAYS = 0;
export const MAX_INTERVAL_DAYS = 365;

export const DOCUMENT_EXPIRY_EMAIL_SUBJECT = '52 Logistics — Important Compliance Reminder';

export type DocumentReminderKind = 'reminder' | 'expired' | 'skipped';

export interface ExistingDocumentReminder {
  interval_days: number;
  kind: DocumentReminderKind;
}

export interface PlannedDocumentReminder {
  document_id: string;
  interval_days: number;
  kind: DocumentReminderKind;
  due_on: string;
}

/**
 * Returns whole calendar days from today (in America/New_York) until expirationDate.
 * Positive = future, 0 = expires today in New York (NOT expired), negative = past expiration.
 */
export function daysUntil(
  expirationDate: string,
  today: string | Date = new Date()
): number {
  const effectiveToday = typeof today === 'string' ? today : todayInEastern(today);
  return diffCalendarDays(effectiveToday, expirationDate);
}

/**
 * Reads the document_reminder_intervals setting ({ days: number[] }),
 * sanitises to unique integers in 0..365 sorted descending, capped at 12 entries.
 * Falls back to [90, 60, 30, 15, 7, 1, 0] if missing or invalid.
 */
export function reminderIntervalsFromSetting(value: unknown): number[] {
  if (!value || typeof value !== 'object') {
    return [...DEFAULT_REMINDER_INTERVALS];
  }
  const rawDays = (value as { days?: unknown }).days;
  if (!Array.isArray(rawDays)) {
    return [...DEFAULT_REMINDER_INTERVALS];
  }

  const unique = new Set<number>();
  for (const item of rawDays) {
    if (
      typeof item === 'number' &&
      Number.isInteger(item) &&
      item >= MIN_INTERVAL_DAYS &&
      item <= MAX_INTERVAL_DAYS
    ) {
      unique.add(item);
    }
  }

  if (unique.size === 0) {
    return [...DEFAULT_REMINDER_INTERVALS];
  }

  return Array.from(unique)
    .sort((a, b) => b - a)
    .slice(0, MAX_REMINDER_INTERVALS);
}

/**
 * Parses and strictly validates the Admin > Forms comma-separated reminder days input.
 */
export function parseReminderIntervalsInput(
  raw: string
): { ok: true; days: number[] } | { ok: false; error: string } {
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  if (parts.length === 0) {
    return {
      ok: false,
      error: 'Enter at least one reminder day between 0 and 365 (for example: 90, 60, 30, 15, 7, 1, 0).',
    };
  }

  const unique = new Set<number>();
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return {
        ok: false,
        error: `Invalid reminder day "${part}". Use whole numbers between 0 and 365 separated by commas.`,
      };
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < MIN_INTERVAL_DAYS || n > MAX_INTERVAL_DAYS) {
      return {
        ok: false,
        error: `Reminder day "${part}" must be between 0 and 365.`,
      };
    }
    unique.add(n);
  }

  if (unique.size > MAX_REMINDER_INTERVALS) {
    return {
      ok: false,
      error: `Enter at most ${MAX_REMINDER_INTERVALS} reminder days.`,
    };
  }

  return {
    ok: true,
    days: Array.from(unique).sort((a, b) => b - a),
  };
}

/**
 * Plans idempotent document_reminders rows for a single verified document with an expiration date.
 *
 * Rules:
 * - daysLeft < 0: create one 'expired' row with interval_days = 0 if not already recorded.
 * - daysLeft >= 0: find the smallest interval N >= daysLeft (the most urgent threshold already reached).
 *   Create one 'reminder' for N if not already recorded, and mark every OTHER already-passed larger
 *   interval as 'skipped' so old thresholds are never sent in a burst. Future thresholds (< daysLeft)
 *   are never created early.
 */
export function planReminders(params: {
  documentId: string;
  expirationDate: string;
  today: string | Date;
  intervals?: readonly number[] | null;
  existing?: readonly ExistingDocumentReminder[];
}): PlannedDocumentReminder[] {
  if (!isValidIsoDate(params.expirationDate)) {
    return [];
  }

  const effectiveToday =
    typeof params.today === 'string' ? params.today : todayInEastern(params.today);
  if (!isValidIsoDate(effectiveToday)) {
    return [];
  }

  const existing = params.existing ?? [];
  const existingKeys = new Set(existing.map((r) => `${r.interval_days}:${r.kind}`));
  const daysLeft = daysUntil(params.expirationDate, effectiveToday);

  if (daysLeft < 0) {
    if (existingKeys.has('0:expired')) {
      return [];
    }
    return [
      {
        document_id: params.documentId,
        interval_days: 0,
        kind: 'expired',
        due_on: params.expirationDate,
      },
    ];
  }

  const normalizedIntervals = reminderIntervalsFromSetting({
    days: params.intervals ? [...params.intervals] : [...DEFAULT_REMINDER_INTERVALS],
  });

  // Intervals already reached (N >= daysLeft), sorted descending
  const passed = normalizedIntervals.filter((n) => n >= daysLeft);
  if (passed.length === 0) {
    return [];
  }

  // Smallest interval N >= daysLeft is the last element of the descending list
  const targetInterval = passed[passed.length - 1];
  const planned: PlannedDocumentReminder[] = [];

  for (const interval of passed) {
    const dueOn = addCalendarDays(params.expirationDate, -interval);
    if (interval === targetInterval) {
      if (!existingKeys.has(`${interval}:reminder`) && !existingKeys.has(`${interval}:skipped`)) {
        planned.push({
          document_id: params.documentId,
          interval_days: interval,
          kind: 'reminder',
          due_on: dueOn,
        });
      }
    } else if (
      !existingKeys.has(`${interval}:skipped`) &&
      !existingKeys.has(`${interval}:reminder`)
    ) {
      planned.push({
        document_id: params.documentId,
        interval_days: interval,
        kind: 'skipped',
        due_on: dueOn,
      });
    }
  }

  return planned;
}

/**
 * Formats the exact client-approved reminder sentence for emails and driver portal cards.
 */
export function formatExpiryStatement(documentName: string, daysLeft: number): string {
  if (daysLeft < 0) {
    return `Your ${documentName} has expired.`;
  }
  if (daysLeft === 0) {
    return `Your ${documentName} expires today.`;
  }
  if (daysLeft === 1) {
    return `Your ${documentName} expires in 1 day.`;
  }
  return `Your ${documentName} expires in ${daysLeft} days.`;
}

export function formatDriverDocumentReminderText(params: {
  documentName: string;
  documentTypeKey?: string;
  daysLeft: number | null;
}): string | null {
  if (params.daysLeft === null) return null;
  const uploadNoun =
    params.documentTypeKey === 'dot_medical_card' ? 'medical card' : 'document';
  const statement = formatExpiryStatement(params.documentName, params.daysLeft);
  return `${statement} Please upload your renewed ${uploadNoun} through the Driver Portal to avoid interruption to your driving eligibility.`;
}

export function formatDocumentExpiryEmailBody(params: {
  documentName: string;
  daysLeft: number;
}): string {
  const statement = formatExpiryStatement(params.documentName, params.daysLeft);
  return `${statement} Please upload your renewed document through the Driver Portal to avoid interruption to your driving eligibility.\n\nSAFETY FIRST`;
}
