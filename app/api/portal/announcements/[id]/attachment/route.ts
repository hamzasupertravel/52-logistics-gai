import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';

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

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'announcement_attachment_downloaded',
    entityType: 'announcements',
    entityId: announcement.id,
    ip,
  });

  const rawExt = announcement.attachment_path.split('.').pop()?.toLowerCase() || 'pdf';
  const ext = ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(rawExt) ? rawExt : 'pdf';
  const contentType =
    ext === 'png'
      ? 'image/png'
      : ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : ext === 'webp'
          ? 'image/webp'
          : 'application/pdf';

  const arrayBuffer = await blob.arrayBuffer();
  return new NextResponse(Buffer.from(arrayBuffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="52logistics-announcement-${id.slice(0, 8)}.${ext}"`,
      'Cache-Control': 'no-store',
    },
  });
}
