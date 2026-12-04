export const INCIDENT_CATEGORIES = [
  'phone_or_device',
  'motive',
  'whip_around',
  'myfleetai',
  'trip_buddy_or_scanner',
  'portal_account',
  'email_or_message',
  'document_or_screenshot',
  'other',
] as const;

export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export const INCIDENT_CATEGORY_LABELS: Record<IncidentCategory, string> = {
  phone_or_device: 'Phone or device',
  motive: 'Motive',
  whip_around: 'Whip Around',
  myfleetai: 'MyFleetAI / Linehaul Central',
  trip_buddy_or_scanner: 'Trip Buddy or scanner',
  portal_account: 'Portal account',
  email_or_message: 'Email or message',
  document_or_screenshot: 'Document or screenshot',
  other: 'Other',
};

export const INCIDENT_STATUSES = [
  'new',
  'under_review',
  'contained',
  'closed',
] as const;

export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  new: 'New',
  under_review: 'Under review',
  contained: 'Contained',
  closed: 'Closed',
};

export const LESSONS_LEARNED_STATUSES = ['open', 'action_taken', 'closed'] as const;
export type LessonLearnedStatus = (typeof LESSONS_LEARNED_STATUSES)[number];

export const LESSONS_LEARNED_STATUS_LABELS: Record<LessonLearnedStatus, string> = {
  open: 'Open',
  action_taken: 'Action taken',
  closed: 'Closed',
};

export const LESSONS_LEARNED_CATEGORIES = [
  'process',
  'security',
  'training',
  'content',
  'integration',
  'release',
  'other',
] as const;

export type LessonLearnedCategory = (typeof LESSONS_LEARNED_CATEGORIES)[number];

export const LESSONS_LEARNED_CATEGORY_LABELS: Record<LessonLearnedCategory, string> = {
  process: 'Process',
  security: 'Security & privacy',
  training: 'Training & onboarding',
  content: 'Content & documentation',
  integration: 'Integration & systems',
  release: 'Release & gate controls',
  other: 'Other',
};

export interface DataIncidentRecord {
  id: string;
  reference_number: string;
  reporter_id: string | null;
  discovered_at: string;
  category: IncidentCategory;
  description: string;
  containment_action: string;
  status: IncidentStatus;
  management_notes: string;
  management_notified_at: string | null;
  management_notified_by: string | null;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LessonLearnedRecord {
  id: string;
  title: string;
  category: string;
  what_happened: string;
  what_changed: string;
  owner_id: string | null;
  status: LessonLearnedStatus;
  incident_id: string | null;
  closed_by: string | null;
  closed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export function formatIncidentReference(incidentId: string): string {
  const clean = incidentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
  return clean ? `INC-${clean}` : 'INC-UNKNOWN';
}

export function generateIncidentReference(): string {
  const year = new Date().getUTCFullYear();
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `INC-${year}-${suffix}`;
}

export function canReportIncidentRole(role: string): boolean {
  return role === 'driver' || role === 'recruiter' || role === 'content_manager' || role === 'admin';
}

export function normalizeIncidentCategory(raw: string | null | undefined): IncidentCategory {
  const val = (raw ?? '').trim();
  if ((INCIDENT_CATEGORIES as readonly string[]).includes(val)) {
    return val as IncidentCategory;
  }
  return 'other';
}

export function normalizeIncidentStatus(raw: string | null | undefined): IncidentStatus {
  const val = (raw ?? '').trim();
  if ((INCIDENT_STATUSES as readonly string[]).includes(val)) {
    return val as IncidentStatus;
  }
  return 'new';
}

export function normalizeLessonLearnedStatus(raw: string | null | undefined): LessonLearnedStatus {
  const val = (raw ?? '').trim();
  if ((LESSONS_LEARNED_STATUSES as readonly string[]).includes(val)) {
    return val as LessonLearnedStatus;
  }
  return 'open';
}

export function mapDataIncidentRow(raw: Record<string, unknown>): DataIncidentRecord {
  const id = String(raw.id ?? '');
  const categoryRaw =
    typeof raw.affected_category === 'string'
      ? raw.affected_category
      : typeof raw.category === 'string'
        ? raw.category
        : 'other';

  const containmentRaw =
    typeof raw.containment_action === 'string'
      ? raw.containment_action
      : typeof raw.containment_taken === 'string'
        ? raw.containment_taken
        : '';

  const notesRaw =
    typeof raw.management_notes === 'string'
      ? raw.management_notes
      : typeof raw.notes === 'string'
        ? raw.notes
        : '';

  return {
    id,
    reference_number:
      typeof raw.reference_number === 'string' && raw.reference_number.trim()
        ? raw.reference_number
        : formatIncidentReference(id),
    reporter_id: (raw.reporter_id as string | null) ?? null,
    discovered_at: String(raw.discovered_at ?? raw.created_at ?? ''),
    category: normalizeIncidentCategory(categoryRaw),
    description: String(raw.description ?? ''),
    containment_action: containmentRaw,
    status: normalizeIncidentStatus(typeof raw.status === 'string' ? raw.status : null),
    management_notes: notesRaw,
    management_notified_at: (raw.management_notified_at as string | null) ?? null,
    management_notified_by: (raw.management_notified_by as string | null) ?? null,
    closed_by: (raw.closed_by as string | null) ?? null,
    closed_at: (raw.closed_at as string | null) ?? null,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? raw.created_at ?? ''),
  };
}

export function mapLessonLearnedRow(raw: Record<string, unknown>): LessonLearnedRecord {
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? ''),
    category: String(raw.category ?? 'other'),
    what_happened: String(raw.what_happened ?? ''),
    what_changed: String(raw.what_changed ?? ''),
    owner_id: (raw.owner_id as string | null) ?? null,
    status: normalizeLessonLearnedStatus(typeof raw.status === 'string' ? raw.status : null),
    incident_id:
      (raw.incident_id as string | null) ??
      (raw.related_incident_id as string | null) ??
      null,
    closed_by: (raw.closed_by as string | null) ?? null,
    closed_at: (raw.closed_at as string | null) ?? null,
    created_by: (raw.created_by as string | null) ?? null,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? raw.created_at ?? ''),
  };
}
