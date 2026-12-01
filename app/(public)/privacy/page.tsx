import type { Metadata } from 'next';
import { LegalDraftPage, type LegalSection } from '@/components/public/LegalDraftPage';
import { getPublicPageBlocks } from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('privacy');
  return buildPublicMetadata({
    title: page?.title || 'Privacy Notice (Draft) | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Draft Privacy Notice for 52 Logistics, Inc. — pending legal approval.',
    path: '/privacy',
  });
}

const PRIVACY_SECTIONS: LegalSection[] = [
  {
    heading: 'Scope & Operating Entity',
    paragraphs: [
      'This draft Privacy Notice describes how 52 Logistics, Inc., an independent contracted service provider supporting FedEx operations from Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA), handles information submitted through 52logisticsinc.com.',
      'This document is a working draft pending final legal and owner approval prior to production release.',
    ],
  },
  {
    heading: 'Information Collected',
    paragraphs: [
      'Public visitors may browse informational pages and job postings without creating an account. Applicants who submit an employment inquiry provide contact, eligibility, CDL summary, safety/availability, employment history, and optional resume information directly necessary to review candidacy.',
      '52 Logistics, Inc. does not collect Social Security numbers, dates of birth, driver’s-license images or license numbers, Motor Vehicle Reports (MVR), Drug & Alcohol Clearinghouse queries, or background-check results on this website.',
    ],
  },
  {
    heading: 'Third-Party Screening & Restricted Portal Accounts',
    paragraphs: [
      'If an applicant advances, 52 Logistics may initiate a separate background and qualification screening directly through First Advantage. First Advantage collects screening details inside its own secure environment subject to its separate disclosures and terms.',
      'Driver Portal accounts are issued by invitation only and protected by encrypted sessions and access controls.',
    ],
  },
  {
    heading: 'Retention, Security & Contact',
    paragraphs: [
      'Uploaded files are stored in private, non-indexed object storage accessible only to authorized recruiting and administrative personnel via short-lived signed URLs.',
      'Questions regarding privacy or retention drafts may be directed to office@52logisticsinc.com.',
    ],
  },
];

export default async function PrivacyPage() {
  const { page, blocks } = await getPublicPageBlocks('privacy');

  return (
    <LegalDraftPage
      title="Privacy Notice"
      subtitle="How 52 Logistics, Inc. collects, protects, and limits personal information on our public site, recruiting workflow, and invitation-only Driver Portal."
      approvalState={page?.approval_state}
      effectiveNote="Version 0.1 Draft · Editable in Admin Console · Pending legal approval before production launch."
      sections={PRIVACY_SECTIONS}
      cmsOverrideBlock={blocks.main_copy}
    />
  );
}
