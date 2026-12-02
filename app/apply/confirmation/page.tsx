import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckCircle2, Home, Mail, ShieldCheck } from 'lucide-react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { verifyConfirmationRef } from '@/lib/security/tokens';
import {
  getPublicSiteSettings,
  getPublicSocialLinks,
  getPublicTerminals,
} from '@/lib/public/content';
import { hasSmtpConfig, isStaging } from '@/lib/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Application Confirmation | 52 Logistics, Inc.',
  robots: { index: false, follow: false },
};

export default async function ApplicationConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string; sig?: string }>;
}) {
  const [{ ref = '', sig = '' }, terminals, siteSettings, socialLinks] = await Promise.all([
    searchParams,
    getPublicTerminals(),
    getPublicSiteSettings(),
    getPublicSocialLinks(),
  ]);

  const verified = Boolean(ref && sig && verifyConfirmationRef(ref, sig));
  let receipt: {
    reference_number: string;
    job_title_snapshot: string;
    typed_signature: string;
    signed_at: string;
  } | null = null;
  let terminalLabel = 'Terminal 170 (Lewisberry, PA) / Terminal 176 (Middletown, PA)';

  if (verified) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const [{ data: subData }, { data: appData }] = await Promise.all([
        admin
          .from('application_submissions')
          .select('reference_number, job_title_snapshot, typed_signature, signed_at')
          .eq('reference_number', ref)
          .maybeSingle(),
        admin
          .from('applications')
          .select('terminal_id, flex_preferred_terminal, terminals(code, name, city, state)')
          .eq('reference_number', ref)
          .maybeSingle(),
      ]);
      receipt = subData ?? null;
      if (appData) {
        const term = Array.isArray(appData.terminals) ? appData.terminals[0] : appData.terminals;
        if (term) {
          terminalLabel = `${term.name} (${term.city}, ${term.state})`;
        } else if (appData.flex_preferred_terminal === 'either') {
          terminalLabel = 'Flex Driver — Either Active Terminal';
        } else if (appData.flex_preferred_terminal) {
          const matched = terminals.find((t) => t.code === appData.flex_preferred_terminal);
          terminalLabel = matched
            ? `Flex Driver — Preferred ${matched.name} (${matched.city}, ${matched.state})`
            : `Flex Driver — Preferred Terminal ${appData.flex_preferred_terminal}`;
        }
      }
    }
  }

  const smtpConfigured = hasSmtpConfig();

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#0E0B1F]">
      <SiteHeader isStaging={isStaging()} />

      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-[820px] px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <div className="mb-6">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Home</span>
            </Link>
          </div>

          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3 border-b border-[#DDD9CF] pb-5">
              <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-[#15803D]" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-[#15803D]">
                  Application Certified &amp; Recorded
                </p>
                <h1 className="font-display-italic mt-1 text-3xl uppercase leading-none text-[#0E0B1F] sm:text-4xl">
                  Thank You for Applying
                </h1>
                {receipt && (
                  <p className="mt-2 font-mono text-sm font-bold text-[#200C78] tabular-nums">
                    Reference Number: {receipt.reference_number}
                  </p>
                )}
              </div>
            </div>

            {receipt ? (
              <div className="grid grid-cols-1 gap-3 border border-[#DDD9CF] bg-[#F7F6F2] p-5 text-xs sm:grid-cols-2">
                <div>
                  <span className="block uppercase tracking-wider text-[#5C586E]">
                    Opening Applied For
                  </span>
                  <span className="mt-0.5 block font-semibold text-[#0E0B1F]">
                    {receipt.job_title_snapshot}
                  </span>
                </div>
                <div>
                  <span className="block uppercase tracking-wider text-[#5C586E]">
                    Operation Location
                  </span>
                  <span className="mt-0.5 block font-semibold text-[#0E0B1F]">
                    {terminalLabel}
                  </span>
                </div>
                <div>
                  <span className="block uppercase tracking-wider text-[#5C586E]">
                    Electronic Signature
                  </span>
                  <span className="mt-0.5 block font-semibold text-[#0E0B1F]">
                    {receipt.typed_signature}
                  </span>
                </div>
                <div>
                  <span className="block uppercase tracking-wider text-[#5C586E]">
                    Certified Timestamp
                  </span>
                  <span className="mt-0.5 block font-mono font-semibold text-[#0E0B1F] tabular-nums">
                    {new Date(receipt.signed_at).toLocaleString('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#5C586E]">
                Your application submission was received for recruiting review across Terminal 170
                (Lewisberry) and Terminal 176 (Middletown).
              </p>
            )}

            <div className="border border-[#200C78]/25 bg-[#F7F6F2] p-5 space-y-2.5 text-sm text-[#0E0B1F]">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#200C78]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>What Happens Next</span>
              </h2>
              <p className="text-sm leading-relaxed text-[#5C586E]">
                Our recruiting team reviews each submission manually. Submitting an application
                does not guarantee employment or establish a fixed work schedule. If your
                qualifications match an active need and you advance in the process, 52 Logistics
                may send a separate invitation to complete regulated screening through First
                Advantage.
              </p>
              <p className="flex items-start gap-2 pt-1 text-xs text-[#5C586E]">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
                <span>
                  {smtpConfigured
                    ? 'A confirmation copy was sent to your application email address.'
                    : 'Email delivery notice: Not sent — SMTP email service is not configured yet in this staging environment. Save or print your Reference Number above.'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 bg-[#0E0B1F] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78]"
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                <span>Home</span>
              </Link>
              <Link
                href="/careers"
                className="inline-flex min-h-[44px] items-center gap-2 border border-[#0E0B1F] bg-[#FFFFFF] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]"
              >
                <span>View Open Positions</span>
              </Link>
            </div>
          </section>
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
