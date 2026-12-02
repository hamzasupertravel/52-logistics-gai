import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, Home } from 'lucide-react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { MissingItemForm } from '@/components/apply/MissingItemForm';
import type { ApplicantFileMeta } from '@/components/apply/ApplicationWizard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken } from '@/lib/security/tokens';
import {
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { getApplyRuntimeConfig } from '@/lib/recruiting/config';
import { isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Submit Requested Items | 52 Logistics, Inc.',
  robots: { index: false, follow: false },
};

export default async function MissingItemPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const [{ token }, terminals, siteSettings, socialLinks, applyConfig] = await Promise.all([
    params,
    getPublicTerminals(),
    getPublicSiteSettings(),
    getPublicSocialLinks(),
    getApplyRuntimeConfig(),
  ]);

  const admin = createSupabaseAdminClient();
  let validContext: {
    referenceNumber: string;
    applicantName: string;
    requestedItems: string[];
    existingFiles: ApplicantFileMeta[];
  } | null = null;
  let invalidReason =
    'This missing-item upload link is invalid, expired, or has already been completed.';

  if (admin && token && token.length >= 32) {
    const tokenHash = hashToken(token);
    const { data: tokenRow } = await admin
      .from('resume_tokens')
      .select('id, application_id, requested_items, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('purpose', 'missing_item')
      .maybeSingle();

    if (tokenRow) {
      const nowIso = new Date().toISOString();
      if (tokenRow.revoked_at) {
        invalidReason =
          'This single-use missing-item link has already been completed and closed.';
      } else if (tokenRow.expires_at <= nowIso) {
        invalidReason =
          'This missing-item link has expired. Contact recruiting@52logisticsinc.com if you need a fresh link.';
      } else {
        const [{ data: appRow }, { data: fileRows }] = await Promise.all([
          admin
            .from('applications')
            .select('reference_number, applicant_name')
            .eq('id', tokenRow.application_id)
            .maybeSingle(),
          admin
            .from('application_files')
            .select('id, file_kind, original_filename, mime_type, byte_size, scan_status, uploaded_at')
            .eq('application_id', tokenRow.application_id)
            .order('uploaded_at', { ascending: false }),
        ]);

        if (appRow) {
          const requestedList = Array.isArray(tokenRow.requested_items)
            ? tokenRow.requested_items.map((x) => String(x))
            : [];
          validContext = {
            referenceNumber: appRow.reference_number,
            applicantName: appRow.applicant_name || '',
            requestedItems: requestedList,
            existingFiles: (fileRows ?? []) as ApplicantFileMeta[],
          };
          await admin
            .from('resume_tokens')
            .update({ last_used_at: new Date().toISOString() })
            .eq('id', tokenRow.id);
        }
      }
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      <SiteHeader isStaging={isStaging()} />

      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-[820px] px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Home</span>
            </Link>
            <span className="font-mono text-xs text-[#5C586E]">
              {terminals.length > 0
                ? terminals.map((t) => `${t.name} (${t.city})`).join(' & ')
                : '52 Logistics Operations'}
            </span>
          </div>

          {validContext ? (
            <MissingItemForm
              token={token}
              referenceNumber={validContext.referenceNumber}
              applicantName={validContext.applicantName}
              requestedItems={validContext.requestedItems}
              cdlUploadEnabled={applyConfig.cdlUploadEnabled}
              dotMedicalUploadEnabled={applyConfig.dotMedicalUploadEnabled}
              existingFiles={validContext.existingFiles}
            />
          ) : (
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8 space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-6 w-6 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <div>
                  <h1 className="font-display-italic text-2xl uppercase text-[#0E0B1F]">
                    Link Unavailable
                  </h1>
                  <p className="mt-2 text-sm text-[#5C586E]">{invalidReason}</p>
                </div>
              </div>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 bg-[#0E0B1F] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78]"
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                <span>Home</span>
              </Link>
            </div>
          )}
        </div>
      </main>

      <SiteFooter
        socialLinks={socialLinks}
        terminals={terminals}
        brandQualifierText={siteSettings.brandQualifier.text}
        brandQualifierVerified={siteSettings.brandQualifier.verified}
        isStaging={isStaging()}
      />
    </div>
  );
}
