import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import {
  ClipRevealFrame,
  OnboardingTimeline,
  SplitHeadline,
  VelocitySkewFrame,
  type TimelineItem,
} from '@/components/motion/MotionPrimitives';
import { AuthenticMediaSlot } from '@/components/public/AuthenticMediaSlot';
import {
  getApprovedPublicMedia,
  getPublicPageBlocks,
  getPublicSiteSettings,
} from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('about');
  return buildPublicMetadata({
    title: page?.title || 'About 52 Logistics, Inc. | Harrisburg Terminal 170',
    description:
      page?.meta_description ||
      'Learn about 52 Logistics, Inc., an independent contracted service provider supporting FedEx linehaul operations from Harrisburg Terminal 170.',
    path: '/about',
  });
}

const DEFAULT_PARAGRAPHS = [
  {
    key: 'paragraph_1',
    heading: '01. Harrisburg Terminal 170 Operation',
    body: '52 Logistics, Inc. is a Harrisburg-based transportation company and contracted service provider supporting FedEx linehaul operations from Terminal 170. We are focused on dependable service, safe operating practices, well-maintained equipment, and the disciplined communication required to move freight consistently.',
  },
  {
    key: 'paragraph_2',
    heading: '02. Built on Strong People',
    body: 'Our company was built on the belief that strong transportation performance starts with strong people. We set clear expectations, provide structured onboarding, centralize the tools and information drivers need, and maintain direct communication between drivers and management. From the application process through ongoing training and company announcements, our goal is to make every step organized, professional, and easy to follow.',
  },
  {
    key: 'paragraph_3',
    heading: '03. Operations & Core Values',
    body: '52 Logistics currently operates from the Harrisburg terminal with a professionally maintained fleet. Our drivers support linehaul, pickup and delivery, hybrid, and spare coverage according to the needs of the operation. We value safety, accountability, punctuality, care of equipment, accurate documentation, and respect—for customers, terminal partners, the public, and one another.',
  },
  {
    key: 'paragraph_4',
    heading: '04. Driver-Centered Systems',
    body: 'We are continuing to strengthen our company through better systems, better training access, and a driver-centered digital experience. Qualified professionals who take pride in doing the job correctly are invited to explore our current opportunities.',
  },
];

const ONBOARDING_STEPS: TimelineItem[] = [
  {
    number: '01',
    title: 'Direct Online Application',
    description:
      'Choose a current Harrisburg schedule and submit one mobile-ready application with save-and-resume support.',
  },
  {
    number: '02',
    title: 'Recruiting Review & First Advantage Handoff',
    description:
      'Recruiting reviews your submission. Candidates who advance complete screening through First Advantage directly.',
  },
  {
    number: '03',
    title: 'Invitation-Only Driver Portal Activation',
    description:
      'Hired drivers receive a single-use invitation link to activate their personal portal account.',
  },
  {
    number: '04',
    title: 'Driver Academy & Management Verification',
    description:
      'Complete Handbook electronic signature, required app setup, Safety Center review, and management sign-off.',
  },
];

export default async function AboutPage() {
  const [{ blocks }, media, settings] = await Promise.all([
    getPublicPageBlocks('about'),
    getApprovedPublicMedia(),
    getPublicSiteSettings(),
  ]);

  const paragraphs = DEFAULT_PARAGRAPHS.map((item) => ({
    ...item,
    body: blocks[item.key]?.body || item.body,
  }));

  const galleryAssets = media.filter((m) =>
    `${m.page_use} ${m.asset_set}`.toLowerCase().includes('gallery')
  );

  return (
    <div>
      {/* Editorial Manifesto Masthead */}
      <section className="border-b border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
            About 52 Logistics, Inc. · FedEx – Harrisburg, Terminal 170
          </p>
          <SplitHeadline
            as="h1"
            inHero
            className="font-display-italic mt-3 max-w-4xl text-4xl uppercase leading-[0.96] text-[#0E0B1F] sm:text-6xl [text-wrap:balance]"
          >
            Dependable Linehaul Service Starts With Strong People.
          </SplitHeadline>

          <div className="mt-8 flex flex-col gap-4 border border-[#DDD9CF] bg-[#F7F6F2] p-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
              <p className="max-w-3xl text-sm leading-relaxed text-[#0E0B1F]">
                {settings.brandQualifier.text}
                {!settings.brandQualifier.verified && (
                  <span className="ml-2 text-xs text-[#5C586E]">
                    (Trademark wording pending owner/legal approval)
                  </span>
                )}
              </p>
            </div>
            <Link
              href="/careers"
              className="cut-corner-br inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
            >
              <span>View Openings</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Sticky Editorial Index & 4-Paragraph Company Narrative */}
      <section className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
          <div className="space-y-8 lg:col-span-5 lg:sticky lg:top-24 lg:self-start">
            <VelocitySkewFrame>
              <ClipRevealFrame>
                <AuthenticMediaSlot
                  media={media}
                  pageUseKeywords={['about', 'detail']}
                  preferredOrientation="portrait"
                  aspectClass="aspect-[4/3]"
                  slotTitle="Branded Tractor & Door Detail"
                  slotDescription="Authentic company tractor and Harrisburg identification detail (pending owner-approved edited master)."
                />
              </ClipRevealFrame>
            </VelocitySkewFrame>

            <nav
              aria-label="About page sections"
              className="hidden border border-[#DDD9CF] bg-[#FFFFFF] p-6 lg:block"
            >
              <p className="text-xs font-semibold uppercase tracking-widest text-[#5C586E]">
                Section Index
              </p>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li>
                  <a href="#company-narrative" className="font-medium text-[#0E0B1F] hover:text-[#B34100]">
                    01. Company Principles &amp; Standards
                  </a>
                </li>
                <li>
                  <a href="#onboarding-path" className="font-medium text-[#0E0B1F] hover:text-[#B34100]">
                    02. Organized Driver Onboarding
                  </a>
                </li>
                <li>
                  <a href="#fleet-gallery" className="font-medium text-[#0E0B1F] hover:text-[#B34100]">
                    03. Fleet Visual Standards
                  </a>
                </li>
              </ul>
            </nav>
          </div>

          <div id="company-narrative" className="space-y-12 lg:col-span-7">
            {paragraphs.map((item) => (
              <article key={item.key} className="border-b border-[#DDD9CF] pb-10 last:border-b-0">
                <h2 className="font-display-italic text-2xl uppercase text-[#200C78] sm:text-3xl">
                  {item.heading}
                </h2>
                <p className="mt-4 text-base leading-relaxed text-[#0E0B1F] sm:text-lg">
                  {item.body}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Scrubbed Onboarding Timeline */}
      <section
        id="onboarding-path"
        className="border-y border-[#DDD9CF] bg-[#FFFFFF] py-16 lg:py-24"
      >
        <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
              Structured Support
            </p>
            <SplitHeadline
              as="h2"
              className="font-display-italic mt-3 text-3xl uppercase leading-none text-[#0E0B1F] sm:text-4xl [text-wrap:balance]"
            >
              Organized Onboarding From Day One.
            </SplitHeadline>
            <p className="mt-4 text-sm leading-relaxed text-[#5C586E] sm:text-base">
              Every new driver moves through the same documented workflow so expectations, safety
              standards, and system setup are clear before dispatching from Harrisburg Terminal 170.
            </p>
          </div>

          <div className="lg:col-span-7">
            <OnboardingTimeline items={ONBOARDING_STEPS} />
          </div>
        </div>
      </section>

      {/* Fleet Gallery section on About (no roster numbers, no fleet size counter) */}
      <section id="fleet-gallery" className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-3 border-b border-[#DDD9CF] pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
              Fleet Gallery
            </p>
            <h2 className="font-display-italic mt-2 text-3xl uppercase text-[#0E0B1F] sm:text-4xl">
              Authentic Equipment Presentation
            </h2>
          </div>
          <p className="max-w-md text-xs text-[#5C586E]">
            Only owner-approved authentic 52 Logistics photographs are published here. Unapproved
            and held assets remain private in the Admin Media Register.
          </p>
        </div>

        {galleryAssets.length > 0 ? (
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {galleryAssets.map((asset) => (
              <ClipRevealFrame key={asset.id}>
                <AuthenticMediaSlot
                  media={[asset]}
                  aspectClass="aspect-[4/3]"
                  slotTitle="52 Logistics Equipment"
                  slotDescription={asset.alt_text}
                />
              </ClipRevealFrame>
            ))}
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
            <ClipRevealFrame>
              <AuthenticMediaSlot
                aspectClass="aspect-[16/10]"
                slotTitle="Linehaul Tractor Exterior"
                slotDescription="Owner-approved edited photography from Fleet & Terminal Sets A/C/D will display here once reviewed in the Media Register."
              />
            </ClipRevealFrame>
            <ClipRevealFrame>
              <AuthenticMediaSlot
                aspectClass="aspect-[16/10]"
                slotTitle="Freightliner & Peterbilt Equipment Detail"
                slotDescription="Clean, professionally maintained tractor cab and exterior presentation — zero stock images or fabricated equipment."
              />
            </ClipRevealFrame>
          </div>
        )}
      </section>
    </div>
  );
}
