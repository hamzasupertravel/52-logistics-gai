import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  DEFAULT_APPLICATION_CERTIFICATION_TEXT,
  evaluateMissingRequiredDocuments,
} from '@/lib/recruiting/validation';

export const RESUME_AUTOFILL_ENABLED = false;

export interface ApplyRuntimeConfig {
  cdlUploadEnabled: boolean;
  dotMedicalUploadEnabled: boolean;
  voluntaryDemographicsEnabled: boolean;
  resumeAutofillEnabled: boolean;
  certificationText: string;
}

export async function getApplyRuntimeConfig(): Promise<ApplyRuntimeConfig> {
  const defaults: ApplyRuntimeConfig = {
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
    voluntaryDemographicsEnabled: false,
    resumeAutofillEnabled: RESUME_AUTOFILL_ENABLED,
    certificationText: DEFAULT_APPLICATION_CERTIFICATION_TEXT,
  };

  const admin = createSupabaseAdminClient();
  if (!admin) return defaults;

  const [{ data: settings }, { data: certBlock }] = await Promise.all([
    admin
      .from('settings')
      .select('key, value, verified')
      .in('key', [
        'voluntary_demographics_enabled',
        'resume_autofill_enabled',
      ]),
    admin
      .from('content_blocks')
      .select('body')
      .eq('page_slug', 'apply')
      .eq('block_key', 'certification_text')
      .maybeSingle(),
  ]);

  for (const row of settings ?? []) {
    const val = (row.value ?? {}) as Record<string, unknown>;
    if (row.key === 'voluntary_demographics_enabled') {
      defaults.voluntaryDemographicsEnabled = Boolean(val.enabled === true && row.verified);
    }
    if (row.key === 'resume_autofill_enabled' && typeof val.enabled === 'boolean') {
      defaults.resumeAutofillEnabled = val.enabled;
    }
  }

  if (certBlock?.body) {
    defaults.certificationText = certBlock.body;
  }

  return defaults;
}

type AdminSupabaseClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export async function getMinDoublesTriplesYears(admin: AdminSupabaseClient): Promise<number> {
  try {
    const { data: setting } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'min_doubles_triples_years')
      .maybeSingle();
    const rawYears = Number((setting?.value as Record<string, unknown> | undefined)?.years ?? 0);
    if (!Number.isFinite(rawYears) || rawYears < 0) return 0;
    return Math.min(20, rawYears);
  } catch {
    return 0;
  }
}

export async function checkApplicationRequiredDocuments(
  admin: AdminSupabaseClient,
  applicationId: string | null
) {
  let uploadedFileKinds: string[] = [];
  if (applicationId) {
    const { data: uploadedFiles } = await admin
      .from('application_files')
      .select('file_kind')
      .eq('application_id', applicationId);
    uploadedFileKinds = (uploadedFiles ?? []).map((f) => String(f.file_kind));
  }

  return evaluateMissingRequiredDocuments({
    uploadedFileKinds,
  });
}
