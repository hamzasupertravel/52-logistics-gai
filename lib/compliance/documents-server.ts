import crypto from 'node:crypto';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  documentNeedsAction,
  documentState,
  extractLargestReminderInterval,
  requiredTypesForDriver,
  sortVersionsNewestFirst,
  todayInEastern,
  type DocumentComplianceState,
  type DocumentRequirementRecord,
  type DocumentTypeRecord,
  type DriverComplianceSubject,
  type DriverDocumentMimeType,
  type DriverDocumentRecord,
  type DriverDocumentStatus,
} from '@/lib/compliance/documents';
import {
  normalizeReleaseStatus,
  RELEASE_STATUS_LABELS,
  type ReleaseStatus,
} from '@/lib/domain/release-gate';
import { sanitizeCsvCell } from '@/lib/recruiting/validation';

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export const DRIVER_DOCUMENTS_BUCKET = 'driver-documents';
export const DOCUMENT_UPLOAD_NOT_CONFIGURED_ERROR = 'Document upload is not configured.';
const UPLOAD_ID_TTL_MS = 15 * 60 * 1000;
const MIN_DOCUMENT_UPLOAD_SECRET_LENGTH = 32;

export function hasDocumentUploadSecret(): boolean {
  const raw = process.env.DOCUMENT_UPLOAD_SECRET;
  return typeof raw === 'string' && raw.trim().length >= MIN_DOCUMENT_UPLOAD_SECRET_LENGTH;
}

export function getUploadTokenSecret(): string | null {
  const raw = process.env.DOCUMENT_UPLOAD_SECRET;
  const secret = typeof raw === 'string' ? raw.trim() : '';
  if (secret.length < MIN_DOCUMENT_UPLOAD_SECRET_LENGTH) {
    console.error('Document upload token signing error: secret missing or invalid.', {
      configured: secret.length > 0,
      minLength: MIN_DOCUMENT_UPLOAD_SECRET_LENGTH,
    });
    return null;
  }
  return secret;
}

export interface SignedUploadTokenPayload {
  v: 1;
  driverId: string;
  documentTypeId: string;
  documentTypeKey: string;
  storagePath: string;
  originalFilename: string;
  mimeType: DriverDocumentMimeType;
  byteSize: number;
  exp: number;
}

export function createDriverDocumentUploadId(
  payload: Omit<SignedUploadTokenPayload, 'v' | 'exp'>,
  ttlMs: number = UPLOAD_ID_TTL_MS
): { uploadId: string; expiresAt: string } {
  const secret = getUploadTokenSecret();
  if (!secret) {
    throw new Error(DOCUMENT_UPLOAD_NOT_CONFIGURED_ERROR);
  }
  const exp = Date.now() + ttlMs;
  const fullPayload: SignedUploadTokenPayload = {
    v: 1,
    ...payload,
    exp,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`driver_doc_upload:${body}`)
    .digest('base64url');
  return {
    uploadId: `${body}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyDriverDocumentUploadId(
  uploadId: string
):
  | { ok: true; payload: SignedUploadTokenPayload }
  | { ok: false; error: string; notConfigured?: boolean } {
  const secret = getUploadTokenSecret();
  if (!secret) {
    return { ok: false, error: DOCUMENT_UPLOAD_NOT_CONFIGURED_ERROR, notConfigured: true };
  }

  const parts = uploadId.split('.');
  if (parts.length !== 2) {
    return { ok: false, error: 'Upload session is invalid.' };
  }
  const [body, sig] = parts;
  if (!body || !sig) {
    return { ok: false, error: 'Upload session is invalid.' };
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`driver_doc_upload:${body}`)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Upload session signature is invalid.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, error: 'Upload session could not be read.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Upload session is malformed.' };
  }

  const p = parsed as Partial<SignedUploadTokenPayload>;
  if (
    p.v !== 1 ||
    typeof p.driverId !== 'string' ||
    typeof p.documentTypeId !== 'string' ||
    typeof p.documentTypeKey !== 'string' ||
    typeof p.storagePath !== 'string' ||
    typeof p.originalFilename !== 'string' ||
    typeof p.mimeType !== 'string' ||
    typeof p.byteSize !== 'number' ||
    typeof p.exp !== 'number'
  ) {
    return { ok: false, error: 'Upload session payload is incomplete.' };
  }

  if (Date.now() > p.exp) {
    return { ok: false, error: 'Upload session has expired. Start the upload again.' };
  }

  return { ok: true, payload: p as SignedUploadTokenPayload };
}

export interface PortalDocumentVersionSummary {
  id: string;
  version: number;
  status: DriverDocumentStatus;
  mimeType: string;
  byteSize: number;
  issueDate: string | null;
  expirationDate: string | null;
  uploadedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface PortalDocumentItem {
  documentTypeId: string;
  documentTypeKey: string;
  name: string;
  category: DocumentTypeRecord['category'];
  description: string;
  requiresIssueDate: boolean;
  requiresExpiry: boolean;
  mandatoryQualification: boolean;
  active: boolean;
  isRequired: boolean;
  state: DocumentComplianceState;
  daysLeft: number | null;
  expirationDate: string | null;
  issueDate: string | null;
  uploadedAt: string | null;
  rejectionReason: string | null;
  hasPendingReplacement: boolean;
  pendingUploadedAt: string | null;
  pendingDocumentId: string | null;
  effectiveDocumentId: string | null;
  latestDocumentId: string | null;
  needsAction: boolean;
  versions: PortalDocumentVersionSummary[];
}

export interface DriverDocumentsOverview {
  today: string;
  largestIntervalDays: number;
  actionNeededCount: number;
  items: PortalDocumentItem[];
}

export async function getDriverDocumentsOverview(
  admin: AdminClient,
  driver: DriverComplianceSubject | null
): Promise<DriverDocumentsOverview> {
  const today = todayInEastern();

  const [{ data: rawTypes }, { data: rawReqs }, { data: rawDocs }, { data: intervalSetting }] =
    await Promise.all([
      admin
        .from('document_types')
        .select(
          'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
        )
        .order('sort_order', { ascending: true }),
      admin
        .from('document_requirements')
        .select('id, document_type_id, scope, terminal_id, driver_id, active'),
      driver
        ? admin
            .from('driver_documents')
            .select(
              'id, driver_id, document_type_id, version, status, original_filename, mime_type, byte_size, issue_date, expiration_date, uploaded_by, uploaded_at, reviewed_by, reviewed_at, rejection_reason'
            )
            .eq('driver_id', driver.id)
            .order('version', { ascending: false })
        : Promise.resolve({ data: [] }),
      admin
        .from('settings')
        .select('value')
        .eq('key', 'document_reminder_intervals')
        .maybeSingle(),
    ]);

  const types = (rawTypes ?? []) as DocumentTypeRecord[];
  const reqs = (rawReqs ?? []) as DocumentRequirementRecord[];
  const docs = (rawDocs ?? []) as DriverDocumentRecord[];
  const largestIntervalDays = extractLargestReminderInterval(intervalSetting?.value);

  const typeById = new Map<string, DocumentTypeRecord>();
  for (const t of types) {
    typeById.set(t.id, t);
  }

  const requiredTypes = driver
    ? requiredTypesForDriver(reqs, driver, types)
    : types.filter((t) => t.active);
  const requiredIds = new Set(requiredTypes.map((t) => t.id));

  const docsByTypeId = new Map<string, DriverDocumentRecord[]>();
  for (const doc of docs) {
    const list = docsByTypeId.get(doc.document_type_id) ?? [];
    list.push(doc);
    docsByTypeId.set(doc.document_type_id, list);
  }

  // Include required types + any extra types the driver already uploaded
  const orderedTypes: DocumentTypeRecord[] = [...requiredTypes];
  for (const [typeId] of docsByTypeId) {
    if (!requiredIds.has(typeId)) {
      const extraType = typeById.get(typeId);
      if (extraType) {
        orderedTypes.push(extraType);
      }
    }
  }

  orderedTypes.sort((a, b) => {
    const aReq = requiredIds.has(a.id) ? 0 : 1;
    const bReq = requiredIds.has(b.id) ? 0 : 1;
    if (aReq !== bReq) return aReq - bReq;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.name.localeCompare(b.name);
  });

  const items: PortalDocumentItem[] = orderedTypes.map((docType) => {
    const versions = sortVersionsNewestFirst(docsByTypeId.get(docType.id) ?? []);
    const evaluation = documentState(docType, versions, today, largestIntervalDays);
    const hasPendingReplacement = Boolean(evaluation.effective && evaluation.pending);
    const displayDoc = evaluation.effective ?? evaluation.latest;
    const isRequired = requiredIds.has(docType.id);
    const needsAction = isRequired
      ? documentNeedsAction({
          state: evaluation.state,
          hasPendingReplacement,
        })
      : evaluation.state === 'rejected' ||
        (!hasPendingReplacement &&
          (evaluation.state === 'expired' || evaluation.state === 'expiring'));

    return {
      documentTypeId: docType.id,
      documentTypeKey: docType.key,
      name: docType.name,
      category: docType.category,
      description: docType.description,
      requiresIssueDate: Boolean(docType.requires_issue_date),
      requiresExpiry: Boolean(docType.requires_expiry),
      mandatoryQualification: Boolean(docType.mandatory_qualification),
      active: Boolean(docType.active),
      isRequired,
      state: evaluation.state,
      daysLeft: evaluation.daysLeft,
      expirationDate: displayDoc?.expiration_date ?? null,
      issueDate: displayDoc?.issue_date ?? null,
      uploadedAt: evaluation.latest?.uploaded_at ?? null,
      rejectionReason:
        evaluation.state === 'rejected' ? (evaluation.latest?.rejection_reason ?? null) : null,
      hasPendingReplacement,
      pendingUploadedAt: hasPendingReplacement ? (evaluation.pending?.uploaded_at ?? null) : null,
      pendingDocumentId: evaluation.pending?.id ?? null,
      effectiveDocumentId: evaluation.effective?.id ?? null,
      latestDocumentId: evaluation.latest?.id ?? null,
      needsAction,
      versions: versions.map((v) => ({
        id: v.id,
        version: v.version,
        status: v.status,
        mimeType: v.mime_type,
        byteSize: v.byte_size,
        issueDate: v.issue_date,
        expirationDate: v.expiration_date,
        uploadedAt: v.uploaded_at,
        reviewedAt: v.reviewed_at,
        rejectionReason: v.rejection_reason,
      })),
    };
  });

  const actionNeededCount = items.filter((item) => item.needsAction).length;

  return {
    today,
    largestIntervalDays,
    actionNeededCount,
    items,
  };
}

export interface AdminDriverDocumentRow {
  id: string;
  driverId: string;
  driverName: string;
  driverEmail: string;
  driverEmployeeCode: string | null;
  terminalId: string | null;
  terminalName: string;
  isFlex: boolean;
  documentTypeId: string;
  documentTypeKey: string;
  documentTypeName: string;
  requiresIssueDate: boolean;
  requiresExpiry: boolean;
  mandatoryQualification: boolean;
  version: number;
  status: DriverDocumentStatus;
  mimeType: string;
  byteSize: number;
  issueDate: string | null;
  expirationDate: string | null;
  uploadedAt: string;
  reviewedAt: string | null;
  reviewerName: string | null;
  rejectionReason: string | null;
  currentVerifiedDocument: {
    id: string;
    version: number;
    issueDate: string | null;
    expirationDate: string | null;
    reviewedAt: string | null;
  } | null;
}

export interface AdminDocumentTypeRow {
  id: string;
  key: string;
  name: string;
  category: DocumentTypeRecord['category'];
  description: string;
  requiresIssueDate: boolean;
  requiresExpiry: boolean;
  mandatoryQualification: boolean;
  active: boolean;
  sortOrder: number;
  activeRequirementCount: number;
}

export interface AdminDocumentRequirementRow {
  id: string;
  documentTypeId: string;
  documentTypeKey: string;
  documentTypeName: string;
  scope: DocumentRequirementRecord['scope'];
  terminalId: string | null;
  terminalCode: string | null;
  terminalName: string | null;
  driverId: string | null;
  driverName: string | null;
  driverEmail: string | null;
  active: boolean;
  createdAt: string | null;
}

export interface AdminDriverOption {
  id: string;
  name: string;
  email: string;
  employeeCode: string | null;
  terminalName: string;
  isFlex: boolean;
}

export interface AdminTerminalOption {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export const ADMIN_DOCUMENTS_PAGE_SIZE = 25;

function pickSingleRel<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export async function getAdminDriverDocumentsList(
  admin: AdminClient,
  params: {
    status?: 'pending_review' | 'all' | 'verified' | 'rejected' | 'superseded';
    driverId?: string | null;
    typeKey?: string | null;
    page?: number;
  }
): Promise<{
  items: AdminDriverDocumentRow[];
  total: number;
  pendingCount: number;
  page: number;
  pageSize: number;
}> {
  const status = params.status || 'pending_review';
  const page = Math.max(1, Math.floor(params.page || 1));
  const pageSize = ADMIN_DOCUMENTS_PAGE_SIZE;

  const [docsRes, typesRes, driversRes, profilesRes, terminalsRes] = await Promise.all([
    admin
      .from('driver_documents')
      .select(
        'id, driver_id, document_type_id, version, status, mime_type, byte_size, issue_date, expiration_date, uploaded_at, reviewed_by, reviewed_at, rejection_reason'
      )
      .order('uploaded_at', { ascending: status === 'pending_review' }),
    admin
      .from('document_types')
      .select(
        'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
      ),
    admin
      .from('drivers')
      .select('id, employee_code, terminal_id, is_flex, terminals(name), profiles(full_name, email)'),
    admin.from('profiles').select('id, full_name, email'),
    admin.from('terminals').select('id, code, name'),
  ]);

  const allDocs = (docsRes.data ?? []) as Array<{
    id: string;
    driver_id: string;
    document_type_id: string;
    version: number;
    status: DriverDocumentStatus;
    mime_type: string;
    byte_size: number;
    issue_date: string | null;
    expiration_date: string | null;
    uploaded_at: string;
    reviewed_by: string | null;
    reviewed_at: string | null;
    rejection_reason: string | null;
  }>;

  const typeById = new Map<string, DocumentTypeRecord>();
  for (const t of (typesRes.data ?? []) as DocumentTypeRecord[]) {
    typeById.set(t.id, t);
  }

  const terminalById = new Map<string, { id: string; code: string; name: string }>();
  for (const t of (terminalsRes.data ?? []) as Array<{ id: string; code: string; name: string }>) {
    terminalById.set(t.id, t);
  }

  const profileById = new Map<string, { id: string; full_name: string | null; email: string | null }>();
  for (const p of (profilesRes.data ?? []) as Array<{
    id: string;
    full_name: string | null;
    email: string | null;
  }>) {
    profileById.set(p.id, p);
  }

  const driverById = new Map<
    string,
    {
      id: string;
      employeeCode: string | null;
      terminalId: string | null;
      terminalName: string;
      isFlex: boolean;
      name: string;
      email: string;
    }
  >();

  for (const d of (driversRes.data ?? []) as Array<{
    id: string;
    employee_code: string | null;
    terminal_id: string | null;
    is_flex: boolean;
    terminals: { name?: string | null } | Array<{ name?: string | null }> | null;
    profiles:
      | { full_name?: string | null; email?: string | null }
      | Array<{ full_name?: string | null; email?: string | null }>
      | null;
  }>) {
    const prof = pickSingleRel(d.profiles) ?? profileById.get(d.id) ?? null;
    const term = pickSingleRel(d.terminals) ?? (d.terminal_id ? terminalById.get(d.terminal_id) : null);
    driverById.set(d.id, {
      id: d.id,
      employeeCode: d.employee_code ?? null,
      terminalId: d.terminal_id ?? null,
      terminalName: term?.name || 'Terminal not assigned yet',
      isFlex: Boolean(d.is_flex),
      name: prof?.full_name || prof?.email || 'Driver',
      email: prof?.email || '',
    });
  }

  // Track currently verified doc per (driver_id, document_type_id) for replacement comparison
  const verifiedByPair = new Map<
    string,
    {
      id: string;
      version: number;
      issueDate: string | null;
      expirationDate: string | null;
      reviewedAt: string | null;
    }
  >();
  let pendingCount = 0;

  for (const doc of allDocs) {
    if (doc.status === 'pending_review') {
      pendingCount += 1;
    }
    if (doc.status === 'verified') {
      verifiedByPair.set(`${doc.driver_id}:${doc.document_type_id}`, {
        id: doc.id,
        version: doc.version,
        issueDate: doc.issue_date ?? null,
        expirationDate: doc.expiration_date ?? null,
        reviewedAt: doc.reviewed_at ?? null,
      });
    }
  }

  let filtered = allDocs;
  if (status !== 'all') {
    filtered = filtered.filter((d) => d.status === status);
  }
  if (params.driverId) {
    filtered = filtered.filter((d) => d.driver_id === params.driverId);
  }
  if (params.typeKey) {
    filtered = filtered.filter((d) => typeById.get(d.document_type_id)?.key === params.typeKey);
  }

  // Ensure deterministic ordering: pending_review oldest first, others newest first
  filtered = [...filtered].sort((a, b) => {
    const tA = String(a.uploaded_at || '');
    const tB = String(b.uploaded_at || '');
    return status === 'pending_review' ? tA.localeCompare(tB) : tB.localeCompare(tA);
  });

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  const pageSlice = filtered.slice(start, start + pageSize);

  const items: AdminDriverDocumentRow[] = pageSlice.map((doc) => {
    const dt = typeById.get(doc.document_type_id);
    const drv = driverById.get(doc.driver_id);
    const reviewer = doc.reviewed_by ? profileById.get(doc.reviewed_by) : null;
    const currentVerified = verifiedByPair.get(`${doc.driver_id}:${doc.document_type_id}`) ?? null;
    return {
      id: doc.id,
      driverId: doc.driver_id,
      driverName: drv?.name || 'Unknown Driver',
      driverEmail: drv?.email || '',
      driverEmployeeCode: drv?.employeeCode ?? null,
      terminalId: drv?.terminalId ?? null,
      terminalName: drv?.terminalName || 'Terminal not assigned yet',
      isFlex: Boolean(drv?.isFlex),
      documentTypeId: doc.document_type_id,
      documentTypeKey: dt?.key || 'unknown',
      documentTypeName: dt?.name || 'Unknown Document',
      requiresIssueDate: Boolean(dt?.requires_issue_date),
      requiresExpiry: Boolean(dt?.requires_expiry),
      mandatoryQualification: Boolean(dt?.mandatory_qualification),
      version: doc.version,
      status: doc.status,
      mimeType: doc.mime_type,
      byteSize: doc.byte_size,
      issueDate: doc.issue_date ?? null,
      expirationDate: doc.expiration_date ?? null,
      uploadedAt: doc.uploaded_at,
      reviewedAt: doc.reviewed_at ?? null,
      reviewerName: reviewer ? reviewer.full_name || reviewer.email || null : null,
      rejectionReason: doc.rejection_reason ?? null,
      currentVerifiedDocument:
        currentVerified && currentVerified.id !== doc.id ? currentVerified : null,
    };
  });

  return {
    items,
    total,
    pendingCount,
    page,
    pageSize,
  };
}

export async function getAdminDocumentTypesList(
  admin: AdminClient
): Promise<AdminDocumentTypeRow[]> {
  const [{ data: rawTypes }, { data: rawReqs }] = await Promise.all([
    admin
      .from('document_types')
      .select(
        'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
      )
      .order('sort_order', { ascending: true }),
    admin.from('document_requirements').select('document_type_id, active'),
  ]);

  const activeCounts = new Map<string, number>();
  for (const r of (rawReqs ?? []) as Array<{ document_type_id: string; active: boolean }>) {
    if (r.active) {
      activeCounts.set(r.document_type_id, (activeCounts.get(r.document_type_id) ?? 0) + 1);
    }
  }

  return ((rawTypes ?? []) as DocumentTypeRecord[])
    .sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    })
    .map((t) => ({
      id: t.id,
      key: t.key,
      name: t.name,
      category: t.category,
      description: t.description,
      requiresIssueDate: Boolean(t.requires_issue_date),
      requiresExpiry: Boolean(t.requires_expiry),
      mandatoryQualification: Boolean(t.mandatory_qualification),
      active: Boolean(t.active),
      sortOrder: Number(t.sort_order ?? 100),
      activeRequirementCount: activeCounts.get(t.id) ?? 0,
    }));
}

export async function getAdminDocumentRequirementsList(
  admin: AdminClient,
  options: { includeInactive?: boolean } = {}
): Promise<AdminDocumentRequirementRow[]> {
  const [{ data: rawReqs }, { data: rawTypes }, { data: rawTerminals }, { data: rawProfiles }] =
    await Promise.all([
      admin
        .from('document_requirements')
        .select('id, document_type_id, scope, terminal_id, driver_id, active, created_at'),
      admin.from('document_types').select('id, key, name'),
      admin.from('terminals').select('id, code, name'),
      admin.from('profiles').select('id, full_name, email'),
    ]);

  const typeById = new Map<string, { key: string; name: string }>();
  for (const t of (rawTypes ?? []) as Array<{ id: string; key: string; name: string }>) {
    typeById.set(t.id, t);
  }

  const terminalById = new Map<string, { code: string; name: string }>();
  for (const t of (rawTerminals ?? []) as Array<{ id: string; code: string; name: string }>) {
    terminalById.set(t.id, t);
  }

  const profileById = new Map<string, { full_name: string | null; email: string | null }>();
  for (const p of (rawProfiles ?? []) as Array<{
    id: string;
    full_name: string | null;
    email: string | null;
  }>) {
    profileById.set(p.id, p);
  }

  let reqs = (rawReqs ?? []) as Array<{
    id: string;
    document_type_id: string;
    scope: DocumentRequirementRecord['scope'];
    terminal_id: string | null;
    driver_id: string | null;
    active: boolean;
    created_at?: string | null;
  }>;

  if (!options.includeInactive) {
    reqs = reqs.filter((r) => r.active);
  }

  return reqs.map((r) => {
    const dt = typeById.get(r.document_type_id);
    const term = r.terminal_id ? terminalById.get(r.terminal_id) : null;
    const drv = r.driver_id ? profileById.get(r.driver_id) : null;
    return {
      id: r.id,
      documentTypeId: r.document_type_id,
      documentTypeKey: dt?.key || 'unknown',
      documentTypeName: dt?.name || 'Unknown Document',
      scope: r.scope,
      terminalId: r.terminal_id ?? null,
      terminalCode: term?.code ?? null,
      terminalName: term?.name ?? null,
      driverId: r.driver_id ?? null,
      driverName: drv ? drv.full_name || drv.email || null : null,
      driverEmail: drv?.email ?? null,
      active: Boolean(r.active),
      createdAt: r.created_at ?? null,
    };
  });
}

export async function getAdminDriverDocumentHistory(
  admin: AdminClient,
  driverId: string
): Promise<{
  driver: {
    id: string;
    name: string;
    email: string;
    employeeCode: string | null;
    terminalId: string | null;
    terminalName: string;
    isFlex: boolean;
  };
  today: string;
  largestIntervalDays: number;
  items: PortalDocumentItem[];
  history: AdminDriverDocumentRow[];
} | null> {
  const { data: driverRow } = await admin
    .from('drivers')
    .select('id, employee_code, terminal_id, is_flex, terminals(name), profiles(full_name, email)')
    .eq('id', driverId)
    .maybeSingle();

  if (!driverRow) return null;

  const prof = pickSingleRel(
    driverRow.profiles as unknown as
      | { full_name?: string | null; email?: string | null }
      | Array<{ full_name?: string | null; email?: string | null }>
      | null
  );
  const term = pickSingleRel(
    driverRow.terminals as unknown as
      | { name?: string | null }
      | Array<{ name?: string | null }>
      | null
  );

  const driverInfo = {
    id: driverRow.id as string,
    name: prof?.full_name || prof?.email || 'Driver',
    email: prof?.email || '',
    employeeCode: (driverRow.employee_code as string | null) ?? null,
    terminalId: (driverRow.terminal_id as string | null) ?? null,
    terminalName: term?.name || 'Terminal not assigned yet',
    isFlex: Boolean(driverRow.is_flex),
  };

  const [overview, docsRes, typesRes, profilesRes] = await Promise.all([
    getDriverDocumentsOverview(admin, {
      id: driverInfo.id,
      terminal_id: driverInfo.terminalId,
      is_flex: driverInfo.isFlex,
    }),
    admin
      .from('driver_documents')
      .select(
        'id, driver_id, document_type_id, version, status, mime_type, byte_size, issue_date, expiration_date, uploaded_at, reviewed_by, reviewed_at, rejection_reason'
      )
      .eq('driver_id', driverInfo.id)
      .order('uploaded_at', { ascending: false }),
    admin
      .from('document_types')
      .select(
        'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
      ),
    admin.from('profiles').select('id, full_name, email'),
  ]);

  const typeById = new Map<string, DocumentTypeRecord>();
  for (const t of (typesRes.data ?? []) as DocumentTypeRecord[]) {
    typeById.set(t.id, t);
  }

  const profileById = new Map<string, { full_name: string | null; email: string | null }>();
  for (const p of (profilesRes.data ?? []) as Array<{
    id: string;
    full_name: string | null;
    email: string | null;
  }>) {
    profileById.set(p.id, p);
  }

  const allDocs = (docsRes.data ?? []) as Array<{
    id: string;
    driver_id: string;
    document_type_id: string;
    version: number;
    status: DriverDocumentStatus;
    mime_type: string;
    byte_size: number;
    issue_date: string | null;
    expiration_date: string | null;
    uploaded_at: string;
    reviewed_by: string | null;
    reviewed_at: string | null;
    rejection_reason: string | null;
  }>;

  const verifiedByTypeId = new Map<
    string,
    {
      id: string;
      version: number;
      issueDate: string | null;
      expirationDate: string | null;
      reviewedAt: string | null;
    }
  >();
  for (const doc of allDocs) {
    if (doc.status === 'verified') {
      verifiedByTypeId.set(doc.document_type_id, {
        id: doc.id,
        version: doc.version,
        issueDate: doc.issue_date ?? null,
        expirationDate: doc.expiration_date ?? null,
        reviewedAt: doc.reviewed_at ?? null,
      });
    }
  }

  const history: AdminDriverDocumentRow[] = allDocs.map((doc) => {
    const dt = typeById.get(doc.document_type_id);
    const reviewer = doc.reviewed_by ? profileById.get(doc.reviewed_by) : null;
    const currentVerified = verifiedByTypeId.get(doc.document_type_id) ?? null;
    return {
      id: doc.id,
      driverId: doc.driver_id,
      driverName: driverInfo.name,
      driverEmail: driverInfo.email,
      driverEmployeeCode: driverInfo.employeeCode,
      terminalId: driverInfo.terminalId,
      terminalName: driverInfo.terminalName,
      isFlex: driverInfo.isFlex,
      documentTypeId: doc.document_type_id,
      documentTypeKey: dt?.key || 'unknown',
      documentTypeName: dt?.name || 'Unknown Document',
      requiresIssueDate: Boolean(dt?.requires_issue_date),
      requiresExpiry: Boolean(dt?.requires_expiry),
      mandatoryQualification: Boolean(dt?.mandatory_qualification),
      version: doc.version,
      status: doc.status,
      mimeType: doc.mime_type,
      byteSize: doc.byte_size,
      issueDate: doc.issue_date ?? null,
      expirationDate: doc.expiration_date ?? null,
      uploadedAt: doc.uploaded_at,
      reviewedAt: doc.reviewed_at ?? null,
      reviewerName: reviewer ? reviewer.full_name || reviewer.email || null : null,
      rejectionReason: doc.rejection_reason ?? null,
      currentVerifiedDocument:
        currentVerified && currentVerified.id !== doc.id ? currentVerified : null,
    };
  });

  return {
    driver: driverInfo,
    today: overview.today,
    largestIntervalDays: overview.largestIntervalDays,
    items: overview.items,
    history,
  };
}

export type ExpiringComplianceCategory =
  | 'expired'
  | 'expiring'
  | 'pending_over_3_days'
  | 'upload_required';

export const EXPIRING_CATEGORY_LABELS: Record<ExpiringComplianceCategory, string> = {
  expired: 'Expired',
  expiring: 'Expiring within 90 days',
  pending_over_3_days: 'Pending review > 3 days',
  upload_required: 'Required not uploaded',
};

export interface ExpiringComplianceItem {
  id: string;
  category: ExpiringComplianceCategory;
  driverId: string;
  driverName: string;
  driverEmail: string;
  terminalId: string | null;
  terminalName: string;
  isFlex: boolean;
  documentTypeId: string;
  documentTypeKey: string;
  documentTypeName: string;
  mandatoryQualification: boolean;
  documentId: string | null;
  documentStatus: DriverDocumentStatus | null;
  expirationDate: string | null;
  daysLeft: number | null;
  uploadedAt: string | null;
  daysPending: number | null;
  releaseStatus: ReleaseStatus;
  releaseFlowHref: string;
  documentsHref: string;
}

export interface ExpiringComplianceSummary {
  today: string;
  counts: {
    expired: number;
    expiring: number;
    pendingOver3Days: number;
    uploadRequired: number;
    total: number;
  };
  items: ExpiringComplianceItem[];
}

const EXPIRING_WINDOW_DAYS = 90;
const PENDING_STALE_MS = 3 * 24 * 60 * 60 * 1000;

export async function getAdminExpiringComplianceRows(
  admin: AdminClient,
  params: {
    terminalId?: string | null;
    typeKey?: string | null;
    now?: Date;
  } = {}
): Promise<ExpiringComplianceSummary> {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const today = todayInEastern(now);

  const [driversRes, typesRes, reqsRes, docsRes, gatesRes] = await Promise.all([
    admin
      .from('drivers')
      .select('id, terminal_id, is_flex, disabled_at, terminals(name), profiles(full_name, email, account_status)'),
    admin
      .from('document_types')
      .select(
        'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
      )
      .order('sort_order', { ascending: true }),
    admin
      .from('document_requirements')
      .select('id, document_type_id, scope, terminal_id, driver_id, active'),
    admin
      .from('driver_documents')
      .select(
        'id, driver_id, document_type_id, version, status, original_filename, mime_type, byte_size, issue_date, expiration_date, uploaded_by, uploaded_at, reviewed_by, reviewed_at, rejection_reason'
      )
      .order('version', { ascending: false }),
    admin.from('driver_release_gates').select('driver_id, status'),
  ]);

  const types = (typesRes.data ?? []) as DocumentTypeRecord[];
  const reqs = (reqsRes.data ?? []) as DocumentRequirementRecord[];
  const docs = (docsRes.data ?? []) as DriverDocumentRecord[];

  const typeById = new Map<string, DocumentTypeRecord>();
  for (const t of types) {
    typeById.set(t.id, t);
  }

  const releaseStatusByDriver = new Map<string, ReleaseStatus>();
  for (const g of (gatesRes.data ?? []) as Array<{ driver_id: string; status: string | null }>) {
    if (g.driver_id) {
      releaseStatusByDriver.set(g.driver_id, normalizeReleaseStatus(g.status));
    }
  }

  const docsByDriverAndType = new Map<string, DriverDocumentRecord[]>();
  const uploadedTypeIdsByDriver = new Map<string, Set<string>>();
  for (const doc of docs) {
    const key = `${doc.driver_id}:${doc.document_type_id}`;
    const list = docsByDriverAndType.get(key) ?? [];
    list.push(doc);
    docsByDriverAndType.set(key, list);

    const typeSet = uploadedTypeIdsByDriver.get(doc.driver_id) ?? new Set<string>();
    typeSet.add(doc.document_type_id);
    uploadedTypeIdsByDriver.set(doc.driver_id, typeSet);
  }

  const items: ExpiringComplianceItem[] = [];

  for (const d of (driversRes.data ?? []) as Array<{
    id: string;
    terminal_id: string | null;
    is_flex: boolean;
    disabled_at: string | null;
    terminals: { name?: string | null } | Array<{ name?: string | null }> | null;
    profiles:
      | { full_name?: string | null; email?: string | null; account_status?: string | null }
      | Array<{ full_name?: string | null; email?: string | null; account_status?: string | null }>
      | null;
  }>) {
    if (d.disabled_at) continue;
    const prof = pickSingleRel(d.profiles);
    if (prof?.account_status === 'inactive_disabled') continue;
    const term = pickSingleRel(d.terminals);

    const driverSubject: DriverComplianceSubject = {
      id: d.id,
      terminal_id: d.terminal_id ?? null,
      is_flex: Boolean(d.is_flex),
    };

    if (params.terminalId && params.terminalId !== 'all') {
      if (params.terminalId === '__flex__') {
        if (!driverSubject.is_flex) continue;
      } else if (params.terminalId === '__unassigned__') {
        if (driverSubject.terminal_id || driverSubject.is_flex) continue;
      } else if (driverSubject.terminal_id !== params.terminalId) {
        continue;
      }
    }

    const driverName = prof?.full_name || prof?.email || 'Driver';
    const driverEmail = prof?.email || '';
    const terminalName = driverSubject.is_flex
      ? 'Flex (multi-terminal)'
      : term?.name || 'Terminal not assigned yet';
    const releaseStatus = releaseStatusByDriver.get(d.id) ?? 'not_released';

    const requiredTypes = requiredTypesForDriver(reqs, driverSubject, types);
    const requiredIds = new Set(requiredTypes.map((t) => t.id));
    const considerTypeIds = new Set<string>(requiredIds);
    for (const tid of uploadedTypeIdsByDriver.get(d.id) ?? []) {
      considerTypeIds.add(tid);
    }

    for (const typeId of considerTypeIds) {
      const docType = typeById.get(typeId);
      if (!docType) continue;
      if (params.typeKey && params.typeKey !== 'all' && docType.key !== params.typeKey) {
        continue;
      }

      const versions = sortVersionsNewestFirst(docsByDriverAndType.get(`${d.id}:${typeId}`) ?? []);
      const evaluation = documentState(docType, versions, today, EXPIRING_WINDOW_DAYS);
      const releaseFlowHref = `/admin/drivers?driverId=${encodeURIComponent(d.id)}`;
      const documentsHref = `/admin/drivers/${encodeURIComponent(d.id)}/documents`;

      if (evaluation.effective && (evaluation.state === 'expired' || evaluation.state === 'expiring')) {
        items.push({
          id: `${d.id}:${typeId}:${evaluation.state}`,
          category: evaluation.state,
          driverId: d.id,
          driverName,
          driverEmail,
          terminalId: driverSubject.terminal_id,
          terminalName,
          isFlex: driverSubject.is_flex,
          documentTypeId: docType.id,
          documentTypeKey: docType.key,
          documentTypeName: docType.name,
          mandatoryQualification: Boolean(docType.mandatory_qualification),
          documentId: evaluation.effective.id,
          documentStatus: evaluation.effective.status,
          expirationDate: evaluation.effective.expiration_date,
          daysLeft: evaluation.daysLeft,
          uploadedAt: evaluation.effective.uploaded_at,
          daysPending: null,
          releaseStatus,
          releaseFlowHref,
          documentsHref,
        });
      }

      if (evaluation.pending) {
        const uploadedMs = Date.parse(evaluation.pending.uploaded_at);
        if (Number.isFinite(uploadedMs) && nowMs - uploadedMs > PENDING_STALE_MS) {
          const daysPending = Math.floor((nowMs - uploadedMs) / 86_400_000);
          items.push({
            id: `${d.id}:${typeId}:pending:${evaluation.pending.id}`,
            category: 'pending_over_3_days',
            driverId: d.id,
            driverName,
            driverEmail,
            terminalId: driverSubject.terminal_id,
            terminalName,
            isFlex: driverSubject.is_flex,
            documentTypeId: docType.id,
            documentTypeKey: docType.key,
            documentTypeName: docType.name,
            mandatoryQualification: Boolean(docType.mandatory_qualification),
            documentId: evaluation.pending.id,
            documentStatus: evaluation.pending.status,
            expirationDate: evaluation.pending.expiration_date,
            daysLeft: null,
            uploadedAt: evaluation.pending.uploaded_at,
            daysPending,
            releaseStatus,
            releaseFlowHref,
            documentsHref,
          });
        }
      }

      if (requiredIds.has(typeId) && versions.length === 0) {
        items.push({
          id: `${d.id}:${typeId}:upload_required`,
          category: 'upload_required',
          driverId: d.id,
          driverName,
          driverEmail,
          terminalId: driverSubject.terminal_id,
          terminalName,
          isFlex: driverSubject.is_flex,
          documentTypeId: docType.id,
          documentTypeKey: docType.key,
          documentTypeName: docType.name,
          mandatoryQualification: Boolean(docType.mandatory_qualification),
          documentId: null,
          documentStatus: null,
          expirationDate: null,
          daysLeft: null,
          uploadedAt: null,
          daysPending: null,
          releaseStatus,
          releaseFlowHref,
          documentsHref,
        });
      }
    }
  }

  const categoryOrder: Record<ExpiringComplianceCategory, number> = {
    expired: 0,
    expiring: 1,
    pending_over_3_days: 2,
    upload_required: 3,
  };

  items.sort((a, b) => {
    const orderDiff = categoryOrder[a.category] - categoryOrder[b.category];
    if (orderDiff !== 0) return orderDiff;
    if (a.category === 'expired' || a.category === 'expiring') {
      const aDays = a.daysLeft ?? 9999;
      const bDays = b.daysLeft ?? 9999;
      if (aDays !== bDays) return aDays - bDays;
    }
    if (a.category === 'pending_over_3_days') {
      const aWait = a.daysPending ?? 0;
      const bWait = b.daysPending ?? 0;
      if (aWait !== bWait) return bWait - aWait;
    }
    const nameDiff = a.driverName.localeCompare(b.driverName);
    if (nameDiff !== 0) return nameDiff;
    return a.documentTypeName.localeCompare(b.documentTypeName);
  });

  const counts = {
    expired: items.filter((i) => i.category === 'expired').length,
    expiring: items.filter((i) => i.category === 'expiring').length,
    pendingOver3Days: items.filter((i) => i.category === 'pending_over_3_days').length,
    uploadRequired: items.filter((i) => i.category === 'upload_required').length,
    total: items.length,
  };

  return { today, counts, items };
}

export function buildExpiringComplianceCsv(items: readonly ExpiringComplianceItem[]): string {
  const headers = [
    'Category',
    'Driver Name',
    'Driver Email',
    'Terminal',
    'Document Type',
    'Mandatory',
    'Expiration Date',
    'Days Left',
    'Days Pending',
    'Uploaded At',
    'Release Status',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const item of items) {
    lines.push(
      [
        EXPIRING_CATEGORY_LABELS[item.category],
        item.driverName,
        item.driverEmail,
        item.terminalName,
        item.documentTypeName,
        item.mandatoryQualification ? 'Yes' : 'No',
        item.expirationDate ?? '',
        item.daysLeft !== null ? String(item.daysLeft) : '',
        item.daysPending !== null ? String(item.daysPending) : '',
        item.uploadedAt ?? '',
        RELEASE_STATUS_LABELS[item.releaseStatus] ?? item.releaseStatus,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}


