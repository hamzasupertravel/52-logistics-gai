import crypto from 'node:crypto';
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
import { extractSafeExtension } from '@/lib/recruiting/files';

const uploadUrlSchema = z.object({
  token: z.string().min(32, 'Valid application session token required.'),
  purpose: z.enum(['resume', 'missing_item']).default('resume'),
  fileKind: z.enum(['resume', 'dot_medical_card', 'cdl_front', 'cdl_back']),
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
      p_key: `app_upload:${ip}`,
      p_max: 30,
      p_window_seconds: 3600,
    });
    if (allowed === false) {
      return NextResponse.json(
        { error: 'Too many file upload requests. Please wait before trying again.' },
        { status: 429 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = uploadUrlSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            'Invalid file upload parameters. Upload PDF, DOCX (resume only), JPG, PNG, or HEIC.',
        },
        { status: 400 }
      );
    }

    const { token, purpose, fileKind, originalFilename, mimeType, byteSize } = parsed.data;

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
      return NextResponse.json(
        { error: 'Upload session is invalid or expired.' },
        { status: 401 }
      );
    }

    const ext = extractSafeExtension(originalFilename, mimeType);
    const randomFilename = `${crypto.randomUUID()}.${ext}`;
    const storagePath = `applications/${tokenRow.application_id}/${randomFilename}`;

    const { data: signed, error: signErr } = await admin.storage
      .from('applicant-files')
      .createSignedUploadUrl(storagePath);

    if (signErr || !signed) {
      return NextResponse.json(
        { error: signErr?.message || 'Unable to create private signed upload URL.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      signedUrl: signed.signedUrl,
      uploadToken: signed.token,
      storagePath,
    });
  } catch (err) {
    console.error('Upload URL generation failed:', err);
    return NextResponse.json({ error: 'Unable to prepare file upload.' }, { status: 500 });
  }
}
