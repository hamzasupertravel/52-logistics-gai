import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { SettingsManagerClient } from '@/components/admin/SettingsManagerClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  await requireRole(['admin'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  const map: Record<string, { value: Record<string, unknown>; verified: boolean }> = {};
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const { data, error } = await admin
      .from('settings')
      .select('key, value, verified')
      .in('key', [
        'company_address',
        'brand_qualifier',
        'contact_emails',
        'fadv_portal_config',
        'staging_banner',
        'staging_review_controls',
      ]);
    queryError = firstQueryErrorMessage([error], 'Failed to load organization settings');
    if (!queryError) {
      for (const row of data ?? []) {
        map[row.key] = {
          value: (row.value as Record<string, unknown>) || {},
          verified: Boolean(row.verified),
        };
      }
    }
  }

  const addr = map.company_address?.value || {};
  const brand = map.brand_qualifier?.value || {};
  const emails = map.contact_emails?.value || {};
  const fadv = map.fadv_portal_config?.value || {};
  const banner = map.staging_banner?.value || {};
  const stagingReview = map.staging_review_controls?.value || {};

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Organization &amp; Launch Settings
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Configure primary address verification, staging visibility controls for pending
          compensation and Flex copy, brand qualifier, official company emails, and owner UAT
          sign-off.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load organization settings" message={queryError} />
      ) : (
        <SettingsManagerClient
          address={{
            street: String(addr.street || '510 Industrial Dr.'),
            city: String(addr.city || 'Lewisberry'),
            state: String(addr.state || 'PA'),
            zip: String(addr.zip || '17339'),
            terminal: String(addr.terminal || 'Terminal 170 (Lewisberry) & Terminal 176 (Middletown)'),
            map_pin_enabled: Boolean(addr.map_pin_enabled),
            verified: map.company_address?.verified ?? false,
          }}
          brandQualifier={{
            text: String(
              brand.text ||
                '52 Logistics, Inc. is an independent contracted service provider. FedEx names and marks remain the property of their respective owner.'
            ),
            legal_status: String(brand.legal_status || 'Pending owner/legal approval'),
            verified: map.brand_qualifier?.verified ?? false,
          }}
          emails={{
            recruiting: String(emails.recruiting || 'recruiting@52logisticsinc.com'),
            office: String(emails.office || 'office@52logisticsinc.com'),
            domain: String(emails.domain || '52logisticsinc.com'),
            verified: map.contact_emails?.verified ?? true,
          }}
          fadvConfig={{
            employer_portal_url: String(fadv.employer_portal_url || 'https://fadv.com/'),
            candidates_info_url: String(
              fadv.candidates_info_url || 'https://fadv.com/candidates/'
            ),
            minimum_data_export_enabled: Boolean(fadv.minimum_data_export_enabled),
            owner_confirmed: Boolean(fadv.owner_confirmed),
            verified: map.fadv_portal_config?.verified ?? false,
          }}
          stagingBanner={{
            show_staging_notice:
              typeof banner.show_staging_notice === 'boolean' ? banner.show_staging_notice : true,
            owner_uat_signed_off: Boolean(banner.owner_uat_signed_off),
            verified: map.staging_banner?.verified ?? false,
          }}
          stagingReviewControls={{
            show_unapproved_compensation_in_staging:
              typeof stagingReview.show_unapproved_compensation_in_staging === 'boolean'
                ? stagingReview.show_unapproved_compensation_in_staging
                : true,
            show_flex_copy_in_staging:
              typeof stagingReview.show_flex_copy_in_staging === 'boolean'
                ? stagingReview.show_flex_copy_in_staging
                : true,
            verified: map.staging_review_controls?.verified ?? false,
          }}
        />
      )}
    </div>
  );
}
