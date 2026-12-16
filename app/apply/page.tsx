import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Home } from 'lucide-react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { ApplicationWizard } from '@/components/apply/ApplicationWizard';
import { ResumeSavedApplicationCard } from '@/components/apply/ResumeSavedApplicationCard';
import {
  getPublicJobs,
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { getApplyRuntimeConfig } from '@/lib/recruiting/config';
import { buildPublicMetadata } from '@/lib/public/seo';
import { isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = buildPublicMetadata({
  title: 'Apply Online | 52 Logistics, Inc.',
  description:
    'Complete your mobile-ready 6-step employment application for Terminal 170 — Harrisburg (Lewisberry, PA), Terminal 176 — East Harrisburg (Middletown, PA), or the Flex Driver Program with 52 Logistics, Inc.',
  path: '/apply',
});

export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<{ position?: string }>;
}) {
  const [{ position }, jobs, terminals, siteSettings, socialLinks, applyConfig] =
    await Promise.all([
      searchParams,
      getPublicJobs(),
      getPublicTerminals(),
      getPublicSiteSettings(),
      getPublicSocialLinks(),
      getApplyRuntimeConfig(),
    ]);

  const matchedJob = jobs.find((j) => j.slug === position) ?? jobs[0];
  const initialJobSlug = matchedJob?.slug || 't170-linehaul-sun-thu';

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      {/* Task-first calm layout (NO Lenis, NO pinning, NO parallax/magnetic/skew) */}
      <SiteHeader isStaging={isStaging()} />

      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-[960px] px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/"
                className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
              >
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Home</span>
              </Link>
              <Link
                href="/careers"
                className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>All Open Positions</span>
              </Link>
            </div>
            <span className="font-mono text-xs text-[#5C586E]">
              {terminals.length > 0
                ? terminals.map((t) => `${t.name} (${t.city})`).join(' & ')
                : '52 Logistics Operations'}
            </span>
          </div>

          <ResumeSavedApplicationCard />

          <ApplicationWizard
            jobs={jobs}
            activeTerminals={terminals}
            initialJobSlug={initialJobSlug}
            cdlUploadEnabled={applyConfig.cdlUploadEnabled}
            dotMedicalUploadEnabled={applyConfig.dotMedicalUploadEnabled}
            voluntaryDemographicsEnabled={applyConfig.voluntaryDemographicsEnabled}
            resumeAutofillEnabled={applyConfig.resumeAutofillEnabled}
            certificationText={applyConfig.certificationText}
            isStaging={isStaging()}
          />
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
