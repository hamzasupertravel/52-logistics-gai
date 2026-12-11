import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';
import {
  buildWatermarkText,
  getExtensionFromPath,
  watermarkFile,
} from '@/lib/security/watermark';

const FALLBACK_CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid announcement identifier.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: announcement } = await admin
    .from('announcements')
    .select('id, title, attachment_path, status, terminal_ids')
    .eq('id', id)
    .maybeSingle();

  if (!announcement || !announcement.attachment_path || announcement.status !== 'approved') {
    return NextResponse.json({ error: 'Announcement attachment not found.' }, { status: 404 });
  }

  if (session.role === 'driver') {
    const driverRecord = await ensureDriverRecord(session);
    if (
      !terminalApplies(announcement.terminal_ids as string[] | null, driverRecord?.terminal_id)
    ) {
      return NextResponse.json({ error: 'Announcement attachment not found.' }, { status: 404 });
    }
  }

  const { data: blob, error } = await admin.storage
    .from('portal-documents')
    .download(announcement.attachment_path);

  if (error || !blob) {
    return NextResponse.json({ error: 'Unable to retrieve attachment.' }, { status: 404 });
  }

  const rawBytes = new Uint8Array(await blob.arrayBuffer());
  const rawExt = getExtensionFromPath(announcement.attachment_path);
  const safeExt = (rawExt || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
  const watermarkText = buildWatermarkText({
    fullName: session.fullName || session.preferredName,
    email: session.email,
    userId: session.userId,
  });

  const result = await watermarkFile({
    bytes: rawBytes,
    extension: rawExt,
    text: watermarkText,
  });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (!result.ok) {
    const reasonCode = result.code || 'watermark_failed';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'announcement_attachment_download_failed',
      entityType: 'announcements',
      entityId: announcement.id,
      metadata: {
        reason: reasonCode,
      },
      ip,
    });
    return NextResponse.json(
      { error: result.reason },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'announcement_attachment_downloaded',
    entityType: 'announcements',
    entityId: announcement.id,
    metadata: {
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
    : blob.type || FALLBACK_CONTENT_TYPES[safeExt] || 'application/octet-stream';
  const outExt = result.watermarked && result.outputExtension ? result.outputExtension : safeExt;

  return new NextResponse(Buffer.from(outBytes), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="52logistics-announcement-${id.slice(0, 8)}.${outExt}"`,
      'Cache-Control': 'no-store',
    },
  });
}
