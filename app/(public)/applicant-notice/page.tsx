import type { Metadata } from 'next';
import { LegalDraftPage, type LegalSection } from '@/components/public/LegalDraftPage';
import { getPublicPageBlocks } from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('applicant-notice');
  return buildPublicMetadata({
    title: page?.title || 'Applicant Privacy & Screening Notice (Draft) | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Draft Applicant Notice for 52 Logistics, Inc. — pending legal approval.',
    path: '/applicant-notice',
  });
}

const APPLICANT_NOTICE_SECTIONS: LegalSection[] = [
  {
    heading: 'Purpose of Application Collection',
    paragraphs: [
      '52 Logistics, Inc. collects application responses solely to evaluate interest and qualifications for driving opportunities across Terminal 170 — Harrisburg (Lewisberry, PA), Terminal 176 — East Harrisburg (Middletown, PA), and the Flex Driver Program.',
      'Submission of an application initiates human recruiting review and does not create an employment contract, guarantee of hours, or promise of a position.',
    ],
  },
  {
    heading: 'Pre-Employment Screening (First Advantage)',
    paragraphs: [
      '52 Logistics does not perform automated hiring or automated rejection. Where recruiting advances a candidacy, pre-employment screening and qualification workflows are administered through First Advantage as required for FedEx operations.',
      'If invited to First Advantage, you will receive communications and authorizations directly through First Advantage’s secure candidate experience.',
    ],
  },
  {
    heading: 'Strict Exclusion of Sensitive Identifiers Here',
    paragraphs: [
      'Never submit Social Security numbers, dates of birth, driver’s-license photos, MVR records, drug/alcohol test results, or private medical files through this website or by regular email to 52 Logistics.',
    ],
  },
  {
    heading: 'Electronic Records & Save-and-Resume Tokens',
    paragraphs: [
      'When you save an in-progress application, an expiring, single-purpose resume link is generated so you can continue later. Please keep your private resume link confidential and do not forward it.',
    ],
  },
];

export default async function ApplicantNoticePage() {
  const { page, blocks } = await getPublicPageBlocks('applicant-notice');

  return (
    <LegalDraftPage
      title="Applicant Privacy & Screening Notice"
      subtitle="Notice for prospective drivers applying to 52 Logistics, Inc. regarding data handling, First Advantage screening, and electronic records."
      approvalState={page?.approval_state}
      effectiveNote="Version 0.1 Draft · Covers electronic consent & screening handoff disclosures · Pending legal approval."
      sections={APPLICANT_NOTICE_SECTIONS}
      cmsOverrideBlock={blocks.main_copy}
    />
  );
}
