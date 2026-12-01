-- 0010_srs_v45_terminals_flex_copy.sql
-- SRS v4.5 upgrade (replaces v4.1):
-- 1) Terminals table + seed Terminal 170 (Lewisberry) & Terminal 176 (Middletown) with unverified map pins
-- 2) Terminal FKs on jobs, drivers, and applications
-- 3) Flex driver columns on applications
-- 4) Archive legacy v4.1 openings; upsert 6 SRS v4.5 openings with unapproved compensation notes
-- 5) Staging review controls & multi-terminal address settings + RLS extension
-- 6) Verbatim Flex program copy & multi-terminal content blocks
-- 7) Social link verification/placement/campaign columns
-- 8) Media asset unit number update (338917 -> 335358)

-- 1. Terminals table
CREATE TABLE IF NOT EXISTS public.terminals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  street text NOT NULL,
  city text NOT NULL,
  state text NOT NULL DEFAULT 'PA',
  zip text NOT NULL,
  operation_types text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  address_verified boolean NOT NULL DEFAULT false,
  map_pin_enabled boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_terminals_no_legacy_locations CHECK (
    public.assert_harrisburg_only_text(code)
    AND public.assert_harrisburg_only_text(name)
    AND public.assert_harrisburg_only_text(street)
    AND public.assert_harrisburg_only_text(city)
    AND public.assert_harrisburg_only_text(operation_types)
  )
);

DROP TRIGGER IF EXISTS trg_terminals_updated_at ON public.terminals;
CREATE TRIGGER trg_terminals_updated_at
  BEFORE UPDATE ON public.terminals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.terminals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS terminals_public_read ON public.terminals;
CREATE POLICY terminals_public_read ON public.terminals
  FOR SELECT TO anon, authenticated
  USING (
    is_active = true
    OR public.current_user_role() IN ('admin', 'content_manager', 'recruiter')
  );

DROP POLICY IF EXISTS terminals_admin_write ON public.terminals;
CREATE POLICY terminals_admin_write ON public.terminals
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2())
  WITH CHECK (public.current_user_role() = 'admin' AND public.is_aal2());

GRANT ALL PRIVILEGES ON public.terminals TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.terminals TO authenticated;
GRANT SELECT ON public.terminals TO anon;

-- Seed Terminal 170 and Terminal 176 (map pins stay unverified/disabled)
INSERT INTO public.terminals (code, name, street, city, state, zip, operation_types, is_active, address_verified, map_pin_enabled, sort_order)
VALUES
  ('170', 'Terminal 170', '510 Industrial Dr.', 'Lewisberry', 'PA', '17339', 'Linehaul URR', true, false, false, 1),
  ('176', 'Terminal 176', '111 Fulling Mill Rd.', 'Middletown', 'PA', '17057', 'Hybrid and P&D URR', true, false, false, 2)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  street = EXCLUDED.street,
  city = EXCLUDED.city,
  state = EXCLUDED.state,
  zip = EXCLUDED.zip,
  operation_types = EXCLUDED.operation_types,
  sort_order = EXCLUDED.sort_order;

-- 2. Add terminal_id to jobs, drivers, applications (ON DELETE RESTRICT keeps history)
ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS terminal_id uuid NULL REFERENCES public.terminals(id) ON DELETE RESTRICT;

ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS terminal_id uuid NULL REFERENCES public.terminals(id) ON DELETE RESTRICT;

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS terminal_id uuid NULL REFERENCES public.terminals(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_jobs_terminal_id ON public.jobs(terminal_id);
CREATE INDEX IF NOT EXISTS idx_drivers_terminal_id ON public.drivers(terminal_id);
CREATE INDEX IF NOT EXISTS idx_applications_terminal_id ON public.applications(terminal_id);

-- Backfill existing drivers to Terminal 170 if unassigned and refresh default label
DO $$
DECLARE
  v_t170_id uuid;
BEGIN
  SELECT id INTO v_t170_id FROM public.terminals WHERE code = '170' LIMIT 1;
  IF v_t170_id IS NOT NULL THEN
    UPDATE public.drivers
    SET terminal_id = v_t170_id,
        terminal = CASE
          WHEN terminal = 'FedEx – Harrisburg, Terminal 170' THEN 'Terminal 170 – Lewisberry, PA'
          ELSE terminal
        END
    WHERE terminal_id IS NULL;

    ALTER TABLE public.drivers ALTER COLUMN terminal SET DEFAULT 'Terminal 170 – Lewisberry, PA';
    ALTER TABLE public.jobs ALTER COLUMN terminal_location SET DEFAULT 'Terminal 170 — Lewisberry, PA';

    UPDATE public.applications a
    SET terminal_id = COALESCE(
      (SELECT j.terminal_id FROM public.jobs j WHERE j.id = a.job_id),
      v_t170_id
    )
    WHERE a.terminal_id IS NULL;
  END IF;
END $$;

-- 3. Flex Driver Program columns on applications
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS is_flex boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS flex_preferred_terminal text NULL CHECK (flex_preferred_terminal IS NULL OR flex_preferred_terminal IN ('170', '176', 'either')),
  ADD COLUMN IF NOT EXISTS flex_days_available text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS flex_preferred_hours text NULL,
  ADD COLUMN IF NOT EXISTS flex_restrictions text NULL,
  ADD COLUMN IF NOT EXISTS flex_notes text NULL,
  ADD COLUMN IF NOT EXISTS fedex_id_status text NULL CHECK (fedex_id_status IS NULL OR fedex_id_status IN ('active', 'expired_or_former', 'none', 'unsure')),
  ADD COLUMN IF NOT EXISTS flex_approved_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS flex_approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_applications_is_flex ON public.applications(is_flex) WHERE is_flex = true;

-- 4. Archive legacy v4.1 openings without breaking existing applications
UPDATE public.jobs
SET status = 'archived',
    sort_order = sort_order + 100
WHERE slug IN (
  'linehaul-urr-sun-thu',
  'linehaul-urr-tue-sat',
  'pd-urr-mon-fri',
  'hybrid-urr-mon-fri-1400',
  'hybrid-urr-mon-fri-1600',
  'spare-urr-fri-mon'
) AND status <> 'archived';

-- Upsert the 6 SRS v4.5 openings (unapproved compensation stored with details_owner_approved = false)
DO $$
DECLARE
  v_t170_id uuid;
  v_t176_id uuid;
BEGIN
  SELECT id INTO v_t170_id FROM public.terminals WHERE code = '170' LIMIT 1;
  SELECT id INTO v_t176_id FROM public.terminals WHERE code = '176' LIMIT 1;

  INSERT INTO public.jobs (
    slug, title, position_type, days_schedule, hours_schedule,
    terminal_id, terminal_location, standard_copy, summary,
    pay_summary, benefits_summary, qualifications_summary,
    details_owner_approved, status, sort_order
  )
  VALUES
    (
      't170-linehaul-sun-thu',
      'Terminal 170 Linehaul URR',
      'Linehaul URR',
      'Sunday–Thursday',
      '9:30 AM until finished',
      v_t170_id,
      'Terminal 170 — 510 Industrial Dr., Lewisberry, PA 17339',
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
      'Linehaul URR position based at Terminal 170 (510 Industrial Dr., Lewisberry, PA 17339). Home daily.',
      'Historical 1,600–2,000 miles/week, $0.65–$0.80 CPM, $150/day standby when no work is available. Home daily.',
      'Home daily.',
      'Active Class A CDL with doubles/triples endorsement, clean MVR, DOT medical card, and verifiable tractor-trailer experience; First Advantage and FedEx terminal approval required before dispatch.',
      false, 'published', 1
    ),
    (
      't170-linehaul-tue-sat',
      'Terminal 170 Linehaul URR',
      'Linehaul URR',
      'Tuesday–Saturday',
      '9:30 AM until finished',
      v_t170_id,
      'Terminal 170 — 510 Industrial Dr., Lewisberry, PA 17339',
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
      'Linehaul URR position based at Terminal 170 (510 Industrial Dr., Lewisberry, PA 17339). Home daily.',
      'Historical 1,600–2,000 miles/week, $0.65–$0.80 CPM, $150/day standby when no work is available. Home daily.',
      'Home daily.',
      'Active Class A CDL with doubles/triples endorsement, clean MVR, DOT medical card, and verifiable tractor-trailer experience; First Advantage and FedEx terminal approval required before dispatch.',
      false, 'published', 2
    ),
    (
      't176-urr-sun-fri',
      'Terminal 176 URR',
      'Hybrid and P&D URR',
      'Sunday–Friday',
      '3:00 PM–2:00 AM',
      v_t176_id,
      'Terminal 176 — 111 Fulling Mill Rd., Middletown, PA 17057',
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction.',
      'Hybrid and P&D URR position based at Terminal 176 (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.',
      '$300/day, $1,500 gross for five days; no mileage pay or standby promise. Home daily.',
      'Home daily.',
      'Qualified commercial driver with clean MVR, DOT medical card, and verifiable experience for Hybrid and P&D URR operations; First Advantage and FedEx terminal approval required before dispatch.',
      false, 'published', 3
    ),
    (
      't176-urr-mon-fri-1500',
      'Terminal 176 URR',
      'Hybrid and P&D URR',
      'Monday–Friday',
      '3:00 PM–2:00 AM',
      v_t176_id,
      'Terminal 176 — 111 Fulling Mill Rd., Middletown, PA 17057',
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction.',
      'Hybrid and P&D URR position based at Terminal 176 (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.',
      '$300/day, $1,500 gross for five days; no mileage pay or standby promise. Home daily.',
      'Home daily.',
      'Qualified commercial driver with clean MVR, DOT medical card, and verifiable experience for Hybrid and P&D URR operations; First Advantage and FedEx terminal approval required before dispatch.',
      false, 'published', 4
    ),
    (
      't176-urr-mon-fri-1400',
      'Terminal 176 URR',
      'Hybrid and P&D URR',
      'Monday–Friday',
      '2:00 PM–1:00 AM',
      v_t176_id,
      'Terminal 176 — 111 Fulling Mill Rd., Middletown, PA 17057',
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction.',
      'Hybrid and P&D URR position based at Terminal 176 (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.',
      '$300/day, $1,500 gross for five days; no mileage pay or standby promise. Home daily.',
      'Home daily.',
      'Qualified commercial driver with clean MVR, DOT medical card, and verifiable experience for Hybrid and P&D URR operations; First Advantage and FedEx terminal approval required before dispatch.',
      false, 'published', 5
    ),
    (
      'flex-driver-program',
      'Flex Driver Program',
      'Flex Driver',
      'Availability 1–7 days',
      'As needed; no recurring commitment',
      NULL,
      'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA)',
      'We operate seven days per week. Work is not guaranteed and there is no obligation to accept an offered assignment.',
      'Flexible coverage pool across Terminals 170 (Lewisberry, PA) and 176 (Middletown, PA). Availability 1–7 days; as needed with no recurring commitment.',
      '$300 per day worked when an offered assignment is accepted and completed. Work is not guaranteed.',
      'No recurring commitment; no obligation to accept.',
      'An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval.',
      false, 'published', 6
    )
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title,
    position_type = EXCLUDED.position_type,
    days_schedule = EXCLUDED.days_schedule,
    hours_schedule = EXCLUDED.hours_schedule,
    terminal_id = EXCLUDED.terminal_id,
    terminal_location = EXCLUDED.terminal_location,
    standard_copy = EXCLUDED.standard_copy,
    summary = EXCLUDED.summary,
    pay_summary = EXCLUDED.pay_summary,
    benefits_summary = EXCLUDED.benefits_summary,
    qualifications_summary = EXCLUDED.qualifications_summary,
    status = 'published',
    sort_order = EXCLUDED.sort_order;
END $$;

-- 5. Update settings & RLS whitelist for staging_review_controls
UPDATE public.settings
SET value = jsonb_build_object(
      'street', '510 Industrial Dr. (Terminal 170) & 111 Fulling Mill Rd. (Terminal 176)',
      'city', 'Lewisberry & Middletown',
      'state', 'PA',
      'zip', '17339 / 17057',
      'terminal', 'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA)',
      'map_pin_enabled', false
    ),
    description = 'Multi-terminal Pennsylvania operating addresses (Terminal 170 Lewisberry & Terminal 176 Middletown); map pins disabled pending verification.',
    verified = false
WHERE key = 'company_address';

INSERT INTO public.settings (key, value, description, requires_owner_approval, verified)
VALUES (
  'staging_review_controls',
  jsonb_build_object(
    'show_unapproved_compensation_in_staging', true,
    'show_flex_copy_in_staging', true
  ),
  'Staging review controls: shows unapproved compensation notes and Flex Driver Program copy labelled "Pending confirmation". Production ignores staging flags until owner-approved.',
  true,
  false
)
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  description = EXCLUDED.description;

DROP POLICY IF EXISTS settings_public_safe_read ON public.settings;
CREATE POLICY settings_public_safe_read ON public.settings
  FOR SELECT TO anon, authenticated
  USING (
    key IN (
      'company_address',
      'brand_qualifier',
      'contact_emails',
      'staging_banner',
      'staging_review_controls',
      'voluntary_demographics_enabled',
      'dot_medical_upload_enabled'
    )
    OR (public.current_user_role() IN ('admin', 'content_manager', 'recruiter'))
  );

-- 6. Social links metadata columns (verification, placement, campaign code)
ALTER TABLE public.social_links
  ADD COLUMN IF NOT EXISTS verified_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS verifier_name text NULL,
  ADD COLUMN IF NOT EXISTS placement text NOT NULL DEFAULT 'footer',
  ADD COLUMN IF NOT EXISTS campaign_code text NULL;

-- 7. Update media_assets unit 338917 -> 335358
UPDATE public.media_assets
SET unit_number = '335358',
    restrictions = replace(restrictions, '338917', '335358'),
    edit_instructions = replace(edit_instructions, '338917', '335358')
WHERE unit_number = '338917'
   OR restrictions LIKE '%338917%'
   OR edit_instructions LIKE '%338917%';

-- 8. Multi-terminal public pages, verbatim Flex Program copy, and restricted/template updates
UPDATE public.pages
SET title = '52 Logistics, Inc. | Pennsylvania Linehaul & Flex Driving Careers',
    meta_description = 'Join a professional Pennsylvania transportation team operating out of Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA).'
WHERE slug = 'home';

UPDATE public.pages
SET title = 'About 52 Logistics, Inc. | Terminals 170 & 176',
    meta_description = 'Learn about 52 Logistics, Inc., an independent contracted service provider supporting operations from Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA).'
WHERE slug = 'about';

UPDATE public.pages
SET title = 'Careers & Open Positions | 52 Logistics, Inc.',
    meta_description = 'Review current Terminal 170, Terminal 176, and Flex Driver Program openings and submit one secure application.'
WHERE slug = 'careers';

UPDATE public.pages
SET title = 'Contact 52 Logistics, Inc. | Recruiting & Office',
    meta_description = 'Contact 52 Logistics, Inc. recruiting or office staff for Terminal 170 (Lewisberry, PA) and Terminal 176 (Middletown, PA) inquiries.'
WHERE slug = 'contact';

UPDATE public.pages
SET title = 'Frequently Asked Questions | 52 Logistics, Inc.',
    meta_description = 'Answers to common questions about applying and driving with 52 Logistics, Inc. at Terminals 170 and 176.'
WHERE slug = 'faq';

UPDATE public.content_blocks
SET body = 'Join a professional Pennsylvania team operating Linehaul URR, Hybrid and P&D URR, and Flex driving opportunities built around safety, accountability, reliable equipment, and respect for the people behind every mile.'
WHERE page_slug = 'home' AND block_key = 'hero_supporting';

UPDATE public.content_blocks
SET body = 'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA) • Home Daily Operations • Structured Onboarding • Safety-First Culture'
WHERE page_slug = 'home' AND block_key = 'trust_points';

UPDATE public.content_blocks
SET body = 'Ready for your next opportunity? Review the current Terminal 170, Terminal 176, and Flex Driver openings and submit one secure application today.'
WHERE page_slug = 'home' AND block_key = 'closing_cta';

UPDATE public.content_blocks
SET title = 'Pennsylvania Terminals',
    body = '52 Logistics, Inc. is an independent contracted service provider supporting Linehaul URR operations from Terminal 170 (510 Industrial Dr., Lewisberry, PA 17339) and Hybrid and P&D URR operations from Terminal 176 (111 Fulling Mill Rd., Middletown, PA 17057). We are focused on dependable service, safe operating practices, well-maintained equipment, and disciplined communication.'
WHERE page_slug = 'about' AND block_key = 'paragraph_1';

UPDATE public.content_blocks
SET body = '52 Logistics operates across Terminal 170 in Lewisberry, PA and Terminal 176 in Middletown, PA with a professionally maintained fleet. Our drivers support Linehaul URR, Hybrid and P&D URR, and Flex Driver coverage according to operational needs. We value safety, accountability, punctuality, care of equipment, accurate documentation, and respect—for customers, terminal partners, the public, and one another.'
WHERE page_slug = 'about' AND block_key = 'paragraph_3';

INSERT INTO public.content_blocks (page_slug, block_key, title, body, sort_order, approval_state)
VALUES (
  'careers',
  'flex_program_copy',
  'Flex Driver Program',
  'Already have a job, family responsibilities or simply need extra income? Email your weekly availability for one to seven days. We operate seven days per week. If we need coverage or have extra work, we may offer an assignment at $300 per day worked. There is no obligation to accept. Once you accept, report on time and complete the assignment safely and professionally. An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval. Work is not guaranteed.',
  1,
  'draft'
)
ON CONFLICT (page_slug, block_key) DO UPDATE SET
  title = EXCLUDED.title,
  body = EXCLUDED.body,
  approval_state = 'draft';

UPDATE public.system_resources
SET name = 'Terminal Gate Access Procedures'
WHERE slug = 'gate-access' AND name = 'Harrisburg Terminal Gate Access';

UPDATE public.modules
SET objective = 'Company introduction, Terminal 170 (Lewisberry) & Terminal 176 (Middletown) operations, expectations, contacts, and portal tour.'
WHERE slug = 'welcome-to-52-logistics';

UPDATE public.email_templates
SET body_markdown = replace(body_markdown, ' (Harrisburg Terminal 170)', ' (Terminals 170 & 176)')
WHERE event_key = 'application_received' AND body_markdown LIKE '%Harrisburg Terminal 170%';
