export const GATE_KEYS = [
  'employment_onboarding',
  'driver_qualification',
  'screening_clearance',
  'training',
  'credentials_access',
  'vehicle_systems',
] as const;

export type ReleaseGateKey = (typeof GATE_KEYS)[number];

export const GATE_KEY_LABELS: Record<ReleaseGateKey, string> = {
  employment_onboarding: 'Employment/onboarding',
  driver_qualification: 'Driver qualification',
  screening_clearance: 'Screening/clearance',
  training: 'Training',
  credentials_access: 'Credentials/access',
  vehicle_systems: 'Vehicle/systems',
};

export const RELEASE_STATUSES = [
  'not_released',
  'released',
  'restricted',
  'suspended',
  'pending_investigation',
] as const;

export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export const RELEASE_STATUS_LABELS: Record<ReleaseStatus, string> = {
  not_released: 'Not released',
  released: 'Released to service',
  restricted: 'Restricted',
  suspended: 'Suspended',
  pending_investigation: 'Pending investigation',
};

export const REASON_CATEGORIES = [
  'qualification',
  'training',
  'clearance',
  'credential',
  'fitness',
  'safety',
  'security',
  'administrative',
  'other',
] as const;

export type ReasonCategory = (typeof REASON_CATEGORIES)[number];

export const REASON_CATEGORY_LABELS: Record<ReasonCategory, string> = {
  qualification: 'Qualification',
  training: 'Training',
  clearance: 'Clearance',
  credential: 'Credential',
  fitness: 'Fitness',
  safety: 'Safety',
  security: 'Security',
  administrative: 'Administrative',
  other: 'Other',
};

export interface ReleaseGateItemRecord {
  driver_id: string;
  gate_key: ReleaseGateKey;
  verified: boolean;
  evidence_reference: string;
  verified_by: string | null;
  verified_at: string | null;
}

export interface ReleaseGateRecord {
  driver_id: string;
  release_status: ReleaseStatus;
  release_scope: string;
  limitations: string;
  reason_category: ReasonCategory | null;
  released_by: string | null;
  released_at: string | null;
  status_changed_by: string | null;
  status_changed_at: string | null;
  updated_at?: string | null;
}

export function normalizeReleaseStatus(
  raw: string | null | undefined
): ReleaseStatus {
  const value = (raw ?? '').trim();
  if ((RELEASE_STATUSES as readonly string[]).includes(value)) {
    return value as ReleaseStatus;
  }
  return 'not_released';
}

export function normalizeReasonCategory(
  raw: string | null | undefined
): ReasonCategory | null {
  const value = (raw ?? '').trim();
  if ((REASON_CATEGORIES as readonly string[]).includes(value)) {
    return value as ReasonCategory;
  }
  return null;
}

export function canRelease(
  items: ReadonlyArray<Pick<ReleaseGateItemRecord, 'gate_key' | 'verified'>> | null | undefined
): boolean {
  if (!items || items.length === 0) return false;
  const verifiedKeys = new Set<string>();
  for (const item of items) {
    if (item && item.verified === true) {
      verifiedKeys.add(item.gate_key);
    }
  }
  return GATE_KEYS.every((key) => verifiedKeys.has(key));
}

export function isAccessRestrictedStatus(
  status: ReleaseStatus | string | null | undefined
): boolean {
  return (
    status === 'restricted' ||
    status === 'suspended' ||
    status === 'pending_investigation'
  );
}

export function createDefaultGateRecord(driverId: string): ReleaseGateRecord {
  return {
    driver_id: driverId,
    release_status: 'not_released',
    release_scope: '',
    limitations: '',
    reason_category: null,
    released_by: null,
    released_at: null,
    status_changed_by: null,
    status_changed_at: null,
    updated_at: null,
  };
}

export function mapReleaseGateRow(
  driverId: string,
  raw: Record<string, unknown> | null | undefined
): ReleaseGateRecord {
  if (!raw) {
    return createDefaultGateRecord(driverId);
  }
  const rawStatus =
    typeof raw.release_status === 'string'
      ? raw.release_status
      : typeof raw.status === 'string'
        ? raw.status
        : 'not_released';

  return {
    driver_id: String(raw.driver_id || driverId),
    release_status: normalizeReleaseStatus(rawStatus),
    release_scope: String(raw.release_scope ?? ''),
    limitations: String(raw.limitations ?? ''),
    reason_category: normalizeReasonCategory(
      typeof raw.reason_category === 'string' ? raw.reason_category : null
    ),
    released_by: (raw.released_by as string | null) ?? null,
    released_at: (raw.released_at as string | null) ?? null,
    status_changed_by: (raw.status_changed_by as string | null) ?? null,
    status_changed_at: (raw.status_changed_at as string | null) ?? null,
    updated_at: (raw.updated_at as string | null) ?? null,
  };
}

export function mapReleaseGateItemRow(
  driverId: string,
  raw: Record<string, unknown>
): ReleaseGateItemRecord | null {
  const key = String(raw.gate_key ?? '');
  if (!(GATE_KEYS as readonly string[]).includes(key)) {
    return null;
  }
  return {
    driver_id: String(raw.driver_id || driverId),
    gate_key: key as ReleaseGateKey,
    verified: Boolean(raw.verified),
    evidence_reference: String(raw.evidence_reference ?? ''),
    verified_by: (raw.verified_by as string | null) ?? null,
    verified_at: (raw.verified_at as string | null) ?? null,
  };
}

export function orderGateItems(
  driverId: string,
  rows: ReadonlyArray<Record<string, unknown> | ReleaseGateItemRecord>
): ReleaseGateItemRecord[] {
  const byKey = new Map<ReleaseGateKey, ReleaseGateItemRecord>();
  for (const row of rows) {
    const mapped = mapReleaseGateItemRow(driverId, row as unknown as Record<string, unknown>);
    if (mapped) {
      byKey.set(mapped.gate_key, mapped);
    }
  }
  return GATE_KEYS.map(
    (gateKey) =>
      byKey.get(gateKey) ?? {
        driver_id: driverId,
        gate_key: gateKey,
        verified: false,
        evidence_reference: '',
        verified_by: null,
        verified_at: null,
      }
  );
}
