-- 0023_srs_v46_copy.sql
-- SRS v4.6 wording, Flex copy, and Terminal 170/176 display name updates.
-- Idempotent UPDATE statements only; no new tables or schema changes.
--
-- Note on legacy media_assets internal camera-angle notes (left intact; not public labels):
--   03-1000222402.jpg, 04-1000222403.jpg, 06-1000222401.jpg: restrictions = 'Front three-quarter winter.'
--   03-1000273117.jpg: restrictions = 'Rear/three-quarter frame view; screenshot bars.'

-- 1. Remove "separate screening" phrasing from email_templates and refresh terminal labels
UPDATE public.email_templates
SET body_markdown = regexp_replace(
      body_markdown,
      '52\s+Logistics\s+may\s+initiate\s+a\s+separate\s+screening\s+process\s+through\s+First\s+Advantage\.?',
      'pre-employment screening is completed through First Advantage as required for FedEx operations.',
      'gi'
    )
WHERE body_markdown ~* '52\s+Logistics\s+may\s+initiate\s+a\s+separate\s+screening\s+process\s+through\s+First\s+Advantage';

UPDATE public.email_templates
SET body_markdown = regexp_replace(
      body_markdown,
      '\bseparate\s+screening\b',
      'pre-employment screening through First Advantage',
      'gi'
    ),
    subject = regexp_replace(
      subject,
      '\bseparate\s+screening\b',
      'First Advantage Screening',
      'gi'
    )
WHERE body_markdown ~* '\bseparate\s+screening\b'
   OR subject ~* '\bseparate\s+screening\b';

UPDATE public.email_templates
SET body_markdown = replace(
      replace(
        body_markdown,
        ' (Harrisburg Terminal 170)',
        ' (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg)'
      ),
      ' (Terminals 170 & 176)',
      ' (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg)'
    )
WHERE event_key = 'application_received'
  AND (
    body_markdown LIKE '%(Harrisburg Terminal 170)%'
    OR body_markdown LIKE '%(Terminals 170 & 176)%'
  );

-- 2. Remove any "Separate Screening" / "separate screening" wording from content_blocks
UPDATE public.content_blocks
SET title = regexp_replace(title, '\bseparate\s+screening\b', 'First Advantage Screening', 'gi'),
    body = regexp_replace(
      body,
      '\bseparate\s+screening\b',
      'pre-employment screening through First Advantage',
      'gi'
    )
WHERE title ~* '\bseparate\s+screening\b'
   OR body ~* '\bseparate\s+screening\b';

-- 3. Update Flex Driver Program block copy under page_slug='careers'
UPDATE public.content_blocks
SET title = 'Flex Driver Program — Your Schedule. Your Choice. Your Commitment.',
    body = 'Flex Driver Program — Your Schedule. Your Choice. Your Commitment. Flex drivers are not assigned to a terminal, recurring schedule, or fixed weekly commitment. Once approved, shifts will be posted in the Driver Portal so you can choose individual assignments at $300 per day worked when accepted and completed. There is no obligation to accept an offered shift. An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval. Work is not guaranteed.'
WHERE page_slug = 'careers'
  AND block_key = 'flex_program'
  AND (
    title IS DISTINCT FROM 'Flex Driver Program — Your Schedule. Your Choice. Your Commitment.'
    OR body IS DISTINCT FROM 'Flex Driver Program — Your Schedule. Your Choice. Your Commitment. Flex drivers are not assigned to a terminal, recurring schedule, or fixed weekly commitment. Once approved, shifts will be posted in the Driver Portal so you can choose individual assignments at $300 per day worked when accepted and completed. There is no obligation to accept an offered shift. An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval. Work is not guaranteed.'
  );

-- 4. Update terminal display names (codes '170' and '176' remain unchanged)
UPDATE public.terminals
SET name = 'Terminal 170 — Harrisburg'
WHERE code = '170'
  AND name IS DISTINCT FROM 'Terminal 170 — Harrisburg';

UPDATE public.terminals
SET name = 'Terminal 176 — East Harrisburg',
    operation_types = 'Hybrid URR and P&D URR'
WHERE code = '176'
  AND (
    name IS DISTINCT FROM 'Terminal 176 — East Harrisburg'
    OR operation_types IS DISTINCT FROM 'Hybrid URR and P&D URR'
  );

-- 5. Update job opening titles, terminal location labels, and simplified Flex copy
UPDATE public.jobs
SET title = 'Terminal 170 — Harrisburg Linehaul URR',
    terminal_location = 'Terminal 170 — Harrisburg — 510 Industrial Dr., Lewisberry, PA 17339',
    summary = 'Linehaul URR position based at Terminal 170 — Harrisburg (510 Industrial Dr., Lewisberry, PA 17339). Home daily.'
WHERE slug IN ('t170-linehaul-sun-thu', 't170-linehaul-tue-sat')
  AND (
    title IS DISTINCT FROM 'Terminal 170 — Harrisburg Linehaul URR'
    OR terminal_location IS DISTINCT FROM 'Terminal 170 — Harrisburg — 510 Industrial Dr., Lewisberry, PA 17339'
    OR summary IS DISTINCT FROM 'Linehaul URR position based at Terminal 170 — Harrisburg (510 Industrial Dr., Lewisberry, PA 17339). Home daily.'
  );

UPDATE public.jobs
SET title = 'Terminal 176 — East Harrisburg URR',
    position_type = 'Hybrid URR and P&D URR',
    terminal_location = 'Terminal 176 — East Harrisburg — 111 Fulling Mill Rd., Middletown, PA 17057',
    summary = 'Hybrid URR and P&D URR position based at Terminal 176 — East Harrisburg (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.'
WHERE slug IN ('t176-urr-sun-fri', 't176-urr-mon-fri-1500', 't176-urr-mon-fri-1400')
  AND (
    title IS DISTINCT FROM 'Terminal 176 — East Harrisburg URR'
    OR position_type IS DISTINCT FROM 'Hybrid URR and P&D URR'
    OR terminal_location IS DISTINCT FROM 'Terminal 176 — East Harrisburg — 111 Fulling Mill Rd., Middletown, PA 17057'
    OR summary IS DISTINCT FROM 'Hybrid URR and P&D URR position based at Terminal 176 — East Harrisburg (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.'
  );

UPDATE public.jobs
SET days_schedule = 'Shift-Based (No Fixed Schedule)',
    hours_schedule = 'Shifts posted in Driver Portal once approved',
    terminal_id = NULL,
    terminal_location = 'No assigned terminal (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg)',
    standard_copy = 'Your Schedule. Your Choice. Your Commitment. Flex drivers have no assigned terminal, no recurring schedule, and no fixed weekly commitment. Once approved, shifts will be posted in the Driver Portal so you can accept individual assignments when available. Work is not guaranteed, and there is no obligation to accept an offered assignment.',
    summary = 'Flexible shift pool across Terminal 170 — Harrisburg and Terminal 176 — East Harrisburg. No assigned terminal, no recurring schedule, and no fixed weekly commitment; shifts will be posted in the Driver Portal once approved.'
WHERE slug = 'flex-driver-program'
  AND (
    days_schedule IS DISTINCT FROM 'Shift-Based (No Fixed Schedule)'
    OR hours_schedule IS DISTINCT FROM 'Shifts posted in Driver Portal once approved'
    OR terminal_id IS NOT NULL
    OR terminal_location IS DISTINCT FROM 'No assigned terminal (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg)'
  );

-- 6. Refresh company_address setting labels
UPDATE public.settings
SET value = jsonb_build_object(
      'street', '510 Industrial Dr. (Terminal 170 — Harrisburg) & 111 Fulling Mill Rd. (Terminal 176 — East Harrisburg)',
      'city', 'Lewisberry & Middletown',
      'state', 'PA',
      'zip', '17339 / 17057',
      'terminal', 'Terminal 170 — Harrisburg (Lewisberry, PA) & Terminal 176 — East Harrisburg (Middletown, PA)',
      'map_pin_enabled', COALESCE((value->>'map_pin_enabled')::boolean, false)
    ),
    description = 'Multi-terminal Pennsylvania operating addresses (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg); map pins disabled pending verification.'
WHERE key = 'company_address'
  AND (
    value->>'terminal' IS DISTINCT FROM 'Terminal 170 — Harrisburg (Lewisberry, PA) & Terminal 176 — East Harrisburg (Middletown, PA)'
    OR value->>'street' IS DISTINCT FROM '510 Industrial Dr. (Terminal 170 — Harrisburg) & 111 Fulling Mill Rd. (Terminal 176 — East Harrisburg)'
  );
