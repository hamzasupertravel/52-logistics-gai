import type { Metadata } from 'next';
import Image from 'next/image';
import { ExternalLink, Mail, MapPin, ShieldCheck } from 'lucide-react';
import { PublicMotionProvider } from '@/components/motion/PublicMotionProvider';
import {
  MagneticButton,
  ParallaxOrbitLayer,
  SplitHeadline,
  TrustPointsMarquee,
} from '@/components/motion/MotionPrimitives';
import {
  APPROVED_ABOUT_PARAGRAPHS,
  APPROVED_CONTACT_COPY,
  APPROVED_HOME_COPY,
} from '@/lib/public/approved-copy';
import {
  getPublicPageBlocks,
  getPublicSiteSettings,
  getPublicTerminals,
} from '@/lib/public/content';
import { shouldShowTerminalMapPin } from '@/lib/domain/terminals';
import { isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Website Under Construction',
  description: APPROVED_HOME_COPY.heroSupporting,
  robots: {
    index: false,
    follow: false,
  },
};

const TEMPORARY_SOCIAL_LINKS = [
  {
    id: 'facebook',
    platform: 'Facebook',
    label: '52 Logistics on Facebook',
    handle: 'facebook.com/52logisticsinc',
    url: 'https://www.facebook.com/52logisticsinc',
    accessibleLabel: 'Visit 52 Logistics, Inc. on Facebook (opens in a new tab)',
  },
  {
    id: 'linkedin',
    platform: 'LinkedIn',
    label: '52 Logistics on LinkedIn',
    handle: 'linkedin.com/in/52-logistics',
    url: 'https://www.linkedin.com/in/52-logistics/',
    accessibleLabel: 'Visit 52 Logistics, Inc. on LinkedIn (opens in a new tab)',
  },
] as const;

export default async function UnderConstructionPage() {
  const stagingMode = isStaging();
  const [homePageData, aboutPageData, contactPageData, settings, rawTerminals] = await Promise.all([
    getPublicPageBlocks('home'),
    getPublicPageBlocks('about'),
    getPublicPageBlocks('contact'),
    getPublicSiteSettings(),
    getPublicTerminals(),
  ]);

  const homeBlocks = homePageData.blocks;
  const aboutBlocks = aboutPageData.blocks;
  const contactBlocks = contactPageData.blocks;

  const heroSupporting = homeBlocks.hero_supporting?.body || APPROVED_HOME_COPY.heroSupporting;
  const trustPointsRaw = homeBlocks.trust_points?.body;
  const trustPoints = trustPointsRaw
    ? trustPointsRaw
        .split(/[•;]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [...APPROVED_HOME_COPY.trustPoints];
  const driverRespectCopy =
    homeBlocks.driver_respect_section?.body || APPROVED_HOME_COPY.driverRespectSection;
  const aboutParagraphs = APPROVED_ABOUT_PARAGRAPHS.map((item) => ({
    ...item,
    body: aboutBlocks[item.key]?.body || item.body,
  }));
  const contactMainCopy = contactBlocks.main_copy?.body || APPROVED_CONTACT_COPY;

  const activeTerminals = rawTerminals.filter((t) => t.is_active);
  const terminalSummaryText =
    activeTerminals.length > 0
      ? `Operating across ${activeTerminals
          .map((t) => `${t.name} (${t.city}, ${t.state})`)
          .join(' and ')}, supporting Linehaul URR, Hybrid and P&D URR, and Flex operations with safety and accountability.`
      : 'Supporting Linehaul URR, Hybrid and P&D URR, and Flex operations with safety and accountability.';

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      {/* Standalone minimal top bar matching SiteHeader aesthetics without site nav links */}
      <header className="sticky top-0 z-40 w-full border-b border-[#2C2747] bg-[#0E0B1F] text-[#F7F6F2]">
        <div className="mx-auto flex h-16 w-full max-w-[1440px] items-stretch justify-between pr-3 sm:pr-6 lg:pr-8">
          <a
            href="#top"
            aria-label="52 Logistics, Inc."
            className="cut-bay-right flex shrink-0 items-center bg-[#F7F6F2] pl-3 pr-7 transition-opacity hover:opacity-95 sm:pl-5 sm:pr-10"
          >
            <Image
              src="/brand/logo-header.png"
              alt="52 Logistics, Inc."
              width={118}
              height={92}
              priority
              className="h-10 w-auto object-contain sm:h-12"
            />
          </a>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <a
              href="#company-introduction"
              className="hidden min-h-[40px] items-center whitespace-nowrap shrink-0 border border-[#F7F6F2]/30 px-3.5 py-2 text-xs font-semibold tracking-wide text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C] sm:inline-flex"
            >
              About 52 Logistics
            </a>
            <a
              href="#social-handles"
              className="cut-corner-br inline-flex min-h-[40px] items-center whitespace-nowrap shrink-0 bg-[#F4640C] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824] sm:px-4"
            >
              Social Handles
            </a>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        <PublicMotionProvider>
          {/* Hero: Under Construction Notice + Approved Summary + Direct Social Handles + Temporary Hero Image */}
          <section id="top" className="relative overflow-hidden bg-[#0E0B1F] text-[#F7F6F2]">
            <ParallaxOrbitLayer
              yPercent={-16}
              className="pointer-events-none absolute -right-40 -top-24 hidden h-[620px] w-[620px] rounded-full border-[30px] border-[#200C78]/50 lg:block"
            />
            <ParallaxOrbitLayer
              yPercent={-8}
              className="pointer-events-none absolute -right-12 top-16 hidden h-[440px] w-[440px] rounded-full border-[4px] border-[#F4640C]/45 lg:block"
            />

            <div className="relative mx-auto max-w-[1440px] px-4 pb-14 pt-12 sm:px-6 sm:pb-16 sm:pt-16 lg:px-8 lg:pb-20 lg:pt-20">
              <div className="max-w-4xl">
                <div className="mb-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium uppercase tracking-widest text-[#A9A5BA]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
                  <span>
                    Terminal 170 — Harrisburg (Lewisberry, PA) &amp; Terminal 176 — East Harrisburg
                    (Middletown, PA)
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span>Independent Contracted Service Provider</span>
                </div>

                <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[#F4640C]">
                  52 Logistics, Inc. · Temporary Notice
                </p>

                <SplitHeadline
                  as="h1"
                  inHero
                  className="font-display-italic mt-2 text-4xl uppercase leading-[0.96] tracking-tight text-[#F7F6F2] sm:text-6xl lg:text-7xl [text-wrap:balance]"
                >
                  Website Under Construction.
                </SplitHeadline>

                <p className="mt-6 max-w-2xl text-base leading-relaxed text-[#A9A5BA] sm:text-lg">
                  {heroSupporting}
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <MagneticButton>
                    <a
                      href={TEMPORARY_SOCIAL_LINKS[0].url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={TEMPORARY_SOCIAL_LINKS[0].accessibleLabel}
                      className="cut-corner-br inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap shrink-0 bg-[#F4640C] px-6 py-3 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
                    >
                      <span>{TEMPORARY_SOCIAL_LINKS[0].platform}</span>
                      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </a>
                  </MagneticButton>

                  <a
                    href={TEMPORARY_SOCIAL_LINKS[1].url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={TEMPORARY_SOCIAL_LINKS[1].accessibleLabel}
                    className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap shrink-0 border border-[#F4640C]/60 px-6 py-3 text-sm font-semibold uppercase tracking-wider text-[#F4640C] transition-colors hover:bg-[#F4640C] hover:text-[#0E0B1F]"
                  >
                    <span>{TEMPORARY_SOCIAL_LINKS[1].platform}</span>
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>

                  <a
                    href="#company-introduction"
                    className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap shrink-0 border border-[#F7F6F2]/35 px-6 py-3 text-sm font-semibold uppercase tracking-wider text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C]"
                  >
                    <span>Company Introduction</span>
                  </a>
                </div>
              </div>
            </div>

            <div className="lane-divider w-full" aria-hidden="true" />
            <TrustPointsMarquee points={trustPoints} />
          </section>

          {/* Approved Company Introduction */}
          <section
            id="company-introduction"
            className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
          >
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start">
              <div className="space-y-6 lg:col-span-5 lg:sticky lg:top-24">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
                  About 52 Logistics, Inc.
                </p>
                <SplitHeadline
                  as="h2"
                  className="font-display-italic text-3xl uppercase leading-none text-[#200C78] sm:text-5xl [text-wrap:balance]"
                >
                  Dependable Freight Service Starts With Strong People.
                </SplitHeadline>
                <p className="text-base leading-relaxed text-[#0E0B1F]">{driverRespectCopy}</p>

                <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 text-xs text-[#5C586E]">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]"
                      aria-hidden="true"
                    />
                    <p className="leading-relaxed text-[#0E0B1F]">
                      {settings.brandQualifier.text}
                      {!settings.brandQualifier.verified && (
                        <span className="ml-1.5 text-[#5C586E]">
                          (Pending confirmation / legal review)
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-10 lg:col-span-7">
                {aboutParagraphs.map((item) => (
                  <article
                    key={item.key}
                    className="border-b border-[#DDD9CF] pb-8 last:border-b-0 last:pb-0"
                  >
                    <h3 className="font-display-italic text-2xl uppercase text-[#200C78] sm:text-3xl">
                      {item.heading}
                    </h3>
                    <p className="mt-3 text-base leading-relaxed text-[#0E0B1F] sm:text-lg">
                      {item.body}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* Official Social Handles & Direct Approved Company Contacts */}
          <section
            id="social-handles"
            className="border-t border-[#DDD9CF] bg-[#FFFFFF] py-16 lg:py-20"
          >
            <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
              <div className="max-w-3xl border-b border-[#DDD9CF] pb-6">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
                  Official Channels
                </p>
                <h2 className="font-display-italic mt-2 text-3xl uppercase text-[#0E0B1F] sm:text-4xl [text-wrap:balance]">
                  Follow 52 Logistics on Our Official Social Handles
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#5C586E] sm:text-base">
                  While our full website is under construction, connect with 52 Logistics, Inc.
                  through Facebook, LinkedIn, or our direct email channels below.
                </p>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
                {/* Social Handles Panel */}
                <div className="lg:col-span-7">
                  <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-6 sm:p-8">
                    <h3 className="font-display-italic text-2xl uppercase text-[#200C78]">
                      Official Social Handles
                    </h3>

                    <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {TEMPORARY_SOCIAL_LINKS.map((link) => (
                        <a
                          key={link.id}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={link.accessibleLabel}
                          className="cut-corner-br group flex min-h-[84px] items-center justify-between gap-4 border border-[#DDD9CF] bg-[#FFFFFF] p-4 transition-colors hover:border-[#F4640C]"
                        >
                          <div className="min-w-0">
                            <span className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B34100]">
                              {link.platform}
                            </span>
                            <span className="mt-1 block truncate text-sm font-bold text-[#0E0B1F] group-hover:text-[#200C78]">
                              {link.label}
                            </span>
                            <span className="mt-0.5 block truncate font-mono text-xs text-[#5C586E]">
                              {link.handle}
                            </span>
                          </div>
                          <ExternalLink
                            className="h-4 w-4 shrink-0 text-[#5C586E] transition-colors group-hover:text-[#F4640C]"
                            aria-hidden="true"
                          />
                        </a>
                      ))}
                    </div>
                  </div>

                  {/* Terminals summary */}
                  {activeTerminals.length > 0 && (
                    <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {activeTerminals.map((t) => {
                        const showPin = shouldShowTerminalMapPin(t);
                        const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          `${t.street}, ${t.city}, ${t.state} ${t.zip}`
                        )}`;
                        return (
                          <div key={t.id} className="border border-[#DDD9CF] bg-[#F7F6F2] p-5">
                            <p className="text-sm font-bold text-[#200C78]">
                              {t.name} ({t.operation_types || 'Operations'})
                            </p>
                            <p className="mt-1.5 font-mono text-xs text-[#0E0B1F]">
                              {t.street}
                              <br />
                              {t.city}, {t.state} {t.zip}
                            </p>
                            {showPin ? (
                              <a
                                href={mapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] underline underline-offset-2 hover:text-[#B34100]"
                              >
                                <MapPin className="h-3.5 w-3.5 text-[#F4640C]" aria-hidden="true" />
                                <span>View Map Pin</span>
                              </a>
                            ) : !t.address_verified && stagingMode ? (
                              <p className="mt-2 text-xs font-medium text-[#B34100]">
                                Address pending owner verification
                              </p>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Direct Approved Contact Directory */}
                <div className="lg:col-span-5">
                  <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-6 sm:p-8">
                    <h3 className="font-display-italic text-2xl uppercase text-[#0E0B1F]">
                      Direct Company Contacts
                    </h3>

                    <div className="mt-5 space-y-4">
                      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#B34100]">
                          <Mail className="h-4 w-4" aria-hidden="true" />
                          <span>Recruiting</span>
                        </div>
                        <a
                          href={`mailto:${settings.contacts.recruiting}`}
                          className="mt-2 inline-block break-all font-mono text-sm font-semibold text-[#200C78] underline underline-offset-4 hover:text-[#B34100]"
                        >
                          {settings.contacts.recruiting}
                        </a>
                      </div>

                      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#200C78]">
                          <Mail className="h-4 w-4" aria-hidden="true" />
                          <span>General Office</span>
                        </div>
                        <a
                          href={`mailto:${settings.contacts.office}`}
                          className="mt-2 inline-block break-all font-mono text-sm font-semibold text-[#200C78] underline underline-offset-4 hover:text-[#B34100]"
                        >
                          {settings.contacts.office}
                        </a>
                      </div>
                    </div>

                    <p className="mt-5 border-t border-[#DDD9CF] pt-4 text-xs leading-relaxed text-[#5C586E]">
                      {contactMainCopy}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </PublicMotionProvider>
      </main>

      {/* Standalone holding footer matching SiteFooter style without unfinished navigation links */}
      <footer className="relative overflow-hidden border-t-4 border-[#F4640C] bg-[#0E0B1F] text-[#F7F6F2]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-40 -top-40 h-[420px] w-[420px] rounded-full border-[18px] border-[#200C78]/45"
        />

        <div className="relative mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:items-start">
            <div className="md:col-span-6">
              <Image
                src="/brand/logo-dark.png"
                alt="52 Logistics, Inc."
                width={176}
                height={137}
                className="h-20 w-auto object-contain"
              />
              <p className="mt-4 max-w-lg text-sm leading-relaxed text-[#A9A5BA]">
                {terminalSummaryText}
              </p>
            </div>

            <div className="md:col-span-6">
              <h2 className="font-display-italic text-lg uppercase tracking-wide text-[#F7F6F2]">
                Contacts &amp; Official Accounts
              </h2>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <a
                  href={`mailto:${settings.contacts.recruiting}`}
                  className="text-[#F7F6F2] hover:text-[#F4640C]"
                >
                  {settings.contacts.recruiting}
                </a>
                <a
                  href={`mailto:${settings.contacts.office}`}
                  className="text-[#F7F6F2] hover:text-[#F4640C]"
                >
                  {settings.contacts.office}
                </a>
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                {TEMPORARY_SOCIAL_LINKS.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={link.accessibleLabel}
                    className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#2C2747] px-3 py-1.5 text-xs font-medium text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C]"
                  >
                    <span>{link.platform}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-[#2C2747] pt-6">
            <p className="max-w-3xl text-xs leading-relaxed text-[#A9A5BA]">
              {settings.brandQualifier.text}{' '}
              {!settings.brandQualifier.verified && (
                <span className="text-[#F7F6F2]/75">
                  (Trademark wording pending owner/legal approval)
                </span>
              )}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
