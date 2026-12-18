-- 0025_driver_documents.sql
-- SRS v4.6 sections 15 and 16: driver document management and expiry monitoring. Safe to re-run.
-- Privacy rule: these tables store file references, dates and review decisions only.
-- Never put document numbers (licence number, medical examiner details, FedEx ID values) in any column.
-- All access is through server routes using the service role. No policy is granted to browsers.

-- 0. Flex marker. Drivers had no Flex flag; the Flex requirement scope needs one.
--    Set by authorized management in Admin > Drivers. Flex drivers have no assigned terminal.
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS is_flex boolean NOT NULL DEFAULT false;

-- 1. Document types (management can add more without a developer)
CREATE TABLE IF NOT EXISTS public.document_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key ~ '^[a-z0-9_]{2,40}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  category text NOT NULL DEFAULT 'other'
    CHECK (category IN ('cdl','medical','fedex_id','endorsement','certification','employment','other')),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  requires_issue_date boolean NOT NULL DEFAULT false,
  requires_expiry boolean NOT NULL DEFAULT false,
  -- true = an expired document restricts the driver (CDL, DOT medical card)
  mandatory_qualification boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT mandatory_qualification OR requires_expiry)
);

DROP TRIGGER IF EXISTS trg_document_types_updated_at ON public.document_types;
CREATE TRIGGER trg_document_types_updated_at
  BEFORE UPDATE ON public.document_types
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.document_types
  (key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, sort_order)
VALUES
  ('cdl_front', 'CDL - Front', 'cdl', 'Front of the commercial driver license.', false, true, true, 10),
  ('cdl_back', 'CDL - Back', 'cdl', 'Back of the commercial driver license.', false, false, false, 20),
  ('dot_medical_card', 'DOT Medical Card', 'medical', 'Current DOT medical examiner card.', false, true, true, 30),
  ('fedex_id', 'FedEx Identification', 'fedex_id', 'Only where FedEx has authorized this driver.', false, false, false, 40)
ON CONFLICT (key) DO NOTHING;

-- 2. Who must provide which document (management assigns; no developer needed)
CREATE TABLE IF NOT EXISTS public.document_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type_id uuid NOT NULL REFERENCES public.document_types(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('all','terminal','flex','driver')),
  terminal_id uuid NULL REFERENCES public.terminals(id) ON DELETE CASCADE,
  driver_id uuid NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'terminal') = (terminal_id IS NOT NULL)),
  CHECK ((scope = 'driver') = (driver_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_document_requirements_target
  ON public.document_requirements (
    document_type_id, scope,
    coalesce(terminal_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(driver_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

INSERT INTO public.document_requirements (document_type_id, scope)
SELECT t.id, 'all' FROM public.document_types t
WHERE t.key IN ('cdl_front','cdl_back','dot_medical_card')
ON CONFLICT DO NOTHING;

-- 3. Driver documents: one row per uploaded version
CREATE TABLE IF NOT EXISTS public.driver_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  document_type_id uuid NOT NULL REFERENCES public.document_types(id) ON DELETE RESTRICT,
  version int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','verified','rejected','superseded')),
  storage_path text NOT NULL,
  original_filename text NOT NULL DEFAULT '' CHECK (char_length(original_filename) <= 200),
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  issue_date date NULL,
  expiration_date date NULL,
  uploaded_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz NULL,
  rejection_reason text NULL CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_driver_documents_driver ON public.driver_documents(driver_id, document_type_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_driver_documents_review ON public.driver_documents(status, uploaded_at) WHERE status = 'pending_review';
CREATE INDEX IF NOT EXISTS idx_driver_documents_expiry ON public.driver_documents(expiration_date) WHERE status = 'verified';
-- Only one verified (effective) document per driver and type.
CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_documents_one_verified
  ON public.driver_documents (driver_id, document_type_id) WHERE status = 'verified';

DROP TRIGGER IF EXISTS trg_driver_documents_updated_at ON public.driver_documents;
CREATE TRIGGER trg_driver_documents_updated_at
  BEFORE UPDATE ON public.driver_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Rules: an upload is never verified automatically; only an active administrator marked authorized_management
-- can verify or reject; nobody reviews their own document; the file and its owner cannot be changed afterwards.
CREATE OR REPLACE FUNCTION public.enforce_driver_document_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_ok boolean;
  v_requires_expiry boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending_review' THEN
      RAISE EXCEPTION 'A new document must start as pending review.';
    END IF;
    SELECT coalesce(max(version), 0) + 1 INTO NEW.version
      FROM public.driver_documents
      WHERE driver_id = NEW.driver_id AND document_type_id = NEW.document_type_id;
    RETURN NEW;
  END IF;

  IF NEW.driver_id IS DISTINCT FROM OLD.driver_id
     OR NEW.document_type_id IS DISTINCT FROM OLD.document_type_id
     OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by THEN
    RAISE EXCEPTION 'The file, owner, type and version of a document cannot be changed.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'superseded' OR OLD.status = 'rejected' THEN
      RAISE EXCEPTION 'A % document cannot change status.', OLD.status;
    END IF;
    IF OLD.status = 'verified' AND NEW.status <> 'superseded' THEN
      RAISE EXCEPTION 'A verified document can only be superseded by a newer verified document.';
    END IF;
    IF NEW.status IN ('verified','rejected') THEN
      IF NEW.reviewed_by IS NULL THEN
        RAISE EXCEPTION 'A review must record the administrator who made it.';
      END IF;
      IF NEW.reviewed_by = NEW.driver_id THEN
        RAISE EXCEPTION 'A person cannot review their own document.';
      END IF;
      SELECT (p.role = 'admin' AND p.authorized_management AND p.account_status = 'active')
        INTO v_ok FROM public.profiles p WHERE p.id = NEW.reviewed_by;
      IF coalesce(v_ok, false) IS NOT TRUE THEN
        RAISE EXCEPTION 'Only an active administrator marked as authorized management can review documents.';
      END IF;
      NEW.reviewed_at := coalesce(NEW.reviewed_at, now());
    END IF;
    IF NEW.status = 'rejected' AND char_length(btrim(coalesce(NEW.rejection_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'A rejection must include an explanation.';
    END IF;
    IF NEW.status = 'verified' THEN
      SELECT requires_expiry INTO v_requires_expiry FROM public.document_types WHERE id = NEW.document_type_id;
      IF coalesce(v_requires_expiry, false) AND NEW.expiration_date IS NULL THEN
        RAISE EXCEPTION 'This document type needs an expiration date before it can be verified.';
      END IF;
      -- the previously verified version becomes history
      UPDATE public.driver_documents
        SET status = 'superseded'
        WHERE driver_id = NEW.driver_id AND document_type_id = NEW.document_type_id
          AND status = 'verified' AND id <> NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_driver_documents_rules ON public.driver_documents;
CREATE TRIGGER trg_driver_documents_rules
  BEFORE INSERT OR UPDATE ON public.driver_documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_driver_document_rules();

-- 4. Reminder queue (written by the daily maintenance run; the notification center reads it in a later phase)
CREATE TABLE IF NOT EXISTS public.document_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.driver_documents(id) ON DELETE CASCADE,
  interval_days int NOT NULL CHECK (interval_days >= 0),
  kind text NOT NULL DEFAULT 'reminder' CHECK (kind IN ('reminder','expired','skipped')),
  due_on date NOT NULL,
  email_sent_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, interval_days, kind)
);

CREATE INDEX IF NOT EXISTS idx_document_reminders_driver ON public.document_reminders(driver_id, created_at DESC);

-- 5. Settings (reminder days and optional email are editable by authorized management in Admin)
INSERT INTO public.settings (key, value, description, verified)
VALUES
  ('document_reminder_intervals', '{"days":[90,60,30,15,7,1,0]}'::jsonb,
   'Days before expiration when drivers are reminded (0 = on the expiration date).', true),
  ('document_reminder_email_enabled', '{"enabled":false}'::jsonb,
   'Also email drivers their expiry reminders. Keep off until email delivery is verified.', true)
ON CONFLICT (key) DO NOTHING;

-- 6. Private storage bucket. No browser policy: only server routes (service role) read or write it.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('driver-documents', 'driver-documents', false, 10485760,
        ARRAY['application/pdf','image/jpeg','image/png','image/heic','image/heif'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = 10485760,
      allowed_mime_types = ARRAY['application/pdf','image/jpeg','image/png','image/heic','image/heif'];

-- 7. Lock the tables to the server (same pattern as 0020)
ALTER TABLE public.document_types        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_documents      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_reminders    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.document_types, public.document_requirements,
              public.driver_documents, public.document_reminders FROM anon, authenticated;
GRANT ALL ON public.document_types, public.document_requirements,
             public.driver_documents, public.document_reminders TO service_role;
