export const APPROVED_HOME_COPY = {
  heroHeadline: 'Move Your Career Forward with 52 Logistics.',
  heroSupporting:
    'Join a professional Harrisburg-area transportation team built around safety, accountability, reliable equipment, and respect for the people behind every mile.',
  trustPointsRaw:
    'Terminal 170 and Terminal 176 • Structured Onboarding • Safety-First Operations',
  trustPoints: [
    'Terminal 170 and Terminal 176',
    'Structured Onboarding',
    'Safety-First Operations',
  ],
  driverRespectSection:
    'At 52 Logistics, drivers are not treated like numbers. We provide clear expectations, organized onboarding, direct access to required resources, and a professional support system designed to help qualified drivers succeed from application through day-to-day operations.',
  closingCta:
    'Ready for your next opportunity? Review the current Harrisburg openings and submit one secure application today.',
} as const;

export const APPROVED_WHY_DRIVE_ITEMS = [
  {
    blockKey: 'why_drive_1',
    title: 'Why Drive 1',
    body: 'Harrisburg-based operation with clearly published schedules.',
  },
  {
    blockKey: 'why_drive_2',
    title: 'Why Drive 2',
    body: 'Professional fleet presentation and organized operating standards.',
  },
  {
    blockKey: 'why_drive_3',
    title: 'Why Drive 3',
    body: 'Structured application, screening handoff, onboarding, and Driver Academy.',
  },
  {
    blockKey: 'why_drive_4',
    title: 'Why Drive 4',
    body: 'Direct access to required apps, procedures, safety resources, and company contacts.',
  },
  {
    blockKey: 'why_drive_5',
    title: 'Why Drive 5',
    body: 'Clear acknowledgement and communication records so drivers know what is required.',
  },
  {
    blockKey: 'why_drive_6',
    title: 'Why Drive 6',
    body: 'A safety-first culture built on accountability, communication, and respect.',
  },
] as const;

export const APPROVED_ABOUT_PARAGRAPHS = [
  {
    key: 'paragraph_1',
    heading: '01. Terminals 170 & 176 Operations',
    body: '52 Logistics, Inc. is a Pennsylvania-based independent contracted service provider supporting FedEx operations from Terminal 170 in Lewisberry and Terminal 176 in Middletown. We focus on dependable service, safe operating practices, well-maintained equipment, and disciplined communication.',
  },
  {
    key: 'paragraph_2',
    heading: '02. Built on Strong People',
    body: 'Our company was built on the belief that strong transportation performance starts with strong people. We set clear expectations, provide structured onboarding, centralize the tools and information drivers need, and maintain direct communication between drivers and management. From the application process through ongoing training and company announcements, our goal is to make every step organized, professional, and easy to follow.',
  },
  {
    key: 'paragraph_3',
    heading: '03. Operations & Core Values',
    body: 'Our drivers support local linehaul relay, hybrid, pickup and delivery, and as-needed Flex coverage. We value safety, accountability, punctuality, care of equipment, accurate documentation, customer service, and respect for customers, terminal partners, the public, and one another.',
  },
  {
    key: 'paragraph_4',
    heading: '04. Driver-Centered Systems',
    body: 'We are continuing to strengthen our company through better systems, better training access, and a driver-centered digital experience. Qualified professionals who take pride in doing the job correctly are invited to explore our current opportunities.',
  },
] as const;

export const APPROVED_CONTACT_COPY =
  'For recruiting questions, application assistance, or information about current openings, contact recruiting@52logisticsinc.com. For general company matters, contact office@52logisticsinc.com. Do not email Social Security numbers, driver’s-license images, background-check documents, drug-testing records, medical details, passwords, or gate-access information.';

export interface ApprovedFaqItem {
  id: string;
  blockKey: string;
  question: string;
  answer: string;
  approvalNote?: string;
}

export const APPROVED_FAQ_ITEMS: readonly ApprovedFaqItem[] = [
  {
    id: 'based',
    blockKey: 'faq_based',
    question: 'Where is 52 Logistics based?',
    answer:
      'We operate from Terminal 170 in Lewisberry and Terminal 176 in Middletown, Pennsylvania.',
  },
  {
    id: 'how-to-apply',
    blockKey: 'faq_how-to-apply',
    question: 'How do I apply?',
    answer:
      'Choose an opening on the Careers page and complete the secure application. You may save and return using your private resume link.',
  },
  {
    id: 'guarantee',
    blockKey: 'faq_guarantee',
    question: 'Does applying guarantee employment?',
    answer:
      'No. Submission begins the review process and does not create an employment agreement or guarantee an interview, screening invitation, or position.',
  },
  {
    id: 'after-apply',
    blockKey: 'faq_after-apply',
    question: 'What happens after I apply?',
    answer:
      'Recruiting reviews your application. Qualified candidates advance to First Advantage for required pre-employment screening. After successful completion and required FedEx approval, candidates may move forward with hiring and company onboarding.',
  },
  {
    id: 'sensitive-docs',
    blockKey: 'faq_sensitive-docs',
    question: 'Should I send sensitive documents by email?',
    answer:
      'No. Use only the secure method provided by recruiting or the approved third-party provider.',
  },
  {
    id: 'mobile-apply',
    blockKey: 'faq_mobile-apply',
    question: 'Can I apply from my phone?',
    answer:
      'Yes. The complete application, signature, save/resume, and approved uploads must work on current iPhone and Android browsers.',
    approvalNote:
      'Customer-facing wording status: Pending owner approval before final production publication.',
  },
];

export const APPROVED_SCHEDULED_QUALIFICATIONS =
  'Minimum age 21. Valid CDL. Current DOT medical card. Tractor-trailer experience: 2 years in the last 3, or 5 years in the last 10.';

export const APPROVED_FLEX_QUALIFICATIONS =
  'An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval.';
