import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { buildWatermarkText, watermarkFile } from '@/lib/security/watermark';
import {
  getExtensionFromPath,
  MAX_WATERMARK_FILE_BYTES,
  sanitizeDownloadFilename,
} from '@/lib/security/watermark-text';

function extensionFromMime(mime: string | null | undefined): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('pdf')) return 'pdf';
  if (m.includes('png')) return 'png';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpeg';
  if (m.includes('webp')) return 'webp';
  if (m.includes('heic')) return 'heic';
  if (m.includes('heif')) return 'heif';
  return '';
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; fileId: string }> }
) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id, fileId } = await context.params;
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(fileId).success) {
    return NextResponse.json({ error: 'Invalid file or application identifier.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Storage admin client unavailable.' }, { status: 503 });
  }

  const { data: fileRow } = await admin
    .from('application_files')
    .select('id, application_id, file_kind, original_filename, mime_type, byte_size, storage_path, scan_status')
    .eq('id', fileId)
    .eq('application_id', id)
    .maybeSingle();

  if (!fileRow) {
    return NextResponse.json({ error: 'Application file not found.' }, { status: 404 });
  }

  if (typeof fileRow.byte_size === 'number' && fileRow.byte_size > MAX_WATERMARK_FILE_BYTES) {
    return NextResponse.json(
      { error: 'File exceeds the 15 MB download limit.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: blob, error: downloadErr } = await admin.storage
    .from('applicant-files')
    .download(fileRow.storage_path);

  if (downloadErr || !blob) {
    return NextResponse.json(
      { error: downloadErr?.message || 'Unable to retrieve application file.' },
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
    getExtensionFromPath(fileRow.original_filename) ||
    getExtensionFromPath(fileRow.storage_path) ||
    extensionFromMime(fileRow.mime_type || blob.type);

  const watermarkText = buildWatermarkText({
    fullName: session.fullName || session.preferredName,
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
      action: 'recruiter_file_access_failed',
      entityType: 'application_files',
      entityId: fileRow.id,
      metadata: {
        applicationId: id,
        fileKind: fileRow.file_kind,
        reason: reasonCode,
      },
      ip,
    });

    if (result.code === 'pdf_unreadable') {
      return NextResponse.json(
        {
          error:
            'This PDF is password-protected or damaged and cannot be opened safely. Ask the applicant to upload a new copy.',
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
    action: 'recruiter_accessed_application_file',
    entityType: 'application_files',
    entityId: fileRow.id,
    metadata: {
      applicationId: id,
      fileKind: fileRow.file_kind,
      scanStatus: fileRow.scan_status,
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
    : fileRow.mime_type || blob.type || 'application/octet-stream';
  let safeFilename = sanitizeDownloadFilename(
    fileRow.original_filename,
    `application-file.${extension || 'bin'}`
  );
  if (result.watermarked && result.outputExtension) {
    safeFilename = /\.[^.]+$/.test(safeFilename)
      ? safeFilename.replace(/\.[^.]+$/, `.${result.outputExtension}`)
      : `${safeFilename}.${result.outputExtension}`;
  }

  return new NextResponse(Buffer.from(outBytes), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${safeFilename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
