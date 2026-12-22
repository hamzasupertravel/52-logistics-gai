import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { verifyBucketObjectSignature } from '@/lib/recruiting/files';
import { recordAuditEvent } from '@/lib/audit';
import {
  DRIVER_DOCUMENT_MIME_TYPES,
  MAX_DRIVER_DOCUMENT_BYTES,
  todayInEastern,
  validateDocumentDates,
} from '@/lib/compliance/documents';
import {
  DOCUMENT_UPLOAD_NOT_CONFIGURED_ERROR,
  DRIVER_DOCUMENTS_BUCKET,
  getUploadTokenSecret,
  verifyDriverDocumentUploadId,
} from '@/lib/compliance/documents-server';

const confirmDocumentSchema = z.object({
  uploadId: z.string().min(10, 'Upload session identifier is required.'),
  documentTypeKey: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{2,40}$/, 'Invalid document type key.'),
  issueDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  expirationDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

const ALLOWED_DETECTED_MIMES = new Set<string>([
  ...DRIVER_DOCUMENT_MIME_TYPES,
  'image/heic-sequence',
  'image/heif-sequence',
]);

const CONFIRM_SELECT_COLUMNS =
  'id, driver_id, document_type_id, version, status, mime_type, byte_size, issue_date, expiration_date, uploaded_at';

interface DriverDocumentRowShape {
  id: string;
  driver_id: string;
  document_type_id: string;
  version: number;
  status: string;
  mime_type: string;
  byte_size: number;
  issue_date: string | null;
  expiration_date: string | null;
  uploaded_at: string;
}

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

function buildConfirmSuccessResponse(params: {
  row: DriverDocumentRowShape;
  documentTypeKey: string;
  isReplacement: boolean;
}) {
  const { row, documentTypeKey, isReplacement } = params;
  const message = isReplacement
    ? 'Replacement uploaded and waiting for review. Your existing verified document stays in force until management verifies the new version.'
    : 'Document uploaded and submitted for management review.';

  return NextResponse.json(
    {
      ok: true,
      isReplacement,
      message,
      document: {
        id: row.id,
        documentTypeKey,
        version: row.version,
        status: row.status,
        mimeType: row.mime_type,
        byteSize: row.byte_size,
        issueDate: row.issue_date,
        expirationDate: row.expiration_date,
        uploadedAt: row.uploaded_at,
      },
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}

async function findReplaySuccessResponse(
  admin: AdminClient,
  params: {
    storagePath: string;
    driverId: string;
    documentTypeKey: string;
  }
) {
  const { data: existingRow } = await admin
    .from('driver_documents')
    .select(CONFIRM_SELECT_COLUMNS)
    .eq('storage_path', params.storagePath)
    .eq('driver_id', params.driverId)
    .maybeSingle();

  if (!existingRow) {
    return null;
  }

  const { data: verifiedRow } = await admin
    .from('driver_documents')
    .select('id')
    .eq('driver_id', params.driverId)
    .eq('document_type_id', existingRow.document_type_id)
    .eq('status', 'verified')
    .limit(1)
    .maybeSingle();

  return buildConfirmSuccessResponse({
    row: existingRow as DriverDocumentRowShape,
    documentTypeKey: params.documentTypeKey,
    isReplacement: Boolean(verifiedRow && verifiedRow.id !== existingRow.id),
  });
}

async function removeOrphanIfUnreferenced(
  admin: AdminClient,
  params: {
    storagePath: string;
    driverId: string;
    documentTypeKey: string;
  }
) {
  const replayResponse = await findReplaySuccessResponse(admin, params);
  if (replayResponse) {
    return replayResponse;
  }
  await admin.storage.from(DRIVER_DOCUMENTS_BUCKET).remove([params.storagePath]);
  return null;
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['driver'], { requireMfa: false });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!getUploadTokenSecret()) {
    return NextResponse.json(
      { error: DOCUMENT_UPLOAD_NOT_CONFIGURED_ERROR },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Note: confirmDocumentSchema strips any client-supplied status/reviewer/verification fields.
  const parsed = confirmDocumentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid document confirmation request.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const driver = await ensureDriverRecord(session);
  if (!driver) {
    return NextResponse.json(
      { error: 'Driver profile not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const tokenResult = verifyDriverDocumentUploadId(parsed.data.uploadId);
  if (!tokenResult.ok) {
    return NextResponse.json(
      { error: tokenResult.error },
      {
        status: tokenResult.notConfigured ? 503 : 400,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  const tokenPayload = tokenResult.payload;
  if (tokenPayload.driverId !== driver.id) {
    return NextResponse.json(
      { error: 'Upload session does not belong to this driver.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (tokenPayload.documentTypeKey !== parsed.data.documentTypeKey) {
    return NextResponse.json(
      { error: 'Document type does not match this upload session.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const expectedPrefix = `drivers/${driver.id}/`;
  if (
    !tokenPayload.storagePath.startsWith(expectedPrefix) ||
    tokenPayload.storagePath.includes('..')
  ) {
    return NextResponse.json(
      { error: 'Invalid storage path.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Check for an already-confirmed row before any step that could delete the storage object.
  const preCheckReplayResponse = await findReplaySuccessResponse(admin, {
    storagePath: tokenPayload.storagePath,
    driverId: driver.id,
    documentTypeKey: tokenPayload.documentTypeKey,
  });
  if (preCheckReplayResponse) {
    return preCheckReplayResponse;
  }

  const { data: docType } = await admin
    .from('document_types')
    .select('id, key, name, requires_issue_date, requires_expiry, active')
    .eq('id', tokenPayload.documentTypeId)
    .eq('key', parsed.data.documentTypeKey)
    .maybeSingle();

  if (!docType || !docType.active) {
    const replayResponse = await removeOrphanIfUnreferenced(admin, {
      storagePath: tokenPayload.storagePath,
      driverId: driver.id,
      documentTypeKey: tokenPayload.documentTypeKey,
    });
    if (replayResponse) return replayResponse;
    return NextResponse.json(
      { error: 'Selected document type is not active.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Verify the uploaded object exists, size <= 10 MB, and magic-byte signature matches.
  // Orphan object is removed inside verifyBucketObjectSignature if size or signature fails.
  const signatureCheck = await verifyBucketObjectSignature({
    bucket: DRIVER_DOCUMENTS_BUCKET,
    storagePath: tokenPayload.storagePath,
    maxBytes: MAX_DRIVER_DOCUMENT_BYTES,
    allowedDetectedMimes: ALLOWED_DETECTED_MIMES,
    invalidSignatureError:
      'File signature verification failed. Upload only an authentic PDF, JPEG, PNG, HEIC, or HEIF file.',
  });

  if (!signatureCheck.ok) {
    return NextResponse.json(
      { error: signatureCheck.error },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const today = todayInEastern();
  const dateCheck = validateDocumentDates({
    today,
    requiresExpiry: Boolean(docType.requires_expiry),
    issueDate: parsed.data.issueDate,
    expirationDate: parsed.data.expirationDate,
  });

  if (!dateCheck.ok) {
    const replayResponse = await removeOrphanIfUnreferenced(admin, {
      storagePath: tokenPayload.storagePath,
      driverId: driver.id,
      documentTypeKey: docType.key,
    });
    if (replayResponse) return replayResponse;
    return NextResponse.json(
      { error: dateCheck.error },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: existingVerified } = await admin
    .from('driver_documents')
    .select('id')
    .eq('driver_id', driver.id)
    .eq('document_type_id', docType.id)
    .eq('status', 'verified')
    .limit(1)
    .maybeSingle();

  const isReplacement = Boolean(existingVerified);

  // Driver uploads always insert as pending_review; client-supplied status/review fields are never accepted.
  const { data: insertedRow, error: insertErr } = await admin
    .from('driver_documents')
    .insert({
      driver_id: driver.id,
      document_type_id: docType.id,
      status: 'pending_review',
      storage_path: tokenPayload.storagePath,
      original_filename: tokenPayload.originalFilename,
      mime_type: signatureCheck.detectedMime,
      byte_size: signatureCheck.byteSize,
      issue_date: dateCheck.issueDate,
      expiration_date: dateCheck.expirationDate,
      uploaded_by: session.userId,
    })
    .select(CONFIRM_SELECT_COLUMNS)
    .single();

  if (insertErr || !insertedRow) {
    if (insertErr?.code === '23505') {
      const replayResponse = await findReplaySuccessResponse(admin, {
        storagePath: tokenPayload.storagePath,
        driverId: driver.id,
        documentTypeKey: docType.key,
      });
      if (replayResponse) {
        return replayResponse;
      }

      return NextResponse.json(
        { error: 'Unable to save uploaded document record.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const fallbackReplay = await removeOrphanIfUnreferenced(admin, {
      storagePath: tokenPayload.storagePath,
      driverId: driver.id,
      documentTypeKey: docType.key,
    });
    if (fallbackReplay) {
      return fallbackReplay;
    }
    return NextResponse.json(
      { error: 'Unable to save uploaded document record.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'driver_document_uploaded',
    entityType: 'driver_documents',
    entityId: insertedRow.id,
    metadata: {
      documentTypeKey: docType.key,
      version: insertedRow.version,
    },
    ip,
  });

  return buildConfirmSuccessResponse({
    row: insertedRow as DriverDocumentRowShape,
    documentTypeKey: docType.key,
    isReplacement,
  });
}
