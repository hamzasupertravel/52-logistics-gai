-- 0005_media_notifications_storage.sql
-- Media source & derivative register, email templates, notification log, and private storage buckets.

CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_filename text NOT NULL UNIQUE,
  asset_set text NOT NULL CHECK (asset_set IN ('Logo', 'Set A', 'Set B', 'Set C', 'Set D')),
  unit_number text NULL,
  orientation text NOT NULL DEFAULT 'unknown',
  restrictions text NOT NULL DEFAULT '',
  sha256_checksum text NULL,
  edit_instructions text NOT NULL DEFAULT '',
  edited_filename text NULL,
  page_use text NOT NULL DEFAULT '',
  alt_text text NOT NULL DEFAULT '',
  approval_state public.media_approval_state NOT NULL DEFAULT 'pending',
  approver_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  reuse_limits text NOT NULL DEFAULT '',
  desktop_focal_point text NOT NULL DEFAULT '50% 50%',
  mobile_focal_point text NOT NULL DEFAULT '50% 50%',
  derivatives jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_media_assets_updated_at ON public.media_assets;
CREATE TRIGGER trg_media_assets_updated_at
  BEFORE UPDATE ON public.media_assets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  subject text NOT NULL,
  body_markdown text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  owner_approved boolean NOT NULL DEFAULT false,
  updated_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_email_templates_updated_at ON public.email_templates;
CREATE TRIGGER trg_email_templates_updated_at
  BEFORE UPDATE ON public.email_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.notification_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL,
  recipient_email text NOT NULL,
  recipient_ref text NULL,
  subject text NOT NULL,
  status public.notification_status NOT NULL DEFAULT 'queued',
  error_message text NULL,
  retry_count int NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  sent_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_log_status ON public.notification_log(status, created_at DESC);

-- Storage buckets (private by default; only media-approved is public-read for approved web derivatives)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('applicant-files', 'applicant-files', false, 15728640, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('portal-documents', 'portal-documents', false, 26214400, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  ('media-originals', 'media-originals', false, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('media-approved', 'media-approved', true, 15728640, ARRAY['image/webp', 'image/avif', 'image/png', 'image/jpeg'])
ON CONFLICT (id) DO NOTHING;
