-- 0007_seed_data.sql
-- Safe, authoritative seed data aligned strictly with SRS v4.1.
-- Re-runnable via ON CONFLICT DO NOTHING / DO UPDATE where safe.

-- 1. Settings (owner-supplied address pending verification; legal/launch gates default unverified)
INSERT INTO public.settings (key, value, description, requires_owner_approval, verified)
VALUES
  (
    'company_address',
    jsonb_build_object(
      'street', '510 Industrial Dr.',
      'city', 'Harrisburg',
      'state', 'PA',
      'zip', '17339',
      'terminal', 'FedEx – Harrisburg, Terminal 170',
      'map_pin_enabled', false
    ),
    'Owner-supplied Harrisburg address; pending city/ZIP verification before production launch and map pin display.',
    true,
    false
  ),
  (
    'brand_qualifier',
    jsonb_build_object(
      'text', '52 Logistics, Inc. is an independent contracted service provider. FedEx names and marks remain the property of their respective owner.',
      'legal_status', 'Pending owner/legal approval'
    ),
    'Required contracted-service-provider brand qualifier for Footer and About page.',
    true,
    false
  ),
  (
    'contact_emails',
    jsonb_build_object(
      'recruiting', 'recruiting@52logisticsinc.com',
      'office', 'office@52logisticsinc.com',
      'domain', '52logisticsinc.com'
    ),
    'Official 52 Logistics, Inc. contact addresses.',
    false,
    true
  ),
  (
    'retention_policy',
    jsonb_build_object(
      'incomplete_application_days', 30,
      'resume_token_expiry_days', 14,
      'missing_item_token_expiry_days', 7,
      'rejected_application_retention_days', 1095,
      'audit_log_retention_days', 2555,
      'pending_legal_approval', true
    ),
    'Configurable data retention and anonymization schedule pending company legal/HR approval.',
    true,
    false
  ),
  (
    'fadv_portal_config',
    jsonb_build_object(
      'employer_portal_url', 'https://fadv.com/',
      'candidates_info_url', 'https://fadv.com/candidates/',
      'minimum_data_export_enabled', false,
      'owner_confirmed', false
    ),
    'Manual First Advantage employer portal configuration.',
    true,
    false
  ),
  (
    'dot_medical_upload_enabled',
    jsonb_build_object('enabled', false, 'reason', 'Pending owner/HR approval before collecting DOT medical card uploads.'),
    'Controls whether the optional/conditional DOT medical card upload field is enabled in application Step 5.',
    true,
    false
  ),
  (
    'voluntary_demographics_enabled',
    jsonb_build_object('enabled', false, 'reason', 'Disabled until legal approves EEO/voluntary demographic wording.'),
    'Controls the segregated voluntary demographic step.',
    true,
    false
  ),
  (
    'staging_banner',
    jsonb_build_object('show_staging_notice', true, 'owner_uat_signed_off', false),
    'Tracks staging protection and owner UAT sign-off.',
    true,
    false
  ),
  (
    'smtp_delivery_verified',
    jsonb_build_object('test_email_delivered', false, 'last_verified_at', NULL, 'last_verified_recipient', NULL),
    'Production Launch Checklist gate: blocks launch until at least one live SMTP test email succeeds.',
    false,
    false
  )
ON CONFLICT (key) DO NOTHING;

-- 2. Role Permissions Catalog
INSERT INTO public.role_permissions (role, permission_key, description) VALUES
  ('public', 'view_public_pages', 'View public recruiting pages and published openings'),
  ('public', 'start_application', 'Start, save, and submit an employment application'),
  ('applicant', 'resume_own_application', 'Resume own application via hashed token'),
  ('recruiter', 'view_applications', 'View applications, files, notes, and status history'),
  ('recruiter', 'manage_handoffs', 'Record First Advantage and DocuSign manual handoff tracking'),
  ('recruiter', 'export_approved_applications', 'Export approved application fields to CSV/PDF'),
  ('driver', 'access_portal', 'Access Driver Portal dashboard, Academy, Handbook, Safety Center, Meetings, Announcements'),
  ('driver', 'sign_acknowledgements', 'Submit electronic signatures and acknowledgements'),
  ('content_manager', 'manage_public_portal_content', 'Edit public copy, jobs, Academy, Safety, meetings, announcements, and media metadata'),
  ('admin', 'full_administration', 'Full configuration, role management, audit log, reports, and launch checklist'),
  ('temp_developer', 'time_limited_support', 'Time-limited technical support access with automatic expiration')
ON CONFLICT (role, permission_key) DO NOTHING;

-- 3. Exactly Six Harrisburg Openings (SRS Section 7)
INSERT INTO public.jobs (slug, title, position_type, days_schedule, hours_schedule, terminal_location, standard_copy, summary, details_owner_approved, status, sort_order)
VALUES
  (
    'linehaul-urr-sun-thu',
    'Linehaul URR',
    'Linehaul URR',
    'Sunday–Thursday',
    '9:30 AM until finished',
    'FedEx – Harrisburg, Terminal 170',
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    'Linehaul unassigned relief / regional schedule operating out of FedEx – Harrisburg, Terminal 170.',
    false, 'published', 1
  ),
  (
    'linehaul-urr-tue-sat',
    'Linehaul URR',
    'Linehaul URR',
    'Tuesday–Saturday',
    '9:30 AM until finished',
    'FedEx – Harrisburg, Terminal 170',
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    'Linehaul unassigned relief / regional schedule operating out of FedEx – Harrisburg, Terminal 170.',
    false, 'published', 2
  ),
  (
    'pd-urr-mon-fri',
    'P&D URR',
    'P&D URR',
    'Monday–Friday',
    '9:30 AM until finished',
    'FedEx – Harrisburg, Terminal 170',
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    'Pickup and delivery coverage operating out of FedEx – Harrisburg, Terminal 170.',
    false, 'published', 3
  ),
  (
    'hybrid-urr-mon-fri-1400',
    'Hybrid URR',
    'Hybrid URR',
    'Monday–Friday',
    '2:00 PM–1:00 AM',
    'FedEx – Harrisburg, Terminal 170',
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    'Hybrid afternoon-to-night operation based at FedEx – Harrisburg, Terminal 170.',
    false, 'published', 4
  ),
  (
    'hybrid-urr-mon-fri-1600',
    'Hybrid URR',
    'Hybrid URR',
    'Monday–Friday',
    '4:00 PM–11:00 PM',
    'FedEx – Harrisburg, Terminal 170',
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    'Hybrid evening operation based at FedEx – Harrisburg, Terminal 170.',
    false, 'published', 5
  ),
  (
    'spare-urr-fri-mon',
    'Spare URR',
    'Spare URR',
    'Friday–Monday',
    'Times TBD',
    'FedEx – Harrisburg, Terminal 170',
    'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    'Weekend spare coverage based at FedEx – Harrisburg, Terminal 170.',
    false, 'published', 6
  )
ON CONFLICT (slug) DO NOTHING;

-- 4. Public Pages & Exact Approved Copy Drafts (SRS Section 6)
INSERT INTO public.pages (slug, title, meta_description, approval_state, legal_draft_notice)
VALUES
  ('home', '52 Logistics, Inc. | Harrisburg Linehaul Careers & Driver Operations', 'Join a professional Harrisburg-based linehaul team built around safety, accountability, reliable equipment, and respect for the people behind every mile.', 'draft', false),
  ('about', 'About 52 Logistics, Inc. | Harrisburg Terminal 170', 'Learn about 52 Logistics, Inc., an independent contracted service provider supporting FedEx linehaul operations from Harrisburg Terminal 170.', 'draft', false),
  ('careers', 'Careers & Open Positions | 52 Logistics, Inc.', 'Review current Harrisburg Terminal 170 driving openings and submit one secure application.', 'draft', false),
  ('driver-resources', 'Driver Resources Preview | 52 Logistics, Inc.', 'Preview Driver Academy modules, Safety Center topics, and operational systems used at 52 Logistics, Inc.', 'draft', false),
  ('contact', 'Contact 52 Logistics, Inc. | Recruiting & Office', 'Contact 52 Logistics, Inc. recruiting or office staff for Harrisburg Terminal 170 inquiries.', 'draft', false),
  ('faq', 'Frequently Asked Questions | 52 Logistics, Inc.', 'Answers to common questions about applying and driving with 52 Logistics, Inc. in Harrisburg, PA.', 'draft', false),
  ('privacy', 'Privacy Notice (Draft) | 52 Logistics, Inc.', 'Draft Privacy Notice for 52 Logistics, Inc. — pending legal approval.', 'draft', true),
  ('applicant-notice', 'Applicant Privacy & Screening Notice (Draft) | 52 Logistics, Inc.', 'Draft Applicant Notice for 52 Logistics, Inc. — pending legal approval.', 'draft', true),
  ('terms', 'Terms of Use (Draft) | 52 Logistics, Inc.', 'Draft Terms of Use for 52 Logistics, Inc. — pending legal approval.', 'draft', true),
  ('accessibility', 'Accessibility Statement (Draft) | 52 Logistics, Inc.', 'Draft Accessibility Statement for 52 Logistics, Inc. — pending legal approval.', 'draft', true)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.content_blocks (page_slug, block_key, title, body, sort_order, approval_state)
VALUES
  ('home', 'hero_headline', 'Hero Headline', 'Move Your Career Forward with 52 Logistics.', 1, 'draft'),
  ('home', 'hero_supporting', 'Hero Supporting Copy', 'Join a professional Harrisburg-based linehaul team built around safety, accountability, reliable equipment, and respect for the people behind every mile.', 2, 'draft'),
  ('home', 'trust_points', 'Trust Points', 'Harrisburg Terminal 170 • Professional Fleet • Structured Onboarding • Safety-First Operations', 3, 'draft'),
  ('home', 'driver_respect_section', 'Not Treated Like Numbers', 'At 52 Logistics, drivers are not treated like numbers. We provide clear expectations, organized onboarding, direct access to required resources, and a professional support system designed to help qualified drivers succeed from application through day-to-day operations.', 4, 'draft'),
  ('home', 'closing_cta', 'Closing Call to Action', 'Ready for your next opportunity? Review the current Harrisburg openings and submit one secure application today.', 5, 'draft'),
  ('about', 'paragraph_1', 'Harrisburg Operation', '52 Logistics, Inc. is a Harrisburg-based transportation company and contracted service provider supporting FedEx linehaul operations from Terminal 170. We are focused on dependable service, safe operating practices, well-maintained equipment, and the disciplined communication required to move freight consistently.', 1, 'draft'),
  ('about', 'paragraph_2', 'Built on Strong People', 'Our company was built on the belief that strong transportation performance starts with strong people. We set clear expectations, provide structured onboarding, centralize the tools and information drivers need, and maintain direct communication between drivers and management. From the application process through ongoing training and company announcements, our goal is to make every step organized, professional, and easy to follow.', 2, 'draft'),
  ('about', 'paragraph_3', 'Operations & Values', '52 Logistics currently operates from the Harrisburg terminal with a professionally maintained fleet. Our drivers support linehaul, pickup and delivery, hybrid, and spare coverage according to the needs of the operation. We value safety, accountability, punctuality, care of equipment, accurate documentation, and respect—for customers, terminal partners, the public, and one another.', 3, 'draft'),
  ('about', 'paragraph_4', 'Continuous Improvement', 'We are continuing to strengthen our company through better systems, better training access, and a driver-centered digital experience. Qualified professionals who take pride in doing the job correctly are invited to explore our current opportunities.', 4, 'draft'),
  ('contact', 'main_copy', 'Contact Guidance', 'For recruiting questions, application assistance, or information about current openings, contact recruiting@52logisticsinc.com. For general company matters, contact office@52logisticsinc.com. Do not email Social Security numbers, driver’s-license images, background-check documents, drug-testing records, medical details, passwords, or gate-access information.', 1, 'draft')
ON CONFLICT (page_slug, block_key) DO NOTHING;

-- 5. System Resources (SRS Section 14 & 15) — Trip Buddy pending (NO guessed link); Gate/AVR restricted (NO codes/PINs)
INSERT INTO public.system_resources (
  slug, name, resource_type, purpose, account_creator,
  ios_url, android_url, web_url, phone_number,
  first_login_steps, company_config, support_contact, privacy_warning,
  is_restricted, is_required, owner_approved, sort_order
)
VALUES
  (
    'motive-driver', 'Motive Driver', 'mobile_app',
    'Electronic Logging Device (ELD), Hours of Service (HOS) tracking, and roadside inspection display.',
    '52 Logistics administration provisions driver accounts.',
    'https://apps.apple.com/us/app/motive-driver/id706401738',
    'https://play.google.com/store/apps/details?id=com.keeptruckin.android',
    'https://helpcenter.gomotive.com/hc/en-us/articles/6160873196573-Sign-Up-and-Login',
    NULL,
    'Install Motive Driver from the official Apple App Store or Google Play link, then sign in using your 52 Logistics-issued credentials.',
    'Company fleet ID and ELD setup are provided during onboarding.',
    'office@52logisticsinc.com',
    'Never share your Motive login credentials or post HOS logs publicly.',
    false, true, true, 1
  ),
  (
    'whip-around', 'Whip Around', 'mobile_app',
    'Pre-trip and post-trip Driver Vehicle Inspection Reports (DVIR) and defect escalation.',
    '52 Logistics administration issues your Whip Around account invite.',
    'https://apps.apple.com/us/app/whip-around-dvir/id1030219989',
    'https://play.google.com/store/apps/details?id=nz.co.whiparound.app&hl=en_US&gl=US',
    'https://help.whiparound.com/en/articles/5250071-download-log-in-to-the-whip-around-mobile-app-drivers',
    NULL,
    'Download Whip Around DVIR from the official store listing and log in with your invited email/mobile number.',
    'Select your assigned tractor/trailer unit before starting pre-trip or post-trip inspection.',
    'office@52logisticsinc.com',
    'Report safety-critical defects immediately; never operate an unsafe unit.',
    false, true, true, 2
  ),
  (
    'myfleetai-linehaul-central', 'MyFleetAI / Linehaul Central', 'web_portal',
    'Operational linehaul driver portal and company dispatch reference.',
    'Company administration provides login/invitation details.',
    NULL, NULL,
    'https://myfleetai.com/linehaul-central',
    NULL,
    'Open MyFleetAI / Linehaul Central using your authorized company invitation and credentials.',
    'Confirm company login/invitation instructions with management.',
    'office@52logisticsinc.com',
    'Do not share login credentials or internal operational data.',
    false, true, true, 3
  ),
  (
    'trip-buddy', 'Trip Buddy', 'web_portal',
    'Trip creation and assignment workflow (pending owner/FedEx-approved download, login, and training source).',
    'Pending owner/FedEx confirmation.',
    NULL, NULL, NULL, NULL,
    'Pending owner/FedEx-approved instructions.',
    'Pending owner approval before becoming required.',
    'office@52logisticsinc.com',
    'Do not use unverified third-party links.',
    true, false, false, 4
  ),
  (
    'fedex-avr', 'FedEx AVR', 'telephone_procedure',
    'Telephone-based automated reporting procedure (not a downloadable mobile app).',
    'Terminal / company onboarding.',
    NULL, NULL, NULL,
    '(888) 867-1142',
    'Telephone procedure only. Step-by-step instructions and PIN handling are pending restricted company-approved entry.',
    'Pending owner/FedEx-approved restricted instructions.',
    'office@52logisticsinc.com',
    'PINs and sensitive procedural details must never be shared or emailed.',
    true, true, false, 5
  ),
  (
    'gate-access', 'Harrisburg Terminal Gate Access', 'restricted_procedure',
    'Restricted driver-only terminal gate opening and safe stopping/positioning procedure.',
    '52 Logistics management supplies access details securely outside public pages.',
    NULL, NULL, NULL, NULL,
    'Restricted driver-only instructions pending secure entry by management.',
    'Gate codes and access numbers are never stored in public pages, emails, or source code.',
    'office@52logisticsinc.com',
    'Never share gate access procedures, phone numbers, or codes with unauthorized individuals.',
    true, true, false, 6
  ),
  (
    'first-advantage', 'First Advantage', 'external_reference',
    'Third-party candidate background and qualification screening experience.',
    'Initiated externally by 52 Logistics recruiting after application review.',
    NULL, NULL,
    'https://fadv.com/candidates/',
    NULL,
    'If selected to advance, First Advantage will contact you directly through its secure candidate experience.',
    'Manual employer-side handoff only.',
    'recruiting@52logisticsinc.com',
    'Never email SSNs, driver license photos, or screening documents to 52 Logistics.',
    false, false, true, 7
  ),
  (
    'fmcsa-medical', 'FMCSA Medical Guidance', 'external_reference',
    'Official Federal Motor Carrier Safety Administration DOT medical certificate reference.',
    'Public federal guidance resource.',
    NULL, NULL,
    'https://www.fmcsa.dot.gov/registration/commercial-drivers-license/medical',
    NULL,
    'Review FMCSA medical certification standards and requirements.',
    'External reference only.',
    'recruiting@52logisticsinc.com',
    'Keep personal medical records confidential; do not send sensitive medical files by unencrypted email.',
    false, false, true, 8
  )
ON CONFLICT (slug) DO NOTHING;

-- 6. Driver Academy Modules (SRS Section 13) — seeded as draft/pending until owner approves full content
INSERT INTO public.modules (slug, module_number, title, objective, sort_order, is_restricted, approval_state)
VALUES
  ('welcome-to-52-logistics', 1, '1. Welcome to 52 Logistics', 'Company introduction, Harrisburg Terminal 170 operation, expectations, contacts, and portal tour.', 1, false, 'draft'),
  ('driver-handbook', 2, '2. Handbook', 'Review current handbook, key policies, questions route, electronic signature, and download unlock.', 2, true, 'draft'),
  ('required-apps-and-systems', 3, '3. Required Apps & Systems', 'Motive, Whip Around, MyFleetAI/Linehaul Central, Trip Buddy, AVR, and gate procedure setup and verification.', 3, true, 'draft'),
  ('safety-fundamentals', 4, '4. Safety Fundamentals', 'HOS, DVIR, fatigue, backing, weather, pull-off, defensive driving, and drug/alcohol expectations.', 4, true, 'draft'),
  ('terminal-and-operating-procedures', 5, '5. Terminal & Operating Procedures', 'Arrival, gate, AVR, Trip Buddy, communications, equipment care, and escalation.', 5, true, 'draft'),
  ('completion-and-management-verification', 6, '6. Completion & Management Verification', 'Review summary, outstanding offline steps, driver certification, and authorized management verification.', 6, true, 'draft')
ON CONFLICT (slug) DO NOTHING;

-- 7. Draft Handbook Version (SRS Section 16: Draft/Pending Approval)
INSERT INTO public.handbook_versions (id, version_label, title, effective_date, change_summary, content_markdown, approval_state, is_current, acknowledgement_statement)
SELECT
  gen_random_uuid(),
  '0.1-draft',
  '52 Logistics, Inc. Driver Handbook (Draft — Pending Approval)',
  NULL,
  'Initial staging placeholder pending owner supply and approval of the authoritative company handbook.',
  'CONTENT STATUS: No handbook file has yet been identified as owner-approved in the authoritative record. This draft cannot count as final company policy until 52 Logistics uploads and approves the official version.',
  'draft',
  true,
  'I acknowledge receipt and review of the 52 Logistics, Inc. Driver Handbook version indicated above.'
WHERE NOT EXISTS (SELECT 1 FROM public.handbook_versions);

-- 8. Safety Center Topics (SRS Section 17)
INSERT INTO public.safety_resources (slug, topic, source_name, summary_markdown, status, is_restricted, sort_order, acknowledgement_statement)
VALUES
  ('hours-of-service-eld', 'Hours of Service and ELD', '52 Logistics / FMCSA Reference', 'Motive use, duty status, inspections, roadside display, and company policy controls.', 'draft', false, 1, 'I have reviewed the Hours of Service and ELD safety summary.'),
  ('dvir-vehicle-condition', 'DVIR and Vehicle Condition', '52 Logistics / Whip Around', 'Pre-trip/post-trip expectations, Whip Around use, defect escalation, and do-not-operate criteria.', 'draft', false, 2, 'I have reviewed the DVIR and vehicle condition expectations.'),
  ('fatigue-fitness-for-duty', 'Fatigue and Fitness for Duty', '52 Logistics Safety', 'Rest expectations, warning signs, stop-work and dispatch escalation (no-retaliation wording subject to owner approval).', 'draft', false, 3, 'I have reviewed the fatigue and fitness-for-duty expectations.'),
  ('backing-yard-safety', 'Backing and Yard Safety', '52 Logistics Safety', 'GOAL (Get Out And Look), spotters, yard speed, visibility, pedestrian and equipment awareness.', 'draft', false, 4, 'I have reviewed the backing and yard safety expectations.'),
  ('weather-winter-operations', 'Weather and Winter Operations', '52 Logistics Safety', 'Trip planning, following distance, traction, snow/ice removal, and dispatch escalation.', 'draft', false, 5, 'I have reviewed the weather and winter operations guidance.'),
  ('safe-pull-off-breakdown', 'Safe Pull-Off and Breakdown', '52 Logistics Safety', 'Safe location selection, hazard lights, visibility, reflective triangles, notifications, and emergency response.', 'draft', false, 6, 'I have reviewed the safe pull-off and breakdown procedure.'),
  ('defensive-driving', 'Defensive Driving', '52 Logistics Safety', 'Space management, scanning ahead, speed control, avoiding distractions, seat belts, and following distance.', 'draft', false, 7, 'I have reviewed the defensive driving standards.'),
  ('drug-alcohol-expectations', 'Drug and Alcohol Expectations', '52 Logistics HR / Legal Draft', 'Policy summary and approved reporting/support path (pending legal/HR review).', 'draft', false, 8, 'I have reviewed the drug and alcohol expectations summary.'),
  ('terminal-gate-avr-trip-buddy', 'Terminal, Gate, AVR, and Trip Buddy', '52 Logistics Operations (Restricted)', 'Restricted operating instructions linked to Driver Academy Module 5.', 'draft', true, 9, 'I acknowledge the restricted terminal, gate, AVR, and Trip Buddy procedures.')
ON CONFLICT (slug) DO NOTHING;

-- 9. Notification Email Templates (SRS Section 21)
INSERT INTO public.email_templates (event_key, subject, body_markdown, is_active, owner_approved)
VALUES
  ('application_received', 'We received your 52 Logistics application', 'Thank you for applying for {{position_title}} with 52 Logistics, Inc. (Harrisburg Terminal 170). Your reference number is {{reference_number}}. Recruiting will review your submission. If you advance, 52 Logistics may initiate a separate screening process through First Advantage. Submission does not guarantee employment.', true, false),
  ('incomplete_application', 'Complete your 52 Logistics application', 'Use your private expiring link to return and finish your 52 Logistics application: {{resume_url}}. Missing categories: {{missing_categories}}. Please do not forward this private link.', true, false),
  ('recruiter_alert', 'New 52 Logistics application: {{reference_number}}', 'A new application ({{reference_number}}) was submitted for {{position_title}} by {{applicant_name}}. Review securely in the Recruiter Workspace: {{dashboard_url}}. No sensitive attachments are included.', true, false),
  ('missing_item', 'Additional information needed', 'Recruiting has requested additional information for application {{reference_number}}: {{requested_items}}. Submit securely here: {{action_url}}. Do not reply with sensitive documents.', true, false),
  ('portal_invitation', 'Your 52 Logistics Driver Portal access', 'You have been invited to the 52 Logistics Driver Portal. Use this single-use setup link before {{expires_at}} to activate your account: {{setup_url}}. Never share your password or access details. Support: {{support_email}}.', true, false),
  ('onboarding_assigned', 'Your 52 Logistics onboarding tasks', 'New onboarding tasks have been assigned to your Driver Portal account: {{items_summary}}. Due date: {{due_date}}. Sign in to your portal: {{portal_url}}.', true, false),
  ('acknowledgement_assigned', 'Action required: {{item_title}}', 'Please review and sign {{item_title}} (version {{version_label}}) by {{deadline}}. Open securely in your Driver Portal: {{portal_url}}. Support: {{support_email}}.', true, false),
  ('safety_meeting', 'Safety meeting assigned: {{meeting_title}}', 'You have been assigned a safety meeting: {{meeting_title}} ({{scheduled_date}} / {{delivery_mode}}). Due by {{due_date}}. View in your Driver Portal: {{portal_url}}.', true, false),
  ('onboarding_completed', '52 Logistics onboarding completed', 'Your digital Driver Academy onboarding has been verified by management. Summary: {{summary}}. Remaining offline steps (if any): {{offline_steps}}.', true, false),
  ('email_failure', 'Website email delivery issue', 'An automated email failed to deliver. Type: {{event_key}}, Recipient ref: {{recipient_ref}}, Error: {{error_context}}. Log in to Admin > Email & Notifications to retry.', true, false)
ON CONFLICT (event_key) DO NOTHING;

-- 10. Media Source Register (SRS Section 23: Logo + Sets A, B, C, D)
INSERT INTO public.media_assets (original_filename, asset_set, unit_number, orientation, restrictions, edit_instructions, page_use, approval_state)
VALUES
  ('52 Logistics Logo(3).png', 'Logo', NULL, 'landscape', 'Preserve exact proportions; no redrawing.', 'Generate transparent, header, dark-background, and favicon variants after visual QA.', 'Global Header, Footer, Favicon', 'pending'),
  -- Set A (8 images)
  ('01-1000263926.jpg', 'Set A', '529064', 'portrait', 'Contains phone screenshot bars/UI.', 'Remove screenshot black bars and phone UI; conservative exposure correction.', 'Fleet gallery / Story', 'pending'),
  ('02-1000263925.jpg', 'Set A', '529064', 'portrait', 'Contains phone screenshot bars/UI.', 'Remove screenshot black bars and phone UI; clean framing.', 'Fleet gallery / Story', 'pending'),
  ('03-1000263898.jpg', 'Set A', '529064', 'landscape', 'Contains black letterbox bars.', 'Remove black bars; conservative exposure/vertical correction.', 'Careers / Fleet gallery', 'pending'),
  ('04-1000263897.jpg', 'Set A', '529064', 'portrait', 'Contains phone screenshot bars/UI.', 'Remove screenshot black bars and phone UI.', 'Fleet gallery', 'pending'),
  ('05-1000263927.jpg', 'Set A', '529064', 'portrait', 'Contains phone screenshot bars/UI.', 'Remove screenshot black bars and phone UI.', 'Fleet gallery', 'pending'),
  ('06-1000245084.jpg', 'Set A', '529062/529063/529064', 'portrait', 'Contains phone screenshot bars/UI.', 'Remove screenshot black bars and phone UI.', 'About / Fleet storytelling', 'pending'),
  ('07-1000245083.jpg', 'Set A', '529062/529063/529064', 'portrait', 'Contains phone screenshot bars/UI.', 'Remove screenshot black bars and phone UI.', 'About / Fleet storytelling', 'pending'),
  ('08-1000244557.jpg', 'Set A', '529062', 'landscape', 'Wide highway tractor-trailer shot near Harrisburg I-81 sign.', 'Conservative exposure/sharpness; preserve authentic FedEx trailer & Harrisburg sign.', 'Home hero candidate', 'pending'),
  -- Set B (10 images — door lettering hold on city-name photos)
  ('01-1000272919.jpg', 'Set B', 'Peterbilt', 'portrait', 'Exterior front Peterbilt.', 'Clean minor glare and background clutter.', 'About / Fleet gallery', 'pending'),
  ('02-1000272913.jpg', 'Set B', 'Peterbilt', 'portrait', 'Cab floor/step interior detail.', 'Clean debris; conservative lighting balance.', 'Portal / Safety / Academy', 'pending'),
  ('03-1000272911.jpg', 'Set B', 'Peterbilt', 'portrait', 'Cab driver seat/steering detail.', 'Clean lighting and minor glare.', 'Portal / Academy', 'pending'),
  ('04-1000272910.jpg', 'Set B', 'Peterbilt', 'portrait', 'Steering wheel/dash detail.', 'Conservative exposure correction.', 'Portal / Academy', 'pending'),
  ('05-1000272909.jpg', 'Set B', 'Peterbilt', 'portrait', 'Open cab entry detail.', 'Clean lighting.', 'Portal / Safety', 'pending'),
  ('06-1000272908.jpg', 'Set B', 'Peterbilt', 'portrait', 'Hold: owner confirmation required — door lettering shows non-Harrisburg city.', 'Hold: owner confirmation required before any edit or publication.', 'Held pending owner confirmation', 'hold_owner_confirmation'),
  ('07-1000272906.jpg', 'Set B', 'Peterbilt', 'portrait', 'Cab sleeper/interior detail.', 'Conservative color balance.', 'Portal / Academy', 'pending'),
  ('08-1000272902.jpg', 'Set B', 'Peterbilt', 'portrait', 'Hold: owner confirmation required — door lettering shows non-Harrisburg city.', 'Hold: owner confirmation required before any edit or publication.', 'Held pending owner confirmation', 'hold_owner_confirmation'),
  ('09-1000272903.jpg', 'Set B', 'Peterbilt', 'portrait', 'Hold: owner confirmation required — door lettering shows non-Harrisburg city.', 'Hold: owner confirmation required before any edit or publication.', 'Held pending owner confirmation', 'hold_owner_confirmation'),
  ('10-1000272904.jpg', 'Set B', 'Peterbilt', 'portrait', 'Interior cab seat/door detail.', 'Conservative exposure correction.', 'Portal / Academy', 'pending'),
  -- Set C (10 images — 529064 winter set)
  ('01-1000222399.jpg', 'Set C', '529064', 'landscape', 'Winter snow on truck and lot.', 'Remove snow and create warm-weather dry pavement derivative preserving geometry/shadows/wheels.', 'Careers / Fleet gallery', 'pending'),
  ('02-1000222400.jpg', 'Set C', '529064', 'landscape', 'Winter snow on truck and lot.', 'Remove snow and create dry pavement derivative preserving reflections and wheel contact.', 'Careers / Fleet gallery', 'pending'),
  ('03-1000222402.jpg', 'Set C', '529064', 'landscape', 'Front three-quarter winter.', 'Remove snow from truck surfaces and ground if selected for warm-weather use.', 'Fleet gallery', 'pending'),
  ('04-1000222403.jpg', 'Set C', '529064', 'landscape', 'Front three-quarter winter.', 'Clean snow and glare conservatively.', 'Fleet gallery', 'pending'),
  ('05-1000222404.jpg', 'Set C', '529064', 'landscape', 'Front grille winter.', 'Clean snow conservatively.', 'Fleet gallery', 'pending'),
  ('06-1000222401.jpg', 'Set C', '529064', 'landscape', 'Front three-quarter winter.', 'Clean snow conservatively.', 'Fleet gallery', 'pending'),
  ('07-1000222410.jpg', 'Set C', '529064', 'landscape', 'Passenger front fender 529064 winter.', 'Clean snow and parked background vehicle clutter if credible.', 'Fleet gallery', 'pending'),
  ('08-1000222408.jpg', 'Set C', '529064', 'landscape', 'Driver/passenger side 529064 winter.', 'Remove snow and create dry-weather derivative preserving shadows and wheel contact.', 'About / Fleet gallery', 'pending'),
  ('09-1000222409.jpg', 'Set C', '529064', 'landscape', 'Front wheel and steer tire detail.', 'Clean snow; preserve tire/wheel detail.', 'Safety Center DVIR/tire', 'pending'),
  ('10-1000222413.jpg', 'Set C', '529064', 'landscape', 'Cab door company markings and 529064 unit number.', 'Clean snow/dirt; preserve company identification and USDOT markings.', 'About detail', 'pending'),
  -- Set D (7 images — new Freightliner 338917)
  ('01-1000273115.jpg', 'Set D', '338917', 'portrait', 'Green windshield sticker present; unit 338917 not yet painted on hood; screenshot bars.', 'Remove green windshield sticker & reconstruct glass; add 338917 in black on hood/fender; remove bars.', 'Careers / Fleet gallery', 'pending'),
  ('02-1000273116.jpg', 'Set D', '338917', 'portrait', 'Green windshield sticker present; screenshot bars.', 'Remove green windshield sticker & reconstruct glass; add 338917 in black on hood/fender; remove bars.', 'Fleet gallery', 'pending'),
  ('03-1000273117.jpg', 'Set D', '338917', 'portrait', 'Rear/three-quarter frame view; screenshot bars.', 'Remove screenshot bars and clean dirt/glare.', 'Safety Center / Chassis', 'pending'),
  ('04-1000273118.jpg', 'Set D', '338917', 'portrait', 'Rear chassis/fifth wheel view; screenshot bars.', 'Remove screenshot bars and clean dirt/glare.', 'Safety Center / Chassis', 'pending'),
  ('05-1000273119.jpg', 'Set D', '338917', 'portrait', 'Rear frame/axle detail; screenshot bars.', 'Remove screenshot bars and clean glare.', 'Safety Center / Inspection', 'pending'),
  ('06-1000273120.jpg', 'Set D', '338917', 'portrait', 'Rear fuel tank/chassis detail; screenshot bars.', 'Remove screenshot bars and clean glare.', 'Safety Center / Inspection', 'pending'),
  ('07-1000273121.jpg', 'Set D', '338917', 'portrait', 'Cab interior/steering wheel; screenshot bars.', 'Remove screenshot bars and clean lighting.', 'Driver Portal / Academy', 'pending')
ON CONFLICT (original_filename) DO NOTHING;
