import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Home } from 'lucide-react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import {
  ApplicationWizard,
  type ApplicantFileMeta,
} from '@/components/apply/ApplicationWizard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hashToken } from '@/lib/security/tokens';
import {
  getPublicJobs,
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { getApplyRuntimeConfig } from '@/lib/recruiting/config';
import type { ApplicationFormPayload } from '@/lib/recruiting/validation';
import { isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Resume Application | 52 Logistics, Inc.',
  robots: { index: false, follow: false },
};

export default async function ResumeApplicationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const [{ token }, jobs, terminals, siteSettings, socialLinks, applyConfig] =
    await Promise.all([
      params,
      getPublicJobs(),
      getPublicTerminals(),
      getPublicSiteSettings(),
      getPublicSocialLinks(),
      getApplyRuntimeConfig(),
    ]);

  const admin = createSupabaseAdminClient();
  let errorTitle = 'Resume Link Invalid or Expired';
  let errorDetail =
    'This save-and-resume link is invalid, expired, or has already been submitted. Start a new application from our Careers openings page.';

  let hydratedData: Partial<ApplicationFormPayload> | null = null;
  let hydratedFiles: ApplicantFileMeta[] = [];
  let referenceNumber: string | null = null;

  if (admin && token && token.length >= 32) {
    const tokenHash = hashToken(token);
    const { data: tokenRow } = await admin
      .from('resume_tokens')
      .select('id, application_id, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('purpose', 'resume')
      .maybeSingle();

    if (tokenRow) {
      const nowIso = new Date().toISOString();
      if (tokenRow.revoked_at) {
        errorTitle = 'Application Already Submitted';
        errorDetail =
          'This draft has already been submitted and certified, so its resume link was closed. Check your confirmation receipt or contact recruiting@52logisticsinc.com.';
      } else if (tokenRow.expires_at <= nowIso) {
        errorTitle = 'Resume Link Expired';
        errorDetail =
          'For your privacy, save-and-resume links expire automatically. Please start a fresh application from the Careers page.';
      } else {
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

        if (appRow && appRow.status === 'incomplete') {
          hydratedData = (appRow.answers ?? {}) as Partial<ApplicationFormPayload>;
          hydratedFiles = (fileRows ?? []) as ApplicantFileMeta[];
          referenceNumber = appRow.reference_number;
          await admin
            .from('resume_tokens')
            .update({ last_used_at: new Date().toISOString() })
            .eq('id', tokenRow.id);
        } else if (appRow) {
          errorTitle = 'Application Already Submitted';
          errorDetail = `Reference ${appRow.reference_number} has already been submitted and locked for recruiting review.`;
        }
      }
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      <SiteHeader isStaging={isStaging()} />

      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-[960px] px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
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

          {hydratedData ? (
            <ApplicationWizard
              jobs={jobs}
              activeTerminals={terminals}
              initialJobSlug={hydratedData.jobSlug || jobs[0]?.slug || 't170-linehaul-sun-thu'}
              initialData={hydratedData}
              initialFiles={hydratedFiles}
              initialResumeToken={token}
              initialReferenceNumber={referenceNumber}
              cdlUploadEnabled={applyConfig.cdlUploadEnabled}
              dotMedicalUploadEnabled={applyConfig.dotMedicalUploadEnabled}
              voluntaryDemographicsEnabled={applyConfig.voluntaryDemographicsEnabled}
              certificationText={applyConfig.certificationText}
              isStaging={isStaging()}
            />
          ) : (
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8 space-y-5">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-6 w-6 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <div>
                  <h1 className="font-display-italic text-2xl uppercase text-[#0E0B1F] sm:text-3xl">
                    {errorTitle}
                  </h1>
                  <p className="mt-2 text-sm leading-relaxed text-[#5C586E]">{errorDetail}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/careers"
                  className="inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
                >
                  <span>View Open Positions</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/"
                  className="inline-flex min-h-[44px] items-center gap-2 border border-[#0E0B1F] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]"
                >
                  <Home className="h-4 w-4" aria-hidden="true" />
                  <span>Home</span>
                </Link>
              </div>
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
