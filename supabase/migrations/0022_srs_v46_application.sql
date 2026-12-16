-- 0022_srs_v46_application.sql
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'fadv_package_prepared';

INSERT INTO public.settings (key, value, description, verified)
VALUES ('min_doubles_triples_years', '{"years": 0}'::jsonb,
        'Minimum years of doubles/triples driving experience; applicants below it are flagged for recruiter review.', false)
ON CONFLICT (key) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_applications_email_reference
  ON public.applications (lower(email), reference_number);
