import Link from 'next/link';
import { ArrowLeft, FileWarning, Home } from 'lucide-react';
import { SplitHeadline } from '@/components/motion/MotionPrimitives';
import type { PublicContentBlock } from '@/lib/public/content';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

interface LegalDraftPageProps {
  title: string;
  subtitle: string;
  approvalState?: string;
  effectiveNote: string;
  sections: LegalSection[];
  cmsOverrideBlock?: PublicContentBlock;
}

export function LegalDraftPage({
  title,
  subtitle,
  approvalState = 'draft',
  effectiveNote,
  sections,
  cmsOverrideBlock,
}: LegalDraftPageProps) {
  const isApproved = approvalState === 'approved' || approvalState === 'published';

  return (
    <div className="mx-auto max-w-[1040px] px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      {/* Persistent status notice */}
      <div
        role="note"
        className="mb-8 flex flex-col gap-3 border border-[#F4640C] bg-[#FFFFFF] p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-[#B34100]" aria-hidden="true" />
          <div>
            <p className="text-sm font-bold text-[#0E0B1F]">
              {isApproved ? 'Owner & Legal Approved Notice' : 'Draft — pending legal approval'}
            </p>
            <p className="mt-0.5 text-xs text-[#5C586E]">{effectiveNote}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Home</span>
          </Link>
          <Link
            href="/careers"
            className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#0E0B1F] px-3 py-1.5 text-xs font-semibold text-[#F7F6F2] hover:bg-[#200C78]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Careers</span>
          </Link>
        </div>
      </div>

      <header className="border-b border-[#DDD9CF] pb-8">
        <p className="text-xs font-medium uppercase tracking-widest text-[#B34100]">
          52 Logistics, Inc. · Harrisburg Terminal 170 Compliance Draft
        </p>
        <SplitHeadline
          as="h1"
          inHero
          className="font-display-italic mt-3 text-4xl uppercase leading-none text-[#0E0B1F] sm:text-5xl [text-wrap:balance]"
        >
          {title}
        </SplitHeadline>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#5C586E]">{subtitle}</p>
      </header>

      {cmsOverrideBlock?.body ? (
        <section className="mt-10 border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8">
          <h2 className="text-lg font-bold text-[#0E0B1F]">{cmsOverrideBlock.title}</h2>
          <div className="mt-4 space-y-4 text-sm leading-relaxed text-[#0E0B1F] sm:text-base whitespace-pre-line">
            {cmsOverrideBlock.body}
          </div>
        </section>
      ) : null}

      <div className="mt-10 space-y-10">
        {sections.map((section, idx) => (
          <section
            key={section.heading}
            className="border-b border-[#DDD9CF] pb-8 last:border-b-0"
          >
            <h2 className="text-lg font-bold text-[#0E0B1F] sm:text-xl">
              <span className="mr-2 font-mono text-sm text-[#B34100] tabular-nums">
                0{idx + 1}.
              </span>
              {section.heading}
            </h2>
            <div className="mt-3 space-y-3">
              {section.paragraphs.map((p, pIdx) => (
                <p key={pIdx} className="text-sm leading-relaxed text-[#5C586E] sm:text-base">
                  {p}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
