import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { recordAuditEvent } from '@/lib/audit';
import { DRIVER_DOCUMENTS_BUCKET } from '@/lib/compliance/documents-server';

function extensionForDocument(mimeType: string, storagePath: string): string {
  const m = mimeType.toLowerCase();
  if (m === 'application/pdf') return 'pdf';
  if (m === 'image/jpeg') return 'jpg';
  if (m === 'image/png') return 'png';
  if (m === 'image/heic') return 'heic';
  if (m === 'image/heif') return 'heif';
  const dot = storagePath.lastIndexOf('.');
  if (dot !== -1) {
    const candidate = storagePath.slice(dot + 1).replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (candidate) return candidate;
  }
  return 'bin';
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['driver'], { requireMfa: false });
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
      { error: 'Storage service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const driver = await ensureDriverRecord(session);
  if (!driver) {
    return NextResponse.json(
      { error: 'Document not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: docRow } = await admin
    .from('driver_documents')
    .select(
      'id, driver_id, document_type_id, version, status, storage_path, mime_type, document_types(key)'
    )
    .eq('id', id)
    .maybeSingle();

  if (!docRow || docRow.driver_id !== driver.id) {
    return NextResponse.json(
      { error: 'Document not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: blob, error: downloadErr } = await admin.storage
    .from(DRIVER_DOCUMENTS_BUCKET)
    .download(docRow.storage_path);

  if (downloadErr || !blob) {
    return NextResponse.json(
      { error: 'Document file not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const docTypeRel = docRow.document_types as unknown as
    | { key?: string }
    | Array<{ key?: string }>
    | null;
  const docTypeKey =
    (Array.isArray(docTypeRel) ? docTypeRel[0]?.key : docTypeRel?.key) || 'document';

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'driver_document_downloaded_by_owner',
    entityType: 'driver_documents',
    entityId: docRow.id,
    metadata: {
      documentTypeKey: docTypeKey,
      version: docRow.version,
      status: docRow.status,
    },
    ip,
  });

  const buffer = Buffer.from(await blob.arrayBuffer());
  const contentType = docRow.mime_type || blob.type || 'application/octet-stream';
  const ext = extensionForDocument(contentType, docRow.storage_path);
  const safeDownloadName = `${docTypeKey}-v${docRow.version}.${ext}`;

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${safeDownloadName}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
