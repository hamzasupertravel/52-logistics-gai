import type { Metadata } from 'next';
import { LegalDraftPage, type LegalSection } from '@/components/public/LegalDraftPage';
import { getPublicPageBlocks } from '@/lib/public/content';
import { buildPublicMetadata } from '@/lib/public/seo';

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getPublicPageBlocks('accessibility');
  return buildPublicMetadata({
    title: page?.title || 'Accessibility Statement (Draft) | 52 Logistics, Inc.',
    description:
      page?.meta_description ||
      'Draft Accessibility Statement for 52 Logistics, Inc. — pending legal approval.',
    path: '/accessibility',
  });
}

const ACCESSIBILITY_SECTIONS: LegalSection[] = [
  {
    heading: 'Commitment to WCAG 2.2 AA',
    paragraphs: [
      '52 Logistics, Inc. is committed to ensuring digital accessibility for candidates, drivers, and visitors across mobile and desktop devices, targeting conformance with WCAG 2.2 Level AA.',
    ],
  },
  {
    heading: 'Implemented Accessibility Measures',
    paragraphs: [
      'Every page provides semantic heading landmarks, a keyboard-accessible skip-to-content link, a persistent Home control in the header and mobile navigation, clear visible focus indicators, high-contrast typography, and reduced-motion support honoring browser preferences.',
      'Automated scroll animations, parallax, and marquee playback pause or disable automatically when reduced motion is enabled, and interactive controls include accessible labels and pause buttons.',
    ],
  },
  {
    heading: 'Reasonable Accommodation & Feedback',
    paragraphs: [
      'Applicants who require assistance or a reasonable accommodation to review openings or complete an employment application may contact recruiting@52logisticsinc.com or office@52logisticsinc.com.',
      'Please describe the page or feature where assistance is needed so our team can respond promptly.',
    ],
  },
];

export default async function AccessibilityPage() {
  const { page, blocks } = await getPublicPageBlocks('accessibility');

  return (
    <LegalDraftPage
      title="Accessibility Statement"
      subtitle="Our commitment to keyboard, screen-reader, reduced-motion, and mobile accessibility across the 52 Logistics website and portals."
      approvalState={page?.approval_state}
      effectiveNote="Version 0.1 Draft · Covers WCAG 2.2 AA & reasonable accommodation contact · Pending legal approval."
      sections={ACCESSIBILITY_SECTIONS}
      cmsOverrideBlock={blocks.main_copy}
    />
  );
}
