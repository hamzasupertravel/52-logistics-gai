import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, MapPin, ShieldCheck } from 'lucide-react';
import {
  ApplicationToRoadJourney,
  ClipRevealFrame,
  MagneticButton,
  ParallaxOrbitLayer,
  SplitHeadline,
  TrustPointsMarquee,
  VelocitySkewFrame,
  type JourneyStage,
} from '@/components/motion/MotionPrimitives';
import { AuthenticMediaSlot } from '@/components/public/AuthenticMediaSlot';
import {
  getApprovedPublicMedia,
  getPublicPageBlocks,
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
  shouldShowFlexCopy,
  VERBATIM_FLEX_COPY,
} from '@/lib/public/content';
import {
  buildOrganizationJsonLd,
  buildPublicMetadata,
  serializeJsonLd,
} from '@/lib/public/seo';
import {
  APPROVED_HOME_COPY,
  APPROVED_WHY_DRIVE_ITEMS,
} from '@/lib/public/approved-copy';
import { isStaging } from '@/lib/env';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('home');
  return buildPublicMetadata({
    title: page?.title || '52 Logistics, Inc. | Driving Careers & Driver Operations',
    description:
      page?.meta_description || APPROVED_HOME_COPY.heroSupporting,
    path: '/',
  });
}

const JOURNEY_STAGES: JourneyStage[] = [
  {
    step: '01',
    title: 'Select Opening',
    summary:
      'Review active schedules across Terminal 170 — Harrisburg (Lewisberry) and Terminal 176 — East Harrisburg (Middletown), or choose the Flex Driver Program on the Careers board.',
    detail: 'Linehaul URR · Hybrid & P&D URR · Flex Driver Program',
  },
  {
    step: '02',
    title: 'Mobile Application',
    summary:
      'Complete the six-step mobile-friendly application without creating an account. Save anytime and resume securely from another device.',
    detail: 'Save & Resume · Electronic Certification',
  },
  {
    step: '03',
    title: 'Human Review',
    summary:
      'Every submission is reviewed by recruiting. Qualification questions flag items for human follow-up rather than automated rejection.',
    detail: 'Recruiting Review · Direct Communication',
  },
  {
    step: '04',
    title: 'First Advantage Screening',
    summary:
      'Pre-employment screening is administered through First Advantage as required for FedEx operations. 52 Logistics does not run its own screening.',
    detail: 'First Advantage Pre-Employment Screening',
  },
  {
    step: '05',
    title: 'Driver Academy',
    summary:
      'Invited drivers receive single-use access to the Driver Portal for Handbook signature, required apps setup, safety standards, and verification.',
    detail: '6 Structured Modules · Electronic Acknowledgements',
  },
  {
    step: '06',
    title: 'Active Dispatch',
    summary:
      'Operate out of Terminal 170 — Harrisburg (Lewisberry, PA) or Terminal 176 — East Harrisburg (Middletown, PA) with centralized contacts, safety meeting records, and organized support.',
    detail: 'Terminals 170 & 176 · PA Operations',
  },
];

export default async function HomePage() {
  const stagingMode = isStaging();
  const [{ blocks }, careersPageData, media, settings, socialLinks, terminals] = await Promise.all([
    getPublicPageBlocks('home'),
    getPublicPageBlocks('careers'),
    getApprovedPublicMedia(),
    getPublicSiteSettings(),
    getPublicSocialLinks(),
    getPublicTerminals(),
  ]);

  const heroHeadline =
    blocks.hero_headline?.body || APPROVED_HOME_COPY.heroHeadline;
  const heroSupporting =
    blocks.hero_supporting?.body || APPROVED_HOME_COPY.heroSupporting;
  const trustPointsRaw = blocks.trust_points?.body;
  const trustPoints = trustPointsRaw
    ? trustPointsRaw
        .split(/[•;]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [...APPROVED_HOME_COPY.trustPoints];
  const driverRespectCopy =
    blocks.driver_respect_section?.body || APPROVED_HOME_COPY.driverRespectSection;
  const closingCtaCopy =
    blocks.closing_cta?.body || APPROVED_HOME_COPY.closingCta;
  const whyDriveItems = APPROVED_WHY_DRIVE_ITEMS.map(
    (item) => blocks[item.blockKey]?.body || item.body
  );

  const flexBlock = careersPageData.blocks['flex_program'];
  const flexVisibility = shouldShowFlexCopy({
    blockApprovalState: flexBlock?.approval_state,
    settings,
    stagingMode,
  });

  const orgJsonLd = buildOrganizationJsonLd(settings, socialLinks, terminals);

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(orgJsonLd) }}
      />

      {/* Full-bleed Night Asphalt Hero with Negative Space + Wide Equipment Frame */}
      <section className="relative overflow-hidden bg-[#0E0B1F] text-[#F7F6F2]">
        <ParallaxOrbitLayer
          yPercent={-16}
          className="pointer-events-none absolute -right-40 -top-24 hidden h-[620px] w-[620px] rounded-full border-[30px] border-[#200C78]/50 lg:block"
        />
        <ParallaxOrbitLayer
          yPercent={-8}
          className="pointer-events-none absolute -right-12 top-16 hidden h-[440px] w-[440px] rounded-full border-[4px] border-[#F4640C]/45 lg:block"
        />

        <div className="relative mx-auto max-w-[1440px] px-4 pb-10 pt-10 sm:px-6 sm:pb-14 sm:pt-14 lg:px-8 lg:pb-16 lg:pt-16">
          <div className="max-w-4xl">
            <div className="mb-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium uppercase tracking-widest text-[#A9A5BA]">
              <MapPin className="h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
              <span>Terminal 170 — Harrisburg (Lewisberry, PA) &amp; Terminal 176 — East Harrisburg (Middletown, PA)</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Independent Contracted Service Provider</span>
            </div>

            <SplitHeadline
              as="h1"
              inHero
              className="font-display-italic text-4xl uppercase leading-[0.96] tracking-tight text-[#F7F6F2] sm:text-6xl lg:text-7xl [text-wrap:balance]"
            >
              {heroHeadline}
            </SplitHeadline>

            <p className="mt-6 max-w-2xl text-base leading-relaxed text-[#A9A5BA] sm:text-lg">
              {heroSupporting}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <MagneticButton>
                <Link
                  href="/careers"
                  className="cut-corner-br inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap bg-[#F4640C] px-6 py-3 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
                >
                  <span>View Open Positions</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </MagneticButton>

              <Link
                href="/apply?position=flex-driver-program"
                className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap border border-[#F4640C]/60 px-6 py-3 text-sm font-semibold uppercase tracking-wider text-[#F4640C] transition-colors hover:bg-[#F4640C] hover:text-[#0E0B1F]"
              >
                <span>Apply as Flex Driver</span>
              </Link>

              <Link
                href="/apply"
                className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap border border-[#F7F6F2]/35 px-6 py-3 text-sm font-semibold uppercase tracking-wider text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C]"
              >
                <span>Apply Now</span>
              </Link>
            </div>
          </div>

          {/* Dominant Wide Full-Bleed Fleet / Corridor Visual Slot */}
          <div className="mt-9 lg:mt-11">
            <VelocitySkewFrame>
              <ClipRevealFrame>
                <AuthenticMediaSlot
                  media={media}
                  pageUseKeywords={['home', 'hero']}
                  preferredOrientation="landscape"
                  priority
                  darkSurface
                  aspectClass="aspect-[16/9] sm:aspect-[21/9]"
                  slotTitle="52 Logistics Operations Fleet"
                  slotDescription="Wide corridor view of 52 Logistics commercial equipment serving Terminal 170 — Harrisburg (Lewisberry, PA) and Terminal 176 — East Harrisburg (Middletown, PA)."
                />
              </ClipRevealFrame>
            </VelocitySkewFrame>
          </div>
        </div>

        {/* Lane-marking divider & Trust Points Marquee */}
        <div className="lane-divider w-full" aria-hidden="true" />
        <TrustPointsMarquee points={trustPoints} />
      </section>

      {/* Pinned Horizontal Application-to-Road Journey (desktop) / Vertical Stack (mobile) */}
      <ApplicationToRoadJourney stages={JOURNEY_STAGES} />

      {/* Asymmetric Editorial Respect Statement & Why Drive List */}
      <section className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5 lg:sticky lg:top-24">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
              Operating Standard
            </p>
            <SplitHeadline
              as="h2"
              className="font-display-italic mt-3 text-3xl uppercase leading-none text-[#200C78] sm:text-5xl [text-wrap:balance]"
            >
              Drivers Are Not Treated Like Numbers.
            </SplitHeadline>
            <p className="mt-6 text-base leading-relaxed text-[#0E0B1F]">{driverRespectCopy}</p>

            <div className="mt-6 border border-[#DDD9CF] bg-[#FFFFFF] p-4 text-xs text-[#5C586E]">
              <p className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
                <span>
                  {settings.brandQualifier.text}
                  {!settings.brandQualifier.verified && ' (Pending confirmation)'}
                </span>
              </p>
            </div>

            <div className="mt-8 flex flex-wrap gap-4">
              <Link
                href="/about"
                className="inline-flex min-h-[44px] items-center gap-2 border border-[#200C78] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#200C78] transition-colors hover:bg-[#200C78] hover:text-[#F7F6F2]"
              >
                <span>About Our Operation</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/driver-resources"
                className="inline-flex min-h-[44px] items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] underline decoration-[#F4640C] decoration-2 underline-offset-8 hover:text-[#B34100]"
              >
                <span>Preview Driver Resources</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-10">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-widest text-[#5C586E]">
                Why Drive with 52 Logistics
              </h3>
              <ul className="mt-4 divide-y divide-[#DDD9CF] border-y border-[#DDD9CF]">
                {whyDriveItems.map((item, idx) => (
                  <li key={`${idx}-${item}`} className="flex items-start gap-4 py-5">
                    <span className="font-mono text-xs font-semibold text-[#B34100] tabular-nums pt-0.5">
                      0{idx + 1}
                    </span>
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]"
                      aria-hidden="true"
                    />
                    <span className="text-sm leading-relaxed text-[#0E0B1F] sm:text-base">
                      {item}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {flexVisibility.show && (
              <div className="border-2 border-[#0E0B1F] bg-[#FFFFFF] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="bg-[#0E0B1F] px-2.5 py-1 text-[11px] font-bold uppercase tracking-widest text-[#F7F6F2]">
                    Flex Driver Program
                  </span>
                  {flexVisibility.pendingConfirmation && (
                    <span className="border border-[#F4640C]/50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#B34100]">
                      Pending confirmation
                    </span>
                  )}
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#0E0B1F]">
                  {flexBlock?.body || VERBATIM_FLEX_COPY}
                </p>
                <div className="mt-4">
                  <Link
                    href="/apply?position=flex-driver-program"
                    className="cut-corner-br inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
                  >
                    <span>Apply as Flex Driver</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Closing Conversion Band */}
      <section className="border-t border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-6 px-4 py-14 sm:px-6 lg:flex-row lg:items-center lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display-italic text-3xl uppercase text-[#0E0B1F] sm:text-4xl">
              Ready for your next opportunity?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5C586E] sm:text-base">
              {closingCtaCopy}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/careers"
              className="cut-corner-br inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap bg-[#200C78] px-5 py-3 text-sm font-semibold uppercase tracking-wider text-[#F7F6F2] transition-colors hover:bg-[#2C1299]"
            >
              <span>View Open Positions</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <MagneticButton>
              <Link
                href="/apply?position=flex-driver-program"
                className="inline-flex min-h-[48px] items-center whitespace-nowrap border border-[#0E0B1F] px-5 py-3 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#F7F6F2]"
              >
                <span>Apply as Flex Driver</span>
              </Link>
            </MagneticButton>
          </div>
        </div>
      </section>
    </div>
  );
}
