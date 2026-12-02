-- 0016_fadv_package.sql
-- SRS v4.5 §10 / §10.1: First Advantage manual package + completion tracking. Safe to re-run.

-- 1. Completion and FedEx approval dates (SRS 10.1 "completion and FedEx approval").
ALTER TABLE public.fadv_handoffs ADD COLUMN IF NOT EXISTS completed_at timestamptz NULL;
ALTER TABLE public.fadv_handoffs ADD COLUMN IF NOT EXISTS fedex_approval_confirmed_at timestamptz NULL;

-- 2. Private bucket for short-lived package files. No storage.objects policies are created for it,
--    so browsers can never read it; only the server (service key) writes and issues signed links.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('fadv-packages', 'fadv-packages', false, 104857600, ARRAY['application/zip'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 104857600,
      allowed_mime_types = ARRAY['application/zip'];
