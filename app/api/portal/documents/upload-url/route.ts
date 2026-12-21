import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { extractSafeExtension, sanitizeStorageFilename } from '@/lib/recruiting/files';
import { resolveUploadMimeType } from '@/lib/recruiting/validation';
import {
  DRIVER_DOCUMENT_MIME_TYPES,
  MAX_DRIVER_DOCUMENT_BYTES,
  type DriverDocumentMimeType,
} from '@/lib/compliance/documents';
import {
  createDriverDocumentUploadId,
  DOCUMENT_UPLOAD_NOT_CONFIGURED_ERROR,
  DRIVER_DOCUMENTS_BUCKET,
  getUploadTokenSecret,
} from '@/lib/compliance/documents-server';

const uploadUrlSchema = z.object({
  documentTypeKey: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{2,40}$/, 'Invalid document type key.'),
  filename: z.string().trim().min(1, 'Select a file to upload.').max(160),
  mimeType: z.string().trim().max(160),
  byteSize: z
    .number()
    .int()
    .positive('File must not be empty.')
    .max(MAX_DRIVER_DOCUMENT_BYTES, 'Files must be 10 MB or smaller.'),
});

function isAllowedDriverDocMime(mime: string): mime is DriverDocumentMimeType {
  return (DRIVER_DOCUMENT_MIME_TYPES as readonly string[]).includes(mime);
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['driver'], { requireMfa: false });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Storage service unavailable.' },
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

  const parsed = uploadUrlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          'Invalid upload request. Upload a PDF, JPG, PNG, HEIC, or HEIF file up to 10 MB.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { documentTypeKey, filename, mimeType, byteSize } = parsed.data;
  const resolvedMime = resolveUploadMimeType({ name: filename, type: mimeType });
  if (!isAllowedDriverDocMime(resolvedMime)) {
    return NextResponse.json(
      {
        error:
          'Unsupported file format. Upload only a PDF, JPEG, PNG, HEIC, or HEIF file.',
      },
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

  const { data: allowed } = await admin.rpc('check_rate_limit', {
    p_key: `driver_doc_upload:${driver.id}`,
    p_max: 20,
    p_window_seconds: 3600,
  });
  if (allowed === false) {
    return NextResponse.json(
      { error: 'Too many document upload requests. Wait up to an hour and try again.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: docType } = await admin
    .from('document_types')
    .select('id, key, name, active')
    .eq('key', documentTypeKey)
    .maybeSingle();

  if (!docType || !docType.active) {
    return NextResponse.json(
      { error: 'Selected document type is not active.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const ext =
    resolvedMime === 'image/heif'
      ? 'heif'
      : extractSafeExtension(filename, resolvedMime);
  const storagePath = `drivers/${driver.id}/${crypto.randomUUID()}.${ext}`;

  const { data: signed, error: signErr } = await admin.storage
    .from(DRIVER_DOCUMENTS_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (signErr || !signed) {
    return NextResponse.json(
      { error: 'Unable to prepare private document upload.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { uploadId, expiresAt } = createDriverDocumentUploadId({
    driverId: driver.id,
    documentTypeId: docType.id,
    documentTypeKey: docType.key,
    storagePath,
    originalFilename: sanitizeStorageFilename(filename),
    mimeType: resolvedMime,
    byteSize,
  });

  return NextResponse.json(
    {
      ok: true,
      uploadId,
      signedUrl: signed.signedUrl,
      uploadToken: signed.token,
      storagePath,
      resolvedMimeType: resolvedMime,
      expiresAt,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
