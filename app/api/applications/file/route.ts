import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken } from '@/lib/security/tokens';
import { recordAuditEvent } from '@/lib/audit';
import type { ApplicationStatus } from '@/lib/domain/rules';

const TERMINAL_STATUSES = new Set<ApplicationStatus>([
  'hired',
  'rejected',
  'fadv_not_cleared',
  'withdrawn',
  'archived',
]);

const deleteFileSchema = z.object({
  token: z.string().min(32),
  purpose: z.enum(['resume', 'missing_item']).default('resume'),
  fileId: z.string().uuid(),
});

export async function DELETE(request: NextRequest) {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Storage service unavailable.' }, { status: 503 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { data: allowed } = await admin.rpc('check_rate_limit', {
      p_key: `app_upload_delete:${ip}`,
      p_max: 40,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json({ error: 'Too many file change requests.' }, { status: 429 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = deleteFileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid file removal request.' }, { status: 400 });
    }

    const { token, purpose, fileId } = parsed.data;
    const tokenHash = hashToken(token);

    const { data: tokenRow } = await admin
      .from('resume_tokens')
      .select('id, application_id, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('purpose', purpose)
      .maybeSingle();

    if (
      !tokenRow ||
      tokenRow.revoked_at ||
      new Date(tokenRow.expires_at).getTime() <= Date.now()
    ) {
      return NextResponse.json({ error: 'Session is invalid or expired.' }, { status: 401 });
    }

    const { data: appRow } = await admin
      .from('applications')
      .select('id, status')
      .eq('id', tokenRow.application_id)
      .maybeSingle();

    if (!appRow) {
      return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
    }

    if (purpose === 'resume' && appRow.status !== 'incomplete') {
      return NextResponse.json(
        { error: 'Submitted applications cannot remove uploaded files.' },
        { status: 409 }
      );
    }

    if (purpose === 'missing_item' && TERMINAL_STATUSES.has(appRow.status as ApplicationStatus)) {
      return NextResponse.json(
        { error: 'Closed applications cannot modify uploaded files.' },
        { status: 409 }
      );
    }

    const { data: fileRow } = await admin
      .from('application_files')
      .select('id, file_kind, storage_path, original_filename')
      .eq('id', fileId)
      .eq('application_id', tokenRow.application_id)
      .maybeSingle();

    if (!fileRow) {
      return NextResponse.json({ error: 'Uploaded file not found.' }, { status: 404 });
    }

    await admin.storage.from('applicant-files').remove([fileRow.storage_path]);

    const { error: deleteErr } = await admin
      .from('application_files')
      .delete()
      .eq('id', fileRow.id)
      .eq('application_id', tokenRow.application_id);

    if (deleteErr) {
      return NextResponse.json(
        { error: deleteErr.message || 'Unable to remove uploaded file.' },
        { status: 500 }
      );
    }

    await recordAuditEvent({
      action: 'applicant_file_removed',
      entityType: 'application_files',
      entityId: fileRow.id,
      metadata: {
        applicationId: tokenRow.application_id,
        fileKind: fileRow.file_kind,
      },
      ip,
    });

    return NextResponse.json({ ok: true, deletedId: fileRow.id });
  } catch (err) {
    console.error('File delete failed:', err);
    return NextResponse.json({ error: 'Unable to remove uploaded file.' }, { status: 500 });
  }
}
