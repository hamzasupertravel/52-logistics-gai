import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen, Lock, ShieldAlert, Smartphone } from 'lucide-react';
import { SplitHeadline } from '@/components/motion/MotionPrimitives';
import { getPublicPageBlocks, getPublicResourcesPreview } from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('driver-resources');
  return buildPublicMetadata({
    title: page?.title || 'Driver Resources Preview | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Preview Driver Academy modules, Safety Center topics, and operational systems used at 52 Logistics, Inc.',
    path: '/driver-resources',
  });
}

export default async function DriverResourcesPreviewPage() {
  const { modules, systems, safetyTopics } = await getPublicResourcesPreview();

  return (
    <div>
      {/* Technical Blueprint Header */}
      <section className="border-b border-[#2C2747] bg-[#0E0B1F] text-[#F7F6F2]">
        <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#F4640C]">
                Public Preview · Invitation-Only Driver Portal
              </p>
              <SplitHeadline
                as="h1"
                inHero
                className="font-display-italic mt-3 text-4xl uppercase leading-[0.96] text-[#F7F6F2] sm:text-6xl [text-wrap:balance]"
              >
                Driver Academy, Safety &amp; Systems Overview.
              </SplitHeadline>
              <p className="mt-5 text-base leading-relaxed text-[#A9A5BA]">
                This public overview lists module titles, Safety Center topic categories, and
                operational system names only. Restricted terminal instructions, gate access,
                telephone procedures, handbook text, and quizzes are accessible exclusively inside
                the authenticated Driver Portal.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 shrink-0">
              <Link
                href="/auth"
                className="cut-corner-br inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap bg-[#F4640C] px-5 py-3 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Driver Portal Sign In</span>
              </Link>
              <Link
                href="/careers"
                className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap border border-[#F7F6F2]/30 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-[#F7F6F2] hover:border-[#F4640C] hover:text-[#F4640C]"
              >
                <span>Open Positions</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] space-y-16 px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        {/* 1. Driver Academy Module Titles */}
        <section aria-labelledby="academy-preview-heading">
          <div className="flex flex-col gap-2 border-b border-[#DDD9CF] pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-5 w-5 text-[#200C78]" aria-hidden="true" />
              <h2
                id="academy-preview-heading"
                className="font-display-italic text-3xl uppercase text-[#0E0B1F]"
              >
                Driver Academy Modules
              </h2>
            </div>
            <p className="text-xs text-[#5C586E]">
              Server-verified completion &amp; management sign-off inside Driver Portal
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules.map((mod) => (
              <article
                key={mod.slug}
                className="flex flex-col justify-between border border-[#DDD9CF] bg-[#FFFFFF] p-6"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5C586E]">
                    <span className="font-mono font-semibold text-[#B34100] tabular-nums">
                      MODULE 0{mod.module_number}
                    </span>
                    <span>
                      {mod.is_restricted ? 'Portal restricted' : 'Overview'} ·{' '}
                      {mod.approval_state === 'approved' || mod.approval_state === 'published'
                        ? 'Approved'
                        : 'Pending approval'}
                    </span>
                  </div>
                  <h3 className="mt-3 text-lg font-bold text-[#0E0B1F]">{mod.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5C586E]">{mod.objective}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* 2. Safety Center Topics */}
        <section aria-labelledby="safety-preview-heading">
          <div className="flex flex-col gap-2 border-b border-[#DDD9CF] pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-5 w-5 text-[#B34100]" aria-hidden="true" />
              <h2
                id="safety-preview-heading"
                className="font-display-italic text-3xl uppercase text-[#0E0B1F]"
              >
                Safety Center Topic Index
              </h2>
            </div>
            <p className="text-xs text-[#5C586E]">
              Topic summaries shown for preview only; policies bind drivers once owner-approved
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 divide-y divide-[#DDD9CF] border border-[#DDD9CF] bg-[#FFFFFF] md:grid-cols-2 md:divide-x md:divide-y-0">
            {safetyTopics.map((topic, idx) => (
              <div
                key={topic.slug}
                className="flex flex-col justify-between border-b border-[#DDD9CF] p-5 last:border-b-0 sm:p-6"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5C586E]">
                    <span className="font-mono font-semibold text-[#B34100] tabular-nums">
                      TOPIC 0{idx + 1}
                    </span>
                    <span>{topic.source_name}</span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-[#0E0B1F]">{topic.topic}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5C586E]">
                    {topic.summary_markdown}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center gap-2.5 border border-[#DDD9CF] bg-[#FFFFFF] px-5 py-4 text-xs text-[#5C586E]">
            <Lock className="h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
            <span>
              <strong className="text-[#0E0B1F]">Topic 09 — Terminal, Gate, AVR, and Trip Buddy:</strong>{' '}
              Restricted driver-only operating instructions are stored behind portal authentication
              and omitted from public pages.
            </span>
          </div>
        </section>

        {/* 3. Required Apps & Operational Systems */}
        <section aria-labelledby="systems-preview-heading">
          <div className="flex flex-col gap-2 border-b border-[#DDD9CF] pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-5 w-5 text-[#200C78]" aria-hidden="true" />
              <h2
                id="systems-preview-heading"
                className="font-display-italic text-3xl uppercase text-[#0E0B1F]"
              >
                Operational Apps &amp; Systems
              </h2>
            </div>
            <p className="text-xs text-[#5C586E]">
              Official download links &amp; company setup steps are provided after portal invitation
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {systems.map((sys) => (
              <article
                key={sys.slug}
                className="flex flex-col justify-between border border-[#DDD9CF] bg-[#FFFFFF] p-6"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5C586E]">
                    <span>
                      {sys.is_restricted ? 'Restricted / Portal Only' : 'Company System'}
                    </span>
                    <span>
                      {sys.owner_approved ? 'Approved reference' : 'Pending owner confirmation'}
                    </span>
                  </div>
                  <h3 className="mt-2 text-lg font-bold text-[#0E0B1F]">{sys.name}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5C586E]">{sys.purpose}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border border-[#200C78]/25 bg-[#FFFFFF] p-6">
            <div>
              <h3 className="text-base font-bold text-[#0E0B1F]">
                Portal Accounts Are Invitation Only
              </h3>
              <p className="mt-1 text-sm text-[#5C586E]">
                There is no self-service driver sign-up. Invited personnel activate access via a
                single-use link from 52 Logistics administration.
              </p>
            </div>
            <Link
              href="/auth"
              className="inline-flex min-h-[44px] items-center gap-2 bg-[#200C78] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]"
            >
              <span>Driver &amp; Staff Sign In</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
