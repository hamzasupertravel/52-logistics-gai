import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { DEFAULT_APPLICATION_CERTIFICATION_TEXT } from '@/lib/recruiting/validation';

export interface ApplyRuntimeConfig {
  cdlUploadEnabled: boolean;
  dotMedicalUploadEnabled: boolean;
  voluntaryDemographicsEnabled: boolean;
  certificationText: string;
}

export async function getApplyRuntimeConfig(): Promise<ApplyRuntimeConfig> {
  const defaults: ApplyRuntimeConfig = {
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    voluntaryDemographicsEnabled: false,
    certificationText: DEFAULT_APPLICATION_CERTIFICATION_TEXT,
  };

  const admin = createSupabaseAdminClient();
  if (!admin) return defaults;

  const [{ data: settings }, { data: certBlock }] = await Promise.all([
    admin
      .from('settings')
      .select('key, value, verified')
      .in('key', [
        'cdl_upload_enabled',
        'dot_medical_upload_enabled',
        'voluntary_demographics_enabled',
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
    if (row.key === 'cdl_upload_enabled') {
      defaults.cdlUploadEnabled = Boolean(val.enabled === true && row.verified);
    }
    if (row.key === 'dot_medical_upload_enabled') {
      defaults.dotMedicalUploadEnabled = Boolean(val.enabled === true && row.verified);
    }
    if (row.key === 'voluntary_demographics_enabled') {
      defaults.voluntaryDemographicsEnabled = Boolean(val.enabled === true && row.verified);
    }
  }

  if (certBlock?.body) {
    defaults.certificationText = certBlock.body;
  }

  return defaults;
}
