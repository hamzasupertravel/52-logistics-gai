import { hashToken } from '@/lib/security/tokens';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ApplicationFormPayload } from '@/lib/recruiting/validation';
import { resolveInitialResumeStep } from '@/lib/recruiting/resume-step';

export { resolveInitialResumeStep };

export interface HydratedResumeFile {
  id: string;
  file_kind: string;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  scan_status: string;
  uploaded_at: string;
}

export type ResumeTokenLoadResult =
  | {
      ok: true;
      hydratedData: Partial<ApplicationFormPayload>;
      hydratedFiles: HydratedResumeFile[];
      referenceNumber: string;
      initialStep: number;
    }
  | {
      ok: false;
      errorTitle: string;
      errorDetail: string;
    };

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export async function loadResumeApplicationByToken(
  admin: AdminClient | null,
  token: string,
  now: Date = new Date()
): Promise<ResumeTokenLoadResult> {
  const defaultInvalid: ResumeTokenLoadResult = {
    ok: false,
    errorTitle: 'Resume Link Invalid or Expired',
    errorDetail:
      'This save-and-resume link is invalid, expired, or has already been submitted. Start a new application from our Careers openings page.',
  };

  if (!admin || !token || token.length < 32) {
    return defaultInvalid;
  }

  const tokenHash = hashToken(token);
  const { data: tokenRow } = await admin
    .from('resume_tokens')
    .select('id, application_id, expires_at, revoked_at')
    .eq('token_hash', tokenHash)
    .eq('purpose', 'resume')
    .maybeSingle();

  if (!tokenRow) {
    return defaultInvalid;
  }

  const nowIso = now.toISOString();
  if (tokenRow.revoked_at) {
    const { data: appCheck } = await admin
      .from('applications')
      .select('status')
      .eq('id', tokenRow.application_id)
      .maybeSingle();

    if (appCheck && appCheck.status !== 'incomplete') {
      return {
        ok: false,
        errorTitle: 'Application Already Submitted',
        errorDetail:
          'This draft has already been submitted and certified, so its resume link was closed. Check your confirmation receipt or contact recruiting@52logisticsinc.com.',
      };
    }

    return defaultInvalid;
  }

  if (tokenRow.expires_at <= nowIso) {
    return {
      ok: false,
      errorTitle: 'Resume Link Expired',
      errorDetail:
        'For your privacy, save-and-resume links expire automatically. Please start a fresh application from the Careers page.',
    };
  }

  const [{ data: appRow }, { data: fileRows }] = await Promise.all([
    admin
      .from('applications')
      .select('id, reference_number, status, answers')
      .eq('id', tokenRow.application_id)
      .maybeSingle(),
    admin
      .from('application_files')
      .select('id, file_kind, original_filename, mime_type, byte_size, scan_status, uploaded_at')
      .eq('application_id', tokenRow.application_id)
      .order('uploaded_at', { ascending: false }),
  ]);

  if (!appRow) {
    return defaultInvalid;
  }

  if (appRow.status !== 'incomplete') {
    return {
      ok: false,
      errorTitle: 'Application Already Submitted',
      errorDetail: `Reference ${appRow.reference_number} has already been submitted and locked for recruiting review.`,
    };
  }

  const hydratedData = (appRow.answers ?? {}) as Partial<ApplicationFormPayload>;
  const hydratedFiles = (fileRows ?? []) as HydratedResumeFile[];
  const initialStep = resolveInitialResumeStep(
    hydratedData,
    hydratedFiles.map((f) => f.file_kind)
  );

  await admin
    .from('resume_tokens')
    .update({ last_used_at: nowIso })
    .eq('id', tokenRow.id);

  return {
    ok: true,
    hydratedData,
    hydratedFiles,
    referenceNumber: appRow.reference_number,
    initialStep,
  };
}
