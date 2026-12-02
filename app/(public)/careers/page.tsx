import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalLink, MapPin, Shield } from 'lucide-react';
import {
  ClipRevealFrame,
  SplitHeadline,
} from '@/components/motion/MotionPrimitives';
import { AuthenticMediaSlot } from '@/components/public/AuthenticMediaSlot';
import { CareersDispatchBoard } from '@/components/public/CareersDispatchBoard';
import {
  getApprovedPublicMedia,
  getPublicJobsWithStatus,
  getPublicPageBlocks,
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import {
  buildJobPostingsJsonLd,
  buildPublicMetadata,
  serializeJsonLd,
} from '@/lib/public/seo';
import { isStaging } from '@/lib/env';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('careers');
  return buildPublicMetadata({
    title: page?.title || 'Careers & Open Positions | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Review active driving openings at Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA) plus the Flex Driver Program.',
    path: '/careers',
  });
}

export default async function CareersPage() {
  const stagingMode = isStaging();
  const [{ jobs, error: jobsError }, rawTerminals, siteSettings, pageData, media, socialLinks] =
    await Promise.all([
      getPublicJobsWithStatus(),
      getPublicTerminals(),
      getPublicSiteSettings(),
      getPublicPageBlocks('careers'),
      getApprovedPublicMedia(),
      getPublicSocialLinks(),
    ]);
  const terminals = rawTerminals.filter((t) => t.is_active);
  const terminalBannerText =
    terminals.length > 0
      ? terminals.map((t) => `${t.name} (${t.city}, ${t.state})`).join(' & ')
      : '52 Logistics Active Operations';

  const flexBlock = pageData.blocks['flex_program'];
  const jobPostingsJsonLd = buildJobPostingsJsonLd(jobs);

  return (
    <div>
      {jobPostingsJsonLd.map((schema, index) => (
        <script
          key={jobs[index]?.slug ?? index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
        />
      ))}

      {/* Highway-Signage Wayfinding Header */}
      <section className="border-b border-[#2C2747] bg-[#0E0B1F] text-[#F7F6F2]">
        <div className="mx-auto grid max-w-[1440px] grid-cols-1 items-stretch gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-16">
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <div className="inline-flex flex-wrap items-center gap-2 border border-[#F4640C]/50 bg-[#17132E] px-3 py-1.5 text-xs font-semibold uppercase tracking-widest text-[#F7F6F2]">
                <MapPin className="h-3.5 w-3.5 text-[#F4640C]" aria-hidden="true" />
                <span>{terminalBannerText}</span>
              </div>

              <SplitHeadline
                as="h1"
                inHero
                className="font-display-italic mt-5 text-4xl uppercase leading-[0.96] text-[#F7F6F2] sm:text-6xl [text-wrap:balance]"
              >
                Driving &amp; Flex Driver Openings.
              </SplitHeadline>

              <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#A9A5BA]">
                Review active schedules across {terminalBannerText}, and the 1–7 day Flex Driver
                Program. Select any position or apply as a Flex Driver below.
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/apply?position=flex-driver-program"
                  className="cut-corner-br inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
                >
                  Apply as Flex Driver
                </Link>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#2C2747] pt-5 text-xs text-[#A9A5BA]">
              <span>Mobile-First 6-Step Application</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Save &amp; Resume Supported</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Human Recruiting Review</span>
            </div>
          </div>

          <div className="lg:col-span-5">
            <ClipRevealFrame className="h-full">
              <AuthenticMediaSlot
                media={media}
                pageUseKeywords={['careers', 'tractor']}
                preferredOrientation="landscape"
                darkSurface
                aspectClass="aspect-[4/3] lg:h-full"
                slotTitle="Driver-Side Three-Quarter Tractor"
                slotDescription="52 Logistics commercial equipment presentation for Careers wayfinding."
              />
            </ClipRevealFrame>
          </div>
        </div>
        <div className="lane-divider w-full" aria-hidden="true" />
      </section>

      {/* Main Dispatch Board */}
      <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <CareersDispatchBoard
          jobs={jobs}
          terminals={terminals}
          siteSettings={siteSettings}
          flexBlockBody={flexBlock?.body}
          flexBlockApprovalState={flexBlock?.approval_state}
          jobsError={jobsError}
          isStagingEnv={stagingMode}
        />

        {/* Authoritative Listing & Approved External Channels Notice */}
        <div className="mt-14 grid grid-cols-1 gap-6 border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-8">
            <div className="flex items-start gap-3">
              <Shield className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-bold text-[#0E0B1F]">
                  Authoritative Schedules &amp; Third-Party Job Boards
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5C586E]">
                  Job listings published directly on 52logisticsinc.com remain authoritative over
                  external postings, including Indeed. For application assistance or questions about
                  a current opening, email{' '}
                  <a
                    href="mailto:recruiting@52logisticsinc.com"
                    className="font-semibold text-[#200C78] underline hover:text-[#B34100]"
                  >
                    recruiting@52logisticsinc.com
                  </a>
                  .
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:col-span-4 lg:items-end">
            {socialLinks.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {socialLinks.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={link.accessible_label}
                    className="inline-flex min-h-[42px] items-center gap-1.5 border border-[#DDD9CF] px-3.5 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#F4640C] hover:text-[#B34100]"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#5C586E]">
                External social and Indeed links appear only after verification and owner approval.
              </p>
            )}
            <Link
              href="/faq"
              className="text-xs font-semibold text-[#200C78] underline underline-offset-4 hover:text-[#B34100]"
            >
              Read Hiring &amp; Screening FAQs
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
