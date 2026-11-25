import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';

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
    .select('id, application_id, file_kind, original_filename, storage_path, scan_status')
    .eq('id', fileId)
    .eq('application_id', id)
    .maybeSingle();

  if (!fileRow) {
    return NextResponse.json({ error: 'Application file not found.' }, { status: 404 });
  }

  const { data: signed, error: signErr } = await admin.storage
    .from('applicant-files')
    .createSignedUrl(fileRow.storage_path, 60, {
      download: fileRow.original_filename,
    });

  if (signErr || !signed?.signedUrl) {
    return NextResponse.json(
      { error: signErr?.message || 'Unable to generate short-lived download link.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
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
      originalFilename: fileRow.original_filename,
      scanStatus: fileRow.scan_status,
      expiresInSeconds: 60,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    signedUrl: signed.signedUrl,
    filename: fileRow.original_filename,
    expiresInSeconds: 60,
  });
}
