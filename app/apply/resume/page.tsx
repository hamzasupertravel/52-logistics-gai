import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Home, Lock } from 'lucide-react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { ResumeSavedApplicationCard } from '@/components/apply/ResumeSavedApplicationCard';
import {
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Resume Saved Application | 52 Logistics, Inc.',
  robots: { index: false, follow: false },
};

export default async function ResumeLandingPage() {
  const [terminals, siteSettings, socialLinks] = await Promise.all([
    getPublicTerminals(),
    getPublicSiteSettings(),
    getPublicSocialLinks(),
  ]);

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
            <Link
              href="/apply"
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
            >
              <span>Start New Application</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="mb-6 border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-2">
            <div className="flex items-center gap-2 text-[#200C78]">
              <Lock className="h-5 w-5" aria-hidden="true" />
              <h1 className="font-display-italic text-2xl uppercase text-[#0E0B1F] sm:text-3xl">
                Resume Saved Application
              </h1>
            </div>
            <p className="text-sm text-[#5C586E]">
              For your privacy, saved applications require your private resume token link from your
              email. Enter your email address and application reference number below to receive a
              new private resume link.
            </p>
          </div>

          <ResumeSavedApplicationCard defaultOpen />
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
