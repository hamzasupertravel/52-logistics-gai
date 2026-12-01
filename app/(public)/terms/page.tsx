import type { Metadata } from 'next';
import { LegalDraftPage, type LegalSection } from '@/components/public/LegalDraftPage';
import { getPublicPageBlocks } from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('terms');
  return buildPublicMetadata({
    title: page?.title || 'Terms of Use (Draft) | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Draft Terms of Use for 52 Logistics, Inc. — pending legal approval.',
    path: '/terms',
  });
}

const TERMS_SECTIONS: LegalSection[] = [
  {
    heading: 'Acceptance & Authorized Use',
    paragraphs: [
      'By accessing 52logisticsinc.com, you agree to use public pages, job listings, and application forms solely for lawful, personal employment inquiries or authorized company operations.',
      'Authenticated areas—including the Driver Portal, Recruiter Workspace, and Admin Console—are restricted exclusively to invited personnel of 52 Logistics, Inc.',
    ],
  },
  {
    heading: 'Independent Contracted Service Provider & Marks',
    paragraphs: [
      '52 Logistics, Inc. is an independent contracted service provider supporting FedEx operations across Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA). FedEx names and marks remain the property of their respective owner.',
      'This website is operated solely by 52 Logistics, Inc. and is not an official FedEx corporate website or employment portal.',
    ],
  },
  {
    heading: 'Schedule & Opening Disclosures',
    paragraphs: [
      'Published operating days and schedule windows are subject to operational needs, weather, freight volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
      'Listings published directly on 52logisticsinc.com remain authoritative over third-party job boards.',
    ],
  },
  {
    heading: 'Prohibited Conduct',
    paragraphs: [
      'Users may not attempt unauthorized access, scrape restricted endpoints, bypass security controls, upload malicious files, or share single-use invitation or terminal access credentials.',
    ],
  },
];

export default async function TermsPage() {
  const { page, blocks } = await getPublicPageBlocks('terms');

  return (
    <LegalDraftPage
      title="Terms of Use"
      subtitle="Terms governing public access, employment inquiries, schedule disclosures, and restricted portal access for 52 Logistics, Inc."
      approvalState={page?.approval_state}
      effectiveNote="Version 0.1 Draft · Editable in Admin Console · Pending legal approval before production launch."
      sections={TERMS_SECTIONS}
      cmsOverrideBlock={blocks.main_copy}
    />
  );
}
