import Link from 'next/link';
import { Home } from 'lucide-react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import {
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { isStaging } from '@/lib/env';

export default async function NotFound() {
  const stagingMode = isStaging();
  const [terminals, siteSettings, socialLinks] = await Promise.all([
    getPublicTerminals(),
    getPublicSiteSettings(),
    getPublicSocialLinks(),
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      <SiteHeader isStaging={stagingMode} />
      <main id="main-content" className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-20">
        <p className="font-mono text-xs uppercase tracking-widest text-[#B34100]">
          Error 404
        </p>
        <h1 className="mt-2 font-display-italic text-4xl uppercase text-[#200C78] sm:text-5xl">
          Page Not Found
        </h1>
        <p className="mt-4 text-base text-[#5C586E]">
          The requested page does not exist or may have moved. Use the Home control or review open
          positions across our active operations.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/"
            className="cut-corner-br inline-flex min-h-[46px] items-center gap-2 bg-[#F4640C] px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Home</span>
          </Link>
          <Link
            href="/careers"
            className="inline-flex min-h-[46px] items-center border border-[#200C78] px-5 py-2.5 text-sm font-semibold text-[#200C78]"
          >
            View Open Positions
          </Link>
        </div>
      </main>
      <SiteFooter
        socialLinks={socialLinks}
        terminals={terminals}
        brandQualifierText={siteSettings.brandQualifier.text}
        brandQualifierVerified={siteSettings.brandQualifier.verified}
        isStaging={stagingMode}
      />
    </div>
  );
}
