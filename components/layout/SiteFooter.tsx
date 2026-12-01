import Link from 'next/link';
import Image from 'next/image';
import { ExternalLink, Mail, MapPin } from 'lucide-react';
import type { PublicTerminal } from '@/lib/public/content';

export interface ApprovedSocialLink {
  id: string;
  platform: string;
  label: string;
  url: string;
  accessible_label: string;
  verified_at?: string | null;
  placement?: string | null;
  campaign_code?: string | null;
}

interface SiteFooterProps {
  socialLinks?: ApprovedSocialLink[];
  terminals?: PublicTerminal[];
  brandQualifierText?: string;
  brandQualifierVerified?: boolean;
}

const DEFAULT_FOOTER_TERMINALS: Array<{
  code: string;
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  operation_types: string;
  address_verified: boolean;
}> = [
  {
    code: '170',
    name: 'Terminal 170',
    street: '510 Industrial Dr.',
    city: 'Lewisberry',
    state: 'PA',
    zip: '17339',
    operation_types: 'Linehaul URR',
    address_verified: false,
  },
  {
    code: '176',
    name: 'Terminal 176',
    street: '111 Fulling Mill Rd.',
    city: 'Middletown',
    state: 'PA',
    zip: '17057',
    operation_types: 'Hybrid and P&D URR',
    address_verified: false,
  },
];

export function SiteFooter({
  socialLinks = [],
  terminals,
  brandQualifierText = '52 Logistics, Inc. is an independent contracted service provider. FedEx names and marks remain the property of their respective owner.',
  brandQualifierVerified = false,
}: SiteFooterProps) {
  const displayTerminals =
    terminals && terminals.length > 0 ? terminals : DEFAULT_FOOTER_TERMINALS;

  return (
    <footer className="relative overflow-hidden border-t-4 border-[#F4640C] bg-[#0E0B1F] text-[#F7F6F2]">
      {/* Architectural orbit arc accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-40 -top-40 h-[420px] w-[420px] rounded-full border-[18px] border-[#200C78]/45"
      />

      <div className="relative mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          {/* Brand column */}
          <div className="md:col-span-5">
            <Link href="/" className="inline-block" aria-label="52 Logistics, Inc. Home">
              <Image
                src="/brand/logo-dark.png"
                alt="52 Logistics, Inc."
                width={176}
                height={137}
                className="h-24 w-auto object-contain"
              />
            </Link>

            <p className="mt-5 max-w-md text-sm leading-relaxed text-[#A9A5BA]">
              Operating across Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA),
              supporting Linehaul URR, Hybrid and P&amp;D URR, and Flex operations with safety and
              accountability.
            </p>

            <div className="mt-4 space-y-2.5 text-sm text-[#F7F6F2]">
              {displayTerminals.map((t) => (
                <div key={t.code} className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
                  <div>
                    <p className="font-medium">
                      {t.name} ({t.operation_types || 'Operations'})
                    </p>
                    <p className="text-xs text-[#A9A5BA]">
                      {t.street}, {t.city}, {t.state} {t.zip}
                      {!t.address_verified ? ' · Map pin unverified' : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Navigation column */}
          <div className="md:col-span-3">
            <h2 className="font-display-italic text-lg uppercase tracking-wide text-[#F7F6F2]">
              Navigation
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link href="/" className="text-[#A9A5BA] transition-colors hover:text-[#F4640C]">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/about" className="text-[#A9A5BA] transition-colors hover:text-[#F4640C]">
                  About Us
                </Link>
              </li>
              <li>
                <Link href="/careers" className="text-[#A9A5BA] transition-colors hover:text-[#F4640C]">
                  Careers &amp; Open Positions
                </Link>
              </li>
              <li>
                <Link
                  href="/driver-resources"
                  className="text-[#A9A5BA] transition-colors hover:text-[#F4640C]"
                >
                  Driver Resources Preview
                </Link>
              </li>
              <li>
                <Link href="/contact" className="text-[#A9A5BA] transition-colors hover:text-[#F4640C]">
                  Contact
                </Link>
              </li>
              <li>
                <Link href="/faq" className="text-[#A9A5BA] transition-colors hover:text-[#F4640C]">
                  FAQ
                </Link>
              </li>
              <li>
                <Link href="/auth" className="text-[#F4640C] transition-colors hover:text-[#FF7824]">
                  Driver Portal Sign In
                </Link>
              </li>
            </ul>
          </div>

          {/* Direct Contact & Official Links */}
          <div className="md:col-span-4">
            <h2 className="font-display-italic text-lg uppercase tracking-wide text-[#F7F6F2]">
              Contacts &amp; Compliance
            </h2>

            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
                <div>
                  <span className="block text-xs text-[#A9A5BA]">Recruiting</span>
                  <a
                    href="mailto:recruiting@52logisticsinc.com"
                    className="text-[#F7F6F2] hover:text-[#F4640C]"
                  >
                    recruiting@52logisticsinc.com
                  </a>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
                <div>
                  <span className="block text-xs text-[#A9A5BA]">General Office</span>
                  <a
                    href="mailto:office@52logisticsinc.com"
                    className="text-[#F7F6F2] hover:text-[#F4640C]"
                  >
                    office@52logisticsinc.com
                  </a>
                </div>
              </div>
            </div>

            {socialLinks.length > 0 && (
              <div className="mt-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#A9A5BA]">
                  Verified Official Accounts
                </p>
                <div className="mt-2 flex flex-wrap gap-3">
                  {socialLinks.map((link) => (
                    <a
                      key={link.id}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={link.accessible_label}
                      className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#2C2747] px-3 py-1.5 text-xs font-medium text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C]"
                    >
                      <span>{link.label}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Legal & Required Brand Qualifier */}
        <div className="mt-10 border-t border-[#2C2747] pt-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <p className="max-w-3xl text-xs leading-relaxed text-[#A9A5BA]">
              {brandQualifierText}{' '}
              {!brandQualifierVerified && (
                <span className="text-[#F7F6F2]/75">(Trademark wording pending owner/legal approval)</span>
              )}
            </p>

            <nav aria-label="Legal links" className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
              <Link href="/privacy" className="text-[#A9A5BA] hover:text-[#F4640C]">
                Privacy
              </Link>
              <Link href="/applicant-notice" className="text-[#A9A5BA] hover:text-[#F4640C]">
                Applicant Notice
              </Link>
              <Link href="/terms" className="text-[#A9A5BA] hover:text-[#F4640C]">
                Terms
              </Link>
              <Link href="/accessibility" className="text-[#A9A5BA] hover:text-[#F4640C]">
                Accessibility
              </Link>
            </nav>
          </div>
        </div>
      </div>
    </footer>
  );
}
