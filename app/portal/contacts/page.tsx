import { redirect } from 'next/navigation';
import { Mail, MapPin, PhoneCall, ShieldAlert } from 'lucide-react';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getPortalContactsData } from '@/lib/portal/data';

export const dynamic = 'force-dynamic';

export default async function PortalContactsPage() {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const contacts = await getPortalContactsData();

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">
          Terminals 170 &amp; 176 · Approved Channels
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
              <dd className="mt-0.5 text-sm text-[#0E0B1F]">{contacts.terminal}</dd>
              <dd className="mt-1 text-xs text-[#5C586E]">
                Terminal 170: 510 Industrial Dr., Lewisberry, PA 17339 · Terminal 176: 111 Fulling
                Mill Rd., Middletown, PA 17057
                {!contacts.addressVerified && ' (Map pins unverified)'}
              </dd>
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
          </div>
        </div>
      </section>
    </div>
  );
}
