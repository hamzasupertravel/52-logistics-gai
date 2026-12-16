/**
 * Server-side résumé autofill route.
 *
 * The résumé is downloaded from private storage and read inside our own server
 * code using deterministic parsers only. It is NEVER sent to any third-party AI,
 * LLM, or external API, and extracted text/values are never stored or logged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken } from '@/lib/security/tokens';
import { recordAuditEvent } from '@/lib/audit';
import { getApplyRuntimeConfig } from '@/lib/recruiting/config';
import { readResumeText } from '@/lib/recruiting/resume-text';
import { extractResumeFields } from '@/lib/recruiting/resume-extract';

export const runtime = 'nodejs';
export const maxDuration = 30;

const AUTOFILL_REQUEST_SCHEMA = z.object({
  token: z.string().min(32, 'Valid application session token required.').max(200),
  purpose: z.enum(['resume', 'missing_item']).default('resume'),
});

const READ_FAILED_GENERIC_MESSAGE =
  "We couldn't read this résumé automatically. Please complete the form yourself — your résumé is still attached to your application.";

const READ_FAILED_NO_TEXT_MESSAGE =
  "We couldn't read this résumé automatically because it looks like a scanned image with no selectable text. Please complete the form yourself — your résumé is still attached to your application.";

function jsonNoStore(body: unknown, status: number = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const config = await getApplyRuntimeConfig();
    if (config.resumeAutofillEnabled !== true) {
      return jsonNoStore({ error: 'Not found.' }, 404);
    }

    const admin = createSupabaseAdminClient();
    if (!admin) {
      return jsonNoStore({ error: 'Storage service unavailable.' }, 503);
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const { data: ipAllowed } = await admin.rpc('check_rate_limit', {
      p_key: `autofill_ip:${ip}`,
      p_max: 20,
      p_window_seconds: 3600,
    });
    if (ipAllowed === false) {
      return jsonNoStore(
        { error: 'Too many autofill requests from this connection. Please wait and try again later.' },
        429
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonNoStore({ error: 'Invalid JSON request body.' }, 400);
    }

    const parsed = AUTOFILL_REQUEST_SCHEMA.safeParse(body);
    if (!parsed.success) {
      return jsonNoStore(
        { error: parsed.error.issues[0]?.message || 'Invalid autofill request parameters.' },
        400
      );
    }

    const { token, purpose } = parsed.data;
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
      return jsonNoStore({ error: 'Upload session is invalid or expired.' }, 401);
    }

    const { data: appAllowed } = await admin.rpc('check_rate_limit', {
      p_key: `autofill_app:${tokenRow.application_id}`,
      p_max: 5,
      p_window_seconds: 3600,
    });
    if (appAllowed === false) {
      return jsonNoStore(
        { error: 'Too many autofill requests for this application. Please wait and try again later.' },
        429
      );
    }

    const { data: resumeFile } = await admin
      .from('application_files')
      .select('id, storage_path, mime_type, uploaded_at')
      .eq('application_id', tokenRow.application_id)
      .eq('file_kind', 'resume')
      .order('uploaded_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!resumeFile) {
      return jsonNoStore({ error: 'Upload your résumé first.' }, 409);
    }

    const { data: blob, error: downloadError } = await admin.storage
      .from('applicant-files')
      .download(resumeFile.storage_path);

    if (downloadError || !blob) {
      await recordAuditEvent({
        action: 'resume_autofill_run',
        entityType: 'applications',
        entityId: tokenRow.application_id,
        metadata: {
          outcome: 'unreadable',
          fieldsFound: 0,
          employersFound: 0,
        },
        ip,
      });
      return jsonNoStore({
        ok: false,
        reason: 'unreadable',
        message: READ_FAILED_GENERIC_MESSAGE,
      });
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const readRes = await readResumeText({
      buffer,
      mimeType: resumeFile.mime_type,
    });

    if (!readRes.ok) {
      await recordAuditEvent({
        action: 'resume_autofill_run',
        entityType: 'applications',
        entityId: tokenRow.application_id,
        metadata: {
          outcome: readRes.reason,
          fieldsFound: 0,
          employersFound: 0,
        },
        ip,
      });

      return jsonNoStore({
        ok: false,
        reason: readRes.reason,
        message:
          readRes.reason === 'no_text'
            ? READ_FAILED_NO_TEXT_MESSAGE
            : READ_FAILED_GENERIC_MESSAGE,
      });
    }

    const suggestions = extractResumeFields(readRes.text);
    const employersFound = suggestions.employers?.value.length ?? 0;
    const fieldsFound = Object.keys(suggestions).length;

    await recordAuditEvent({
      action: 'resume_autofill_run',
      entityType: 'applications',
      entityId: tokenRow.application_id,
      metadata: {
        outcome: 'success',
        fieldsFound,
        employersFound,
      },
      ip,
    });

    return jsonNoStore({
      ok: true,
      suggestions,
      counts: {
        fieldsFound,
        employersFound,
      },
    });
  } catch {
    console.error('[resume-autofill] unexpected error processing autofill request');
    return jsonNoStore({ error: 'Unable to process résumé autofill right now.' }, 500);
  }
}
