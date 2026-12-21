import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { buildWatermarkText, watermarkFile } from '@/lib/security/watermark';
import { getExtensionFromPath, MAX_WATERMARK_FILE_BYTES } from '@/lib/security/watermark-text';
import { DRIVER_DOCUMENTS_BUCKET } from '@/lib/compliance/documents-server';

function extensionFromMime(mime: string | null | undefined): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('pdf')) return 'pdf';
  if (m.includes('png')) return 'png';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('webp')) return 'webp';
  if (m.includes('heic')) return 'heic';
  if (m.includes('heif')) return 'heif';
  return '';
}

const INLINE_SAFE_CONTENT_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json(
      { error: 'Document not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Storage admin client unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: docRow } = await admin
    .from('driver_documents')
    .select(
      'id, driver_id, document_type_id, version, status, storage_path, original_filename, mime_type, byte_size, document_types(key)'
    )
    .eq('id', id)
    .maybeSingle();

  if (!docRow) {
    return NextResponse.json(
      { error: 'Document not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (typeof docRow.byte_size === 'number' && docRow.byte_size > MAX_WATERMARK_FILE_BYTES) {
    return NextResponse.json(
      { error: 'File exceeds the 15 MB download limit.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const docTypeRel = docRow.document_types as unknown as
    | { key?: string }
    | Array<{ key?: string }>
    | null;
  const docTypeKey =
    (Array.isArray(docTypeRel) ? docTypeRel[0]?.key : docTypeRel?.key) || 'document';

  const { data: blob, error: downloadErr } = await admin.storage
    .from(DRIVER_DOCUMENTS_BUCKET)
    .download(docRow.storage_path);

  if (downloadErr || !blob) {
    return NextResponse.json(
      { error: 'Unable to retrieve driver document file.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rawBytes = new Uint8Array(await blob.arrayBuffer());
  if (rawBytes.byteLength > MAX_WATERMARK_FILE_BYTES) {
    return NextResponse.json(
      { error: 'File exceeds the 15 MB download limit.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const extension =
    getExtensionFromPath(docRow.original_filename) ||
    getExtensionFromPath(docRow.storage_path) ||
    extensionFromMime(docRow.mime_type || blob.type);

  const viewerName = `${session.fullName || session.preferredName || session.email} (${session.role})`;
  const watermarkText = buildWatermarkText({
    fullName: viewerName,
    email: session.email,
    userId: session.userId,
  });

  const result = await watermarkFile({
    bytes: rawBytes,
    extension,
    text: watermarkText,
  });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (!result.ok) {
    const reasonCode = result.code || 'watermark_failed';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'driver_document_access_failed',
      entityType: 'driver_documents',
      entityId: docRow.id,
      metadata: {
        documentTypeKey: docTypeKey,
        version: docRow.version,
        reason: reasonCode,
      },
      ip,
    });

    if (result.code === 'pdf_unreadable') {
      return NextResponse.json(
        {
          error:
            'This PDF is password-protected or damaged and cannot be opened safely. Ask the driver to upload a new copy.',
        },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { error: result.reason },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'driver_document_accessed',
    entityType: 'driver_documents',
    entityId: docRow.id,
    metadata: {
      documentTypeKey: docTypeKey,
      version: docRow.version,
      status: docRow.status,
      watermarked: result.watermarked,
      ...(!result.watermarked && result.skippedReason
        ? { watermarkSkippedReason: result.skippedReason }
        : {}),
    },
    ip,
  });

  const outBytes = result.watermarked ? result.bytes : rawBytes;
  const contentType = result.watermarked
    ? result.contentType
    : docRow.mime_type || blob.type || 'application/octet-stream';
  const outExt =
    result.watermarked && result.outputExtension
      ? result.outputExtension
      : extension || extensionFromMime(contentType) || 'bin';
  const safeFilename = `${docTypeKey}-v${docRow.version}.${outExt}`;

  const wantsInline = request.nextUrl.searchParams.get('inline') === '1';
  const disposition =
    wantsInline && INLINE_SAFE_CONTENT_TYPES.has(contentType.toLowerCase())
      ? 'inline'
      : 'attachment';

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Disposition': `${disposition}; filename="${safeFilename}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };

  if (!result.watermarked && result.skippedReason) {
    headers['X-Watermark-Skipped'] = result.skippedReason;
  }

  return new NextResponse(Buffer.from(outBytes), {
    status: 200,
    headers,
  });
}
