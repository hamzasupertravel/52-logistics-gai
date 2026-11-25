import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, HelpCircle, Mail } from 'lucide-react';
import { SplitHeadline } from '@/components/motion/MotionPrimitives';
import { FaqAccordion, type FaqItem } from '@/components/public/FaqAccordion';
import { getPublicPageBlocks } from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('faq');
  return buildPublicMetadata({
    title: page?.title || 'Frequently Asked Questions | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Answers to common questions about applying and driving with 52 Logistics, Inc. in Harrisburg, PA.',
    path: '/faq',
  });
}

const DEFAULT_FAQ_ITEMS: FaqItem[] = [
  {
    id: 'based',
    question: 'Where is 52 Logistics based?',
    answer:
      'Our current operation is based at FedEx – Harrisburg, Terminal 170. The owner-supplied address will be verified before launch.',
  },
  {
    id: 'how-to-apply',
    question: 'How do I apply?',
    answer:
      'Choose an opening on the Careers page and complete the secure application. You may save and return using your private resume link.',
  },
  {
    id: 'guarantee',
    question: 'Does applying guarantee employment?',
    answer:
      'No. Submission begins the review process and does not create an employment agreement or guarantee an interview, screening invitation, or position.',
  },
  {
    id: 'after-apply',
    question: 'What happens after I apply?',
    answer:
      'Recruiting reviews your application. If you advance, 52 Logistics may initiate a separate screening process through First Advantage, which will contact you through its secure candidate experience.',
  },
  {
    id: 'sensitive-docs',
    question: 'Should I send sensitive documents by email?',
    answer:
      'No. Use only the secure method provided by recruiting or the approved third-party provider.',
  },
  {
    id: 'mobile-apply',
    question: 'Can I apply from my phone?',
    answer:
      'Yes. The complete application, signature, save/resume, and approved uploads work on current iPhone and Android browsers.',
    approvalNote: 'Customer-facing wording status: Pending owner approval before final production publication.',
  },
];

export default async function FaqPage() {
  const { page, blocks } = await getPublicPageBlocks('faq');
  const phoneApproved = page?.approval_state === 'approved' || page?.approval_state === 'published';

  const items = DEFAULT_FAQ_ITEMS.map((item) => {
    const override = blocks[`faq_${item.id}`];
    return {
      ...item,
      question: override?.title || item.question,
      answer: override?.body || item.answer,
      approvalNote: item.id === 'mobile-apply' && phoneApproved ? undefined : item.approvalNote,
    };
  });

  return (
    <div>
      <section className="border-b border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
            Candidate &amp; Operations Guidance
          </p>
          <SplitHeadline
            as="h1"
            inHero
            className="font-display-italic mt-3 text-4xl uppercase leading-none text-[#0E0B1F] sm:text-6xl [text-wrap:balance]"
          >
            Frequently Asked Questions.
          </SplitHeadline>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#5C586E]">
            Clear answers about Harrisburg Terminal 170 operations, submitting an application,
            First Advantage screening, and document security.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <FaqAccordion items={items} />
          </div>

          <aside className="space-y-6 lg:col-span-4">
            <div className="border border-[#DDD9CF] bg-[#0E0B1F] p-6 text-[#F7F6F2]">
              <HelpCircle className="h-5 w-5 text-[#F4640C]" aria-hidden="true" />
              <h2 className="font-display-italic mt-3 text-2xl uppercase text-[#F7F6F2]">
                Ready to Apply?
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#A9A5BA]">
                Browse all six current Harrisburg schedules or jump straight into the mobile-friendly
                application.
              </p>
              <div className="mt-5 flex flex-col gap-3">
                <Link
                  href="/careers"
                  className="cut-corner-br inline-flex min-h-[44px] items-center justify-center gap-2 bg-[#F4640C] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824]"
                >
                  <span>View Open Positions</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/apply"
                  className="inline-flex min-h-[44px] items-center justify-center border border-[#F7F6F2]/30 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#F7F6F2] hover:border-[#F4640C] hover:text-[#F4640C]"
                >
                  <span>Start Application</span>
                </Link>
              </div>
            </div>

            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#200C78]">
                <Mail className="h-4 w-4 text-[#F4640C]" aria-hidden="true" />
                <span>Need Assistance?</span>
              </div>
              <p className="mt-2 text-sm text-[#5C586E]">
                Contact recruiting directly without sending sensitive ID or medical documents by
                email.
              </p>
              <a
                href="mailto:recruiting@52logisticsinc.com"
                className="mt-3 inline-block break-all font-mono text-xs font-semibold text-[#200C78] underline hover:text-[#B34100]"
              >
                recruiting@52logisticsinc.com
              </a>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
