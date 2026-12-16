import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken } from '@/lib/security/tokens';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
  RESUME_UPLOAD_MIME_TYPES,
} from '@/lib/recruiting/validation';
import {
  sanitizeStorageFilename,
  verifyUploadedFileSignature,
} from '@/lib/recruiting/files';
import { recordAuditEvent } from '@/lib/audit';

const confirmUploadSchema = z.object({
  token: z.string().min(32),
  purpose: z.enum(['resume', 'missing_item']).default('resume'),
  fileKind: z.enum(['resume', 'dot_medical_card', 'cdl_front', 'cdl_back']),
  storagePath: z.string().min(10).max(240),
  originalFilename: z.string().trim().min(1).max(160),
  mimeType: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
  byteSize: z.number().int().positive().max(MAX_APPLICATION_FILE_BYTES),
});

export async function POST(request: NextRequest) {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Storage service unavailable.' }, { status: 503 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { data: allowed } = await admin.rpc('check_rate_limit', {
      p_key: `app_upload_confirm:${ip}`,
      p_max: 40,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json({ error: 'Too many upload confirmation requests.' }, { status: 429 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = confirmUploadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid file metadata.' }, { status: 400 });
    }

    const { token, purpose, fileKind, storagePath, originalFilename, mimeType, byteSize } = parsed.data;

    if (fileKind === 'resume') {
      if (originalFilename.toLowerCase().endsWith('.doc')) {
        return NextResponse.json(
          { error: 'Older Word (.doc) files are not accepted for résumés. Save it as PDF or .docx first.' },
          { status: 400 }
        );
      }
      if (!(RESUME_UPLOAD_MIME_TYPES as readonly string[]).includes(mimeType)) {
        return NextResponse.json(
          { error: 'Unsupported format for Resume. Upload only a PDF or Word (.docx) file.' },
          { status: 400 }
        );
      }
      if (byteSize > MAX_RESUME_FILE_BYTES) {
        return NextResponse.json(
          { error: 'Resume files must be 10 MB or smaller.' },
          { status: 400 }
        );
      }
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      originalFilename.toLowerCase().endsWith('.doc')
    ) {
      return NextResponse.json(
        { error: 'Upload CDL and DOT medical card documents as PDF, JPG, PNG, or HEIC images.' },
        { status: 400 }
      );
    }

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
      return NextResponse.json({ error: 'Upload session is invalid or expired.' }, { status: 401 });
    }

    // Strict path confinement check: ensure uploaded object belongs to this application_id
    const expectedPrefix = `applications/${tokenRow.application_id}/`;
    if (!storagePath.startsWith(expectedPrefix) || storagePath.includes('..')) {
      return NextResponse.json({ error: 'Invalid storage path.' }, { status: 403 });
    }

    const signatureCheck = await verifyUploadedFileSignature({
      storagePath,
      declaredMimeType: mimeType,
      fileKind,
    });

    if (!signatureCheck.ok) {
      return NextResponse.json({ error: signatureCheck.error }, { status: 400 });
    }

    const safeOriginalName = sanitizeStorageFilename(originalFilename);
    const { data: fileRow, error: insertErr } = await admin
      .from('application_files')
      .insert({
        application_id: tokenRow.application_id,
        file_kind: fileKind,
        original_filename: safeOriginalName,
        storage_path: storagePath,
        mime_type: signatureCheck.detectedMime,
        byte_size: signatureCheck.byteSize,
        sha256: signatureCheck.sha256,
        scan_status: signatureCheck.scanStatus,
      })
      .select('id, file_kind, original_filename, mime_type, byte_size, scan_status, uploaded_at')
      .single();

    if (insertErr || !fileRow) {
      return NextResponse.json(
        { error: insertErr?.message || 'Unable to record verified file.' },
        { status: 500 }
      );
    }

    await recordAuditEvent({
      action: 'applicant_file_uploaded_verified',
      entityType: 'application_files',
      entityId: fileRow.id,
      metadata: {
        applicationId: tokenRow.application_id,
        fileKind,
        mimeType: signatureCheck.detectedMime,
        byteSize: signatureCheck.byteSize,
        scanStatus: signatureCheck.scanStatus,
      },
      ip,
    });

    return NextResponse.json({ ok: true, file: fileRow });
  } catch (err) {
    console.error('Upload confirmation failed:', err);
    return NextResponse.json({ error: 'Unable to confirm uploaded file.' }, { status: 500 });
  }
}
