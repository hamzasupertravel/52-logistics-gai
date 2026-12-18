import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { FormsRetentionClient } from '@/components/admin/FormsRetentionClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { reminderIntervalsFromSetting } from '@/lib/compliance/expiry';

export const dynamic = 'force-dynamic';

export default async function AdminFormsPage() {
  const session = await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  const settingsMap: Record<string, { value: Record<string, unknown>; verified: boolean }> = {};
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const { data, error } = await admin
      .from('settings')
      .select('key, value, verified')
      .in('key', [
        'cdl_upload_enabled',
        'dot_medical_upload_enabled',
        'voluntary_demographics_enabled',
        'retention_policy',
        'min_doubles_triples_years',
        'document_reminder_intervals',
        'document_reminder_email_enabled',
      ]);
    queryError = firstQueryErrorMessage([error], 'Failed to load form and retention settings');
    if (!queryError) {
      for (const row of data ?? []) {
        settingsMap[row.key] = {
          value: (row.value as Record<string, unknown>) || {},
          verified: Boolean(row.verified),
        };
      }
    }
  }

  const cdlVal = settingsMap.cdl_upload_enabled?.value || {};
  const dotVal = settingsMap.dot_medical_upload_enabled?.value || {};
  const demoVal = settingsMap.voluntary_demographics_enabled?.value || {};
  const retVal = settingsMap.retention_policy?.value || {};
  const minDoublesRaw = Number(settingsMap.min_doubles_triples_years?.value?.years ?? 0);
  const minDoublesTriplesYears =
    Number.isFinite(minDoublesRaw) && minDoublesRaw >= 0 ? Math.min(20, minDoublesRaw) : 0;
  const documentReminderDays = reminderIntervalsFromSetting(
    settingsMap.document_reminder_intervals?.value
  );
  const documentReminderEmailEnabled = Boolean(
    settingsMap.document_reminder_email_enabled?.value?.enabled === true
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Application Forms &amp; Retention Controls
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Configure doubles/triples review thresholds, view document requirement records, manage
          legal-gated voluntary demographics, and run automated application anonymization windows.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load forms and retention settings"
          message={queryError}
        />
      ) : (
        <FormsRetentionClient
          minDoublesTriplesYears={minDoublesTriplesYears}
          documentReminders={{
            days: documentReminderDays,
            emailEnabled: documentReminderEmailEnabled,
          }}
          authorizedManagement={session.authorizedManagement && session.accountStatus === 'active'}
          cdlUpload={{
            enabled: Boolean(cdlVal.enabled),
            reason: String(
              cdlVal.reason ||
                'CDL front and back uploads are always required on all applications.'
            ),
            verified: settingsMap.cdl_upload_enabled?.verified ?? false,
          }}
          dotMedical={{
            enabled: Boolean(dotVal.enabled),
            reason: String(
              dotVal.reason ||
                'DOT medical card uploads are always required on all applications.'
            ),
            verified: settingsMap.dot_medical_upload_enabled?.verified ?? false,
          }}
          voluntaryDemographics={{
            enabled: Boolean(demoVal.enabled),
            reason: String(
              demoVal.reason ||
                'Disabled until legal approves EEO/voluntary demographic wording.'
            ),
            verified: settingsMap.voluntary_demographics_enabled?.verified ?? false,
          }}
          retention={{
            incomplete_application_days: Number(retVal.incomplete_application_days ?? 30),
            resume_token_expiry_days: Number(retVal.resume_token_expiry_days ?? 14),
            missing_item_token_expiry_days: Number(retVal.missing_item_token_expiry_days ?? 7),
            rejected_application_retention_days: Number(
              retVal.rejected_application_retention_days ?? 1095
            ),
            audit_log_retention_days: Number(retVal.audit_log_retention_days ?? 2555),
            pending_legal_approval:
              typeof retVal.pending_legal_approval === 'boolean'
                ? retVal.pending_legal_approval
                : true,
            verified: settingsMap.retention_policy?.verified ?? false,
          }}
        />
      )}
    </div>
  );
}
