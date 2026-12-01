-- 0011_srs_v45_review_fixes.sql
-- SRS v4.5 post-review fixes (migrations 0001-0010 untouched):
-- 1) Restore exact approved public copy on Home/About + add editable Why Drive (home) and FAQ (faq) content_blocks
-- 2) Unify Flex copy block_key from 'flex_program_copy' to 'flex_program' under page_slug='careers'
-- 3) Replace invented job qualifications with exact minimum age 21 / CDL / medical / experience wording
-- 4) Restore Set D unit_number 338917, restrictions, edit_instructions to 0007 values & mark historical/archived
-- 5) Add optional fedex_id_number on applications (when FedEx ID status is active or expired_or_former)
-- 6) Add age_21_confirmed column on applications while keeping legacy age_18_confirmed readable

-- 1. Ensure public copy pages exist cleanly
INSERT INTO public.pages (slug, title, meta_description, approval_state, legal_draft_notice)
VALUES
  (
    'home',
    '52 Logistics, Inc. | Driving Careers & Driver Operations',
    'Join a professional Harrisburg-area transportation team built around safety, accountability, reliable equipment, and respect for the people behind every mile.',
    'draft',
    false
  ),
  (
    'about',
    'About 52 Logistics, Inc. | Terminals 170 & 176',
    '52 Logistics, Inc. is a Pennsylvania-based independent contracted service provider supporting FedEx operations from Terminal 170 in Lewisberry and Terminal 176 in Middletown.',
    'draft',
    false
  ),
  (
    'faq',
    'Frequently Asked Questions | 52 Logistics, Inc.',
    'Answers to common questions about applying and driving with 52 Logistics, Inc.',
    'draft',
    false
  )
ON CONFLICT (slug) DO NOTHING;

-- 1a. Home & About exact approved copy blocks
INSERT INTO public.content_blocks (page_slug, block_key, title, body, sort_order, approval_state)
VALUES
  (
    'home',
    'hero_headline',
    'Hero Headline',
    'Move Your Career Forward with 52 Logistics.',
    1,
    'draft'
  ),
  (
    'home',
    'hero_supporting',
    'Hero Supporting Copy',
    'Join a professional Harrisburg-area transportation team built around safety, accountability, reliable equipment, and respect for the people behind every mile.',
    2,
    'draft'
  ),
  (
    'home',
    'trust_points',
    'Trust Points',
    'Terminal 170 and Terminal 176 • Structured Onboarding • Safety-First Operations',
    3,
    'draft'
  ),
  (
    'home',
    'driver_respect_section',
    'Not Treated Like Numbers',
    'At 52 Logistics, drivers are not treated like numbers. We provide clear expectations, organized onboarding, direct access to required resources, and a professional support system designed to help qualified drivers succeed from application through day-to-day operations.',
    4,
    'draft'
  ),
  (
    'home',
    'closing_cta',
    'Closing Call to Action',
    'Ready for your next opportunity? Review the current Harrisburg openings and submit one secure application today.',
    5,
    'draft'
  ),
  (
    'home',
    'why_drive_1',
    'Why Drive 1',
    'Harrisburg-based operation with clearly published schedules.',
    6,
    'draft'
  ),
  (
    'home',
    'why_drive_2',
    'Why Drive 2',
    'Professional fleet presentation and organized operating standards.',
    7,
    'draft'
  ),
  (
    'home',
    'why_drive_3',
    'Why Drive 3',
    'Structured application, screening handoff, onboarding, and Driver Academy.',
    8,
    'draft'
  ),
  (
    'home',
    'why_drive_4',
    'Why Drive 4',
    'Direct access to required apps, procedures, safety resources, and company contacts.',
    9,
    'draft'
  ),
  (
    'home',
    'why_drive_5',
    'Why Drive 5',
    'Clear acknowledgement and communication records so drivers know what is required.',
    10,
    'draft'
  ),
  (
    'home',
    'why_drive_6',
    'Why Drive 6',
    'A safety-first culture built on accountability, communication, and respect.',
    11,
    'draft'
  ),
  (
    'about',
    'paragraph_1',
    '01. Terminals 170 & 176 Operations',
    '52 Logistics, Inc. is a Pennsylvania-based independent contracted service provider supporting FedEx operations from Terminal 170 in Lewisberry and Terminal 176 in Middletown. We focus on dependable service, safe operating practices, well-maintained equipment, and disciplined communication.',
    1,
    'draft'
  ),
  (
    'about',
    'paragraph_2',
    '02. Built on Strong People',
    'Our company was built on the belief that strong transportation performance starts with strong people. We set clear expectations, provide structured onboarding, centralize the tools and information drivers need, and maintain direct communication between drivers and management. From the application process through ongoing training and company announcements, our goal is to make every step organized, professional, and easy to follow.',
    2,
    'draft'
  ),
  (
    'about',
    'paragraph_3',
    '03. Operations & Core Values',
    'Our drivers support local linehaul relay, hybrid, pickup and delivery, and as-needed Flex coverage. We value safety, accountability, punctuality, care of equipment, accurate documentation, customer service, and respect for customers, terminal partners, the public, and one another.',
    3,
    'draft'
  ),
  (
    'about',
    'paragraph_4',
    '04. Driver-Centered Systems',
    'We are continuing to strengthen our company through better systems, better training access, and a driver-centered digital experience. Qualified professionals who take pride in doing the job correctly are invited to explore our current opportunities.',
    4,
    'draft'
  ),
  -- 1b. Editable FAQ blocks (title = Question, body = Answer)
  (
    'faq',
    'faq_based',
    'Where is 52 Logistics based?',
    'We operate from Terminal 170 in Lewisberry and Terminal 176 in Middletown, Pennsylvania.',
    1,
    'draft'
  ),
  (
    'faq',
    'faq_how-to-apply',
    'How do I apply?',
    'Choose an opening on the Careers page and complete the secure application. You may save and return using your private resume link.',
    2,
    'draft'
  ),
  (
    'faq',
    'faq_guarantee',
    'Does applying guarantee employment?',
    'No. Submission begins the review process and does not create an employment agreement or guarantee an interview, screening invitation, or position.',
    3,
    'draft'
  ),
  (
    'faq',
    'faq_after-apply',
    'What happens after I apply?',
    'Recruiting reviews your application. Qualified candidates advance to First Advantage for required pre-employment screening. After successful completion and required FedEx approval, candidates may move forward with hiring and company onboarding.',
    4,
    'draft'
  ),
  (
    'faq',
    'faq_sensitive-docs',
    'Should I send sensitive documents by email?',
    'No. Use only the secure method provided by recruiting or the approved third-party provider.',
    5,
    'draft'
  ),
  (
    'faq',
    'faq_mobile-apply',
    'Can I apply from my phone?',
    'Yes. The complete application, signature, save/resume, and approved uploads must work on current iPhone and Android browsers.',
    6,
    'draft'
  )
ON CONFLICT (page_slug, block_key) DO UPDATE SET
  title = EXCLUDED.title,
  body = EXCLUDED.body,
  sort_order = EXCLUDED.sort_order;

UPDATE public.pages
SET title = '52 Logistics, Inc. | Driving Careers & Driver Operations',
    meta_description = 'Join a professional Harrisburg-area transportation team built around safety, accountability, reliable equipment, and respect for the people behind every mile.'
WHERE slug = 'home';

UPDATE public.pages
SET meta_description = '52 Logistics, Inc. is a Pennsylvania-based independent contracted service provider supporting FedEx operations from Terminal 170 in Lewisberry and Terminal 176 in Middletown.'
WHERE slug = 'about';

-- 2. Unify Flex block key under page_slug='careers' to 'flex_program'
DO $$
DECLARE
  v_legacy RECORD;
BEGIN
  SELECT title, body, approval_state
  INTO v_legacy
  FROM public.content_blocks
  WHERE page_slug = 'careers' AND block_key = 'flex_program_copy'
  LIMIT 1;

  INSERT INTO public.content_blocks (page_slug, block_key, title, body, sort_order, approval_state)
  VALUES (
    'careers',
    'flex_program',
    COALESCE(v_legacy.title, 'Flex Driver Program'),
    COALESCE(
      v_legacy.body,
      'Already have a job, family responsibilities or simply need extra income? Email your weekly availability for one to seven days. We operate seven days per week. If we need coverage or have extra work, we may offer an assignment at $300 per day worked. There is no obligation to accept. Once you accept, report on time and complete the assignment safely and professionally. An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval. Work is not guaranteed.'
    ),
    1,
    COALESCE(v_legacy.approval_state, 'draft')
  )
  ON CONFLICT (page_slug, block_key) DO UPDATE SET
    title = EXCLUDED.title,
    body = EXCLUDED.body,
    approval_state = EXCLUDED.approval_state;

  DELETE FROM public.content_blocks
  WHERE page_slug = 'careers' AND block_key = 'flex_program_copy';
END $$;

-- 3. Replace invented job qualifications with exact approved qualifications
UPDATE public.jobs
SET qualifications_summary = 'Minimum age 21. Valid CDL. Current DOT medical card. Tractor-trailer experience: 2 years in the last 3, or 5 years in the last 10.',
    details_owner_approved = false
WHERE slug IN (
  't170-linehaul-sun-thu',
  't170-linehaul-tue-sat',
  't176-urr-sun-fri',
  't176-urr-mon-fri-1500',
  't176-urr-mon-fri-1400'
);

UPDATE public.jobs
SET qualifications_summary = 'An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval.'
WHERE slug = 'flex-driver-program';

-- 4. Restore Set D unit_number 338917, restrictions, edit_instructions (exact 0007 values) & mark historical
UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Green windshield sticker present; unit 338917 not yet painted on hood; screenshot bars.',
    edit_instructions = 'Remove green windshield sticker & reconstruct glass; add 338917 in black on hood/fender; remove bars.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '01-1000273115.jpg';

UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Green windshield sticker present; screenshot bars.',
    edit_instructions = 'Remove green windshield sticker & reconstruct glass; add 338917 in black on hood/fender; remove bars.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '02-1000273116.jpg';

UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Rear/three-quarter frame view; screenshot bars.',
    edit_instructions = 'Remove screenshot bars and clean dirt/glare.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '03-1000273117.jpg';

UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Rear chassis/fifth wheel view; screenshot bars.',
    edit_instructions = 'Remove screenshot bars and clean dirt/glare.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '04-1000273118.jpg';

UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Rear frame/axle detail; screenshot bars.',
    edit_instructions = 'Remove screenshot bars and clean glare.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '05-1000273119.jpg';

UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Rear fuel tank/chassis detail; screenshot bars.',
    edit_instructions = 'Remove screenshot bars and clean glare.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '06-1000273120.jpg';

UPDATE public.media_assets
SET unit_number = '338917',
    restrictions = 'Cab interior/steering wheel; screenshot bars.',
    edit_instructions = 'Remove screenshot bars and clean lighting.',
    page_use = 'Historical fleet archive (unit 338917 — do not present as current fleet)',
    reuse_limits = 'Historical unit 338917 archive only; never present as current fleet. Current unit in text only: 335358.',
    approval_state = 'archived',
    approved_at = NULL,
    derivatives = '{}'::jsonb
WHERE original_filename = '07-1000273121.jpg';

-- 5 & 6. Optional FedEx ID number & Minimum Age 21 column (legacy age_18_confirmed preserved)
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS fedex_id_number text NULL,
  ADD COLUMN IF NOT EXISTS age_21_confirmed boolean NULL;
