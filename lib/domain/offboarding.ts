export const OFFBOARDING_REASON_CATEGORIES = [
  'resignation',
  'end_of_contract',
  'performance',
  'safety',
  'security',
  'qualification',
  'administrative',
  'other',
] as const;

export type OffboardingReasonCategory = (typeof OFFBOARDING_REASON_CATEGORIES)[number];

export const OFFBOARDING_REASON_LABELS: Record<OffboardingReasonCategory, string> = {
  resignation: 'Resignation',
  end_of_contract: 'End of contract',
  performance: 'Performance',
  safety: 'Safety',
  security: 'Security',
  qualification: 'Qualification',
  administrative: 'Administrative',
  other: 'Other',
};

export const OFFBOARDING_CASE_STATUSES = ['open', 'closed'] as const;
export type OffboardingCaseStatus = (typeof OFFBOARDING_CASE_STATUSES)[number];

export const OFFBOARDING_ITEM_STATUSES = [
  'open',
  'returned',
  'revoked',
  'not_applicable',
] as const;

export type OffboardingItemStatus = (typeof OFFBOARDING_ITEM_STATUSES)[number];

export const OFFBOARDING_ITEM_STATUS_LABELS: Record<OffboardingItemStatus, string> = {
  open: 'Escalated (Open)',
  returned: 'Returned',
  revoked: 'Revoked',
  not_applicable: 'Not applicable',
};

export const OFFBOARDING_ITEM_KINDS = [
  'company_badge',
  'third_party_credential',
  'keys_access_devices',
  'scanner_phone',
  'documents',
  'vehicle_assignment',
  'downstream_account',
  'other_property',
] as const;

export type OffboardingItemKind = (typeof OFFBOARDING_ITEM_KINDS)[number];

export interface DefaultOffboardingItemTemplate {
  item_kind: OffboardingItemKind;
  label: string;
}

export const DEFAULT_OFFBOARDING_ITEMS: ReadonlyArray<DefaultOffboardingItemTemplate> = [
  { item_kind: 'company_badge', label: 'Company badge' },
  { item_kind: 'third_party_credential', label: 'Third-party credentials/badges' },
  { item_kind: 'keys_access_devices', label: 'Keys and access devices' },
  { item_kind: 'scanner_phone', label: 'Scanner/phone' },
  { item_kind: 'documents', label: 'Documents' },
  { item_kind: 'vehicle_assignment', label: 'Vehicle/asset assignment' },
  { item_kind: 'downstream_account', label: 'Motive account disabled' },
  { item_kind: 'downstream_account', label: 'Whip Around account disabled' },
  { item_kind: 'downstream_account', label: 'MyFleetAI/Linehaul Central account disabled' },
  { item_kind: 'downstream_account', label: 'Trip Buddy/AVR/gate access removed' },
  { item_kind: 'other_property', label: 'Other property' },
] as const;

export interface OffboardingCaseRecord {
  id: string;
  user_id: string;
  reason_category: OffboardingReasonCategory;
  effective_at: string;
  status: OffboardingCaseStatus;
  started_by: string | null;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OffboardingItemRecord {
  id: string;
  case_id: string;
  item_kind: OffboardingItemKind;
  label: string;
  status: OffboardingItemStatus;
  note: string;
  resolved_by: string | null;
  resolved_at: string | null;
  sort_order: number;
}

export function isOffboardingReasonCategory(value: string): value is OffboardingReasonCategory {
  return (OFFBOARDING_REASON_CATEGORIES as readonly string[]).includes(value);
}

export function normalizeOffboardingReasonCategory(
  raw: string | null | undefined
): OffboardingReasonCategory {
  const val = (raw ?? '').trim();
  return isOffboardingReasonCategory(val) ? val : 'other';
}

export function normalizeOffboardingItemStatus(
  raw: string | null | undefined
): OffboardingItemStatus {
  const val = (raw ?? '').trim();
  if ((OFFBOARDING_ITEM_STATUSES as readonly string[]).includes(val)) {
    return val as OffboardingItemStatus;
  }
  return 'open';
}

export function normalizeOffboardingItemKind(
  raw: string | null | undefined
): OffboardingItemKind {
  const val = (raw ?? '').trim();
  if ((OFFBOARDING_ITEM_KINDS as readonly string[]).includes(val)) {
    return val as OffboardingItemKind;
  }
  return 'other_property';
}

export function isOffboardingItemResolved(status: OffboardingItemStatus | string): boolean {
  return status === 'returned' || status === 'revoked' || status === 'not_applicable';
}

export function canCloseOffboardingCase(
  items: ReadonlyArray<Pick<OffboardingItemRecord, 'status'>> | null | undefined
): boolean {
  if (!items || items.length === 0) return false;
  return items.every((item) => isOffboardingItemResolved(item.status));
}

export function mapOffboardingCaseRow(raw: Record<string, unknown>): OffboardingCaseRecord {
  const statusRaw = String(raw.status ?? 'open').trim();
  return {
    id: String(raw.id ?? ''),
    user_id: String(raw.user_id ?? ''),
    reason_category: normalizeOffboardingReasonCategory(
      typeof raw.reason_category === 'string' ? raw.reason_category : null
    ),
    effective_at: String(raw.effective_at ?? raw.created_at ?? ''),
    status: statusRaw === 'closed' ? 'closed' : 'open',
    started_by:
      (raw.started_by as string | null) ??
      (raw.initiated_by as string | null) ??
      (raw.created_by as string | null) ??
      null,
    closed_by: (raw.closed_by as string | null) ?? null,
    closed_at: (raw.closed_at as string | null) ?? null,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? raw.created_at ?? ''),
  };
}

export function mapOffboardingItemRow(
  raw: Record<string, unknown>,
  fallbackIndex = 0
): OffboardingItemRecord {
  const kindRaw =
    typeof raw.item_kind === 'string'
      ? raw.item_kind
      : typeof raw.item_type === 'string'
        ? raw.item_type
        : typeof raw.category === 'string'
          ? raw.category
          : 'other_property';
  const labelRaw =
    typeof raw.label === 'string'
      ? raw.label
      : typeof raw.title === 'string'
        ? raw.title
        : typeof raw.item_label === 'string'
          ? raw.item_label
          : '';
  const noteRaw =
    typeof raw.note === 'string'
      ? raw.note
      : typeof raw.notes === 'string'
        ? raw.notes
        : '';

  return {
    id: String(raw.id ?? ''),
    case_id: String(raw.case_id ?? ''),
    item_kind: normalizeOffboardingItemKind(kindRaw),
    label: labelRaw,
    status: normalizeOffboardingItemStatus(
      typeof raw.status === 'string' ? raw.status : null
    ),
    note: noteRaw,
    resolved_by: (raw.resolved_by as string | null) ?? null,
    resolved_at: (raw.resolved_at as string | null) ?? null,
    sort_order: typeof raw.sort_order === 'number' ? raw.sort_order : fallbackIndex,
  };
}
