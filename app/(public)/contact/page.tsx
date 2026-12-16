import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ExternalLink, Mail, MapPin, ShieldAlert } from 'lucide-react';
import { SplitHeadline } from '@/components/motion/MotionPrimitives';
import { APPROVED_CONTACT_COPY } from '@/lib/public/approved-copy';
import {
  getPublicPageBlocks,
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';
import { shouldShowTerminalMapPin } from '@/lib/domain/terminals';
import { isStaging } from '@/lib/env';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('contact');
  return buildPublicMetadata({
    title: page?.title || 'Contact 52 Logistics, Inc. | Recruiting & Office',
    description:
      page?.meta_description ||
      'Contact 52 Logistics, Inc. recruiting or office staff for Terminal 170 — Harrisburg (Lewisberry, PA) and Terminal 176 — East Harrisburg (Middletown, PA) inquiries.',
    path: '/contact',
  });
}

export default async function ContactPage() {
  const stagingMode = isStaging();
  const [{ blocks }, settings, socialLinks, rawTerminals] = await Promise.all([
    getPublicPageBlocks('contact'),
    getPublicSiteSettings(),
    getPublicSocialLinks(),
    getPublicTerminals(),
  ]);
  const terminals = rawTerminals.filter((t) => t.is_active);
  const terminalHeaderList =
    terminals.length > 0
      ? terminals.map((t) => `${t.name} (${t.city}, ${t.state})`).join(' · ')
      : '52 Logistics Operations';

  const mainCopy = blocks.main_copy?.body || APPROVED_CONTACT_COPY;

  return (
    <div>
      <section className="border-b border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
            Direct Company Directory · {terminalHeaderList}
          </p>
          <SplitHeadline
            as="h1"
            inHero
            className="font-display-italic mt-3 text-4xl uppercase leading-none text-[#0E0B1F] sm:text-6xl [text-wrap:balance]"
          >
            Contact 52 Logistics, Inc.
          </SplitHeadline>
          <p className="mt-5 max-w-3xl text-base leading-relaxed text-[#5C586E] sm:text-lg">
            {mainCopy}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left: Official Contact Channels & Multi-Terminal Addresses */}
          <div className="space-y-6 lg:col-span-7">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <article className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#B34100]">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  <span>Recruiting</span>
                </div>
                <h2 className="mt-3 text-lg font-bold text-[#0E0B1F]">
                  Applications &amp; Open Positions
                </h2>
                <p className="mt-2 text-sm text-[#5C586E]">
                  For recruiting questions, application assistance, Flex Driver Program questions, or
                  current Terminal 170 — Harrisburg &amp; Terminal 176 — East Harrisburg openings.
                </p>
                <a
                  href={`mailto:${settings.contacts.recruiting}`}
                  className="mt-4 inline-block break-all font-mono text-sm font-semibold text-[#200C78] underline underline-offset-4 hover:text-[#B34100]"
                >
                  {settings.contacts.recruiting}
                </a>
              </article>

              <article className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#200C78]">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  <span>General Office</span>
                </div>
                <h2 className="mt-3 text-lg font-bold text-[#0E0B1F]">
                  Company &amp; Administration
                </h2>
                <p className="mt-2 text-sm text-[#5C586E]">
                  For general company inquiries, driver portal assistance, or administrative
                  correspondence.
                </p>
                <a
                  href={`mailto:${settings.contacts.office}`}
                  className="mt-4 inline-block break-all font-mono text-sm font-semibold text-[#200C78] underline underline-offset-4 hover:text-[#B34100]"
                >
                  {settings.contacts.office}
                </a>
              </article>
            </div>

            {/* Active Operating Terminals & Map Pin Status */}
            <article className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8 space-y-5">
              <div className="flex items-start gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#0E0B1F]">
                    Operating Terminals &amp; Addresses
                  </h2>
                  <p className="mt-1 text-xs text-[#5C586E]">
                    Interactive map pins remain disabled until each terminal address is verified
                    and enabled by administration.
                  </p>
                </div>
              </div>

              {terminals.length === 0 ? (
                <p className="text-sm text-[#5C586E]">
                  No active operating terminals are currently listed.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {terminals.map((t) => {
                    const showPin = shouldShowTerminalMapPin(t);
                    const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      `${t.street}, ${t.city}, ${t.state} ${t.zip}`
                    )}`;
                    return (
                      <div key={t.id} className="border border-[#DDD9CF] bg-[#F7F6F2] p-4">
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
                            className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#200C78] underline underline-offset-2 hover:text-[#B34100]"
                          >
                            <MapPin className="h-3.5 w-3.5 text-[#F4640C]" aria-hidden="true" />
                            <span>View Map Pin</span>
                          </a>
                        ) : !t.address_verified && stagingMode ? (
                          <p className="mt-2 text-[11px] font-medium text-[#B34100]">
                            Address pending owner verification
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </article>

            {/* Official Social & Indeed Accounts */}
            <article className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8">
              <h2 className="text-base font-bold text-[#0E0B1F]">
                Official Social Media &amp; Job Channels
              </h2>
              {socialLinks.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-3">
                  {socialLinks.map((link) => (
                    <a
                      key={link.id}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={link.accessible_label}
                      className="inline-flex min-h-[44px] items-center gap-2 border border-[#DDD9CF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#F4640C] hover:text-[#B34100]"
                    >
                      <span>{link.label}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-[#5C586E]">
                  No external social accounts are currently published. Verified links appear here and
                  in the footer only after verification and owner approval in the Admin Console.
                </p>
              )}
            </article>
          </div>

          {/* Right: Strict Security & Document Handling Guardrail */}
          <aside className="lg:col-span-5">
            <div className="border-2 border-[#B91C1C]/40 bg-[#FFFFFF] p-6 sm:p-8">
              <div className="flex items-start gap-3">
                <ShieldAlert
                  className="mt-0.5 h-6 w-6 shrink-0 text-[#B91C1C]"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="font-display-italic text-2xl uppercase text-[#0E0B1F]">
                    Do Not Email Sensitive Documents
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#5C586E]">
                    Standard email is not an encrypted channel for identity or screening files. Never
                    send any of the following items to 52 Logistics email addresses:
                  </p>
                </div>
              </div>

              <ul className="mt-5 divide-y divide-[#DDD9CF] border-y border-[#DDD9CF] text-sm text-[#0E0B1F]">
                <li className="py-2.5">Social Security numbers (SSN) or dates of birth</li>
                <li className="py-2.5">Driver’s-license photos or license numbers</li>
                <li className="py-2.5">Background-check documents or MVR reports</li>
                <li className="py-2.5">Drug-testing records or personal medical files</li>
                <li className="py-2.5">Portal passwords, MFA codes, or terminal gate access details</li>
              </ul>

              <p className="mt-5 text-xs leading-relaxed text-[#5C586E]">
                Use only the secure online application workflow or your First Advantage candidate
                portal link when invited.
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/careers"
                  className="cut-corner-br inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
                >
                  <span>View Open Positions</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/faq"
                  className="inline-flex min-h-[44px] items-center border border-[#DDD9CF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                >
                  <span>Read FAQ</span>
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
