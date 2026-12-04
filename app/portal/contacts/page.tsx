import Link from 'next/link';
import { ExternalLink, Mail, MapPin, PhoneCall, ShieldAlert } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getPortalContactsData } from '@/lib/portal/data';
import { shouldShowTerminalMapPin } from '@/lib/domain/terminals';
import { isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function PortalContactsPage() {
  await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const contacts = await getPortalContactsData();
  const stagingMode = isStaging();
  const terminalNames = contacts.terminals.map((t) => t.name).join(' & ');

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          {terminalNames || '52 Logistics, Inc.'} · Approved Channels
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          Company Contacts &amp; Support
        </h1>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0E0B1F]">
            <Mail className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
            <span>Official Company Email Contacts</span>
          </h2>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="font-semibold text-[#0E0B1F]">Driver Operations &amp; General Office</dt>
              <dd className="mt-0.5 font-mono text-xs text-[#200C78]">{contacts.officeEmail}</dd>
              <dd className="mt-1 text-xs text-[#5C586E]">
                Portal support, handbook questions, Academy reset requests, and operational guidance.
              </dd>
            </div>
            <div className="border-t border-[#DDD9CF] pt-4">
              <dt className="font-semibold text-[#0E0B1F]">Recruiting &amp; Onboarding Inquiries</dt>
              <dd className="mt-0.5 font-mono text-xs text-[#200C78]">{contacts.recruitingEmail}</dd>
              <dd className="mt-1 text-xs text-[#5C586E]">
                Applicant inquiries and hiring documentation handoff support.
              </dd>
            </div>
          </dl>
        </section>

        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0E0B1F]">
            <MapPin className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
            <span>Operation &amp; Telephone Reporting</span>
          </h2>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="font-semibold text-[#0E0B1F]">Operating Terminals</dt>
              {contacts.terminals.length === 0 ? (
                <dd className="mt-1 text-xs text-[#5C586E]">
                  Operating terminal directory details are currently being confirmed.
                </dd>
              ) : (
                <dd className="mt-2 space-y-3 text-xs text-[#5C586E]">
                  {contacts.terminals.map((t) => {
                    const showPin = shouldShowTerminalMapPin(t);
                    const fullAddress = `${t.street}, ${t.city}, ${t.state} ${t.zip}`;
                    return (
                      <div key={t.code} className="border-l-2 border-[#DDD9CF] pl-3">
                        <p className="font-semibold text-[#0E0B1F]">
                          {t.name} · {t.operation_types}
                        </p>
                        <p className="mt-0.5">{fullAddress}</p>
                        {showPin ? (
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#200C78] hover:underline"
                          >
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                            <span>Open Map Pin</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        ) : stagingMode && !t.address_verified ? (
                          <p className="mt-0.5 font-mono text-[11px] text-[#B45309]">
                            Address pending owner verification
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </dd>
              )}
            </div>
            <div className="border-t border-[#DDD9CF] pt-4">
              <dt className="font-semibold text-[#0E0B1F]">FedEx AVR Reporting Line</dt>
              <dd className="mt-1">
                <a
                  href={`tel:${contacts.avrPhone.replace(/[^0-9+]/g, '')}`}
                  className="inline-flex min-h-[40px] items-center gap-2 bg-[#F4640C] px-4 py-2 font-mono text-xs font-bold text-[#0E0B1F] hover:bg-[#FF7824]"
                >
                  <PhoneCall className="h-4 w-4" aria-hidden="true" />
                  <span>{contacts.avrPhone}</span>
                </a>
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="border border-[#B45309]/40 bg-[#FFFBEB] p-5 text-sm text-[#0E0B1F]">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <div>
            <p className="font-bold">Security &amp; Privacy Reminder</p>
            <p className="mt-1 text-xs leading-relaxed text-[#5C586E]">
              Do not send Social Security numbers, driver&rsquo;s-license photos, medical certificates, background-check documents, passwords, gate codes, or AVR PINs by email or unsecured messages. Emergency roadside danger should always go directly to 911 first, then company dispatch according to approved procedures.
            </p>
            <Link
              href="/portal/report-incident"
              className="mt-3 inline-flex min-h-[36px] items-center border border-[#B91C1C] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2]"
            >
              Report a Technology or Data Incident
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
