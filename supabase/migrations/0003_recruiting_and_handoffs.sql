-- 0003_recruiting_and_handoffs.sql
-- Jobs, applications, immutable submissions, resume tokens, private application files, notes, status history,
-- First Advantage manual handoff tracking, DocuSign tracking, and segregated voluntary demographics.

CREATE TABLE IF NOT EXISTS public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  position_type text NOT NULL,
  days_schedule text NOT NULL,
  hours_schedule text NOT NULL,
  terminal_location text NOT NULL DEFAULT 'FedEx – Harrisburg, Terminal 170',
  standard_copy text NOT NULL,
  summary text NOT NULL DEFAULT '',
  pay_summary text NULL,
  benefits_summary text NULL,
  qualifications_summary text NULL,
  details_owner_approved boolean NOT NULL DEFAULT false,
  status public.job_status NOT NULL DEFAULT 'published',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_jobs_no_legacy_locations CHECK (
    public.assert_harrisburg_only_text(title)
    AND public.assert_harrisburg_only_text(terminal_location)
    AND public.assert_harrisburg_only_text(standard_copy)
    AND public.assert_harrisburg_only_text(summary)
  )
);

DROP TRIGGER IF EXISTS trg_jobs_updated_at ON public.jobs;
CREATE TRIGGER trg_jobs_updated_at
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number text NOT NULL UNIQUE,
  job_id uuid NULL REFERENCES public.jobs(id) ON DELETE SET NULL,
  applicant_name text NOT NULL DEFAULT '',
  preferred_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  mobile_phone text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  zip text NOT NULL DEFAULT '',
  preferred_contact text NOT NULL DEFAULT 'email',
  age_18_confirmed boolean NOT NULL DEFAULT false,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  qualification_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  missing_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  has_missing_items boolean NOT NULL DEFAULT false,
  status public.application_status NOT NULL DEFAULT 'incomplete',
  assigned_recruiter_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'website',
  submitted_at timestamptz NULL,
  anonymized_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Guard against prohibited sensitive fields (SSN, DOB, DL number, MVR, Clearinghouse, drug/background results)
  CONSTRAINT chk_applications_no_prohibited_fields CHECK (
    NOT (answers ?| ARRAY['ssn', 'social_security_number', 'dob', 'date_of_birth', 'drivers_license_number', 'dl_number', 'mvr_result', 'clearinghouse_result', 'drug_test_result', 'background_check_result'])
  )
);

CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications(status);
CREATE INDEX IF NOT EXISTS idx_applications_job_id ON public.applications(job_id);
CREATE INDEX IF NOT EXISTS idx_applications_recruiter ON public.applications(assigned_recruiter_id);
CREATE INDEX IF NOT EXISTS idx_applications_submitted_at ON public.applications(submitted_at DESC);

DROP TRIGGER IF EXISTS trg_applications_updated_at ON public.applications;
CREATE TRIGGER trg_applications_updated_at
  BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enforce hiring decision permission on status transition to hired/rejected
CREATE OR REPLACE FUNCTION public.enforce_application_status_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status IN ('hired', 'rejected') THEN
      IF v_jwt_role <> 'service_role'
         AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
         AND NOT public.is_authorized_management() THEN
        RAISE EXCEPTION 'Only authorized management may record a Hired or Rejected hiring decision.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_application_status ON public.applications;
CREATE TRIGGER trg_enforce_application_status
  BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.enforce_application_status_rules();

-- Immutable submitted application record (append-only)
CREATE TABLE IF NOT EXISTS public.application_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications(id) ON DELETE CASCADE,
  reference_number text NOT NULL UNIQUE,
  job_id uuid NULL REFERENCES public.jobs(id) ON DELETE SET NULL,
  job_title_snapshot text NOT NULL,
  snapshot jsonb NOT NULL,
  certification_text text NOT NULL,
  typed_signature text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  ip_hash text NULL,
  user_agent text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_application_submissions_immutable ON public.application_submissions;
CREATE TRIGGER trg_application_submissions_immutable
  BEFORE UPDATE OR DELETE ON public.application_submissions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation_append_only();

-- Expiring, revocable resume & missing-item action tokens (hash stored only)
CREATE TABLE IF NOT EXISTS public.resume_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (purpose IN ('resume', 'missing_item')),
  requested_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  last_used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_resume_tokens_app_id ON public.resume_tokens(application_id);

-- Private applicant uploads (no DL images)
CREATE TABLE IF NOT EXISTS public.application_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  file_kind text NOT NULL CHECK (file_kind IN ('resume', 'dot_medical_card', 'docusign_supporting')),
  original_filename text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 15728640),
  sha256 text NOT NULL,
  scan_status text NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending', 'clean', 'quarantined', 'skipped_no_scanner')),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_application_files_app_id ON public.application_files(application_id);

-- Internal recruiter/management notes (never visible to applicants or drivers)
CREATE TABLE IF NOT EXISTS public.application_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  note_body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Status transition history (append-only)
CREATE TABLE IF NOT EXISTS public.status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  from_status public.application_status NULL,
  to_status public.application_status NOT NULL,
  changed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_status_history_immutable ON public.status_history;
CREATE TRIGGER trg_status_history_immutable
  BEFORE UPDATE OR DELETE ON public.status_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation_append_only();

-- Manual First Advantage handoff checklist (NO credentials, license images, or screening results)
CREATE TABLE IF NOT EXISTS public.fadv_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications(id) ON DELETE CASCADE,
  invited_at timestamptz NULL,
  recruiter_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  external_case_id text NULL,
  last_check_at timestamptz NULL,
  next_check_date date NULL,
  handoff_status text NOT NULL DEFAULT 'not_started' CHECK (
    handoff_status IN ('not_started', 'ready_to_invite', 'invitation_sent', 'candidate_completing', 'screening_complete_review', 'closed')
  ),
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_fadv_handoffs_updated_at ON public.fadv_handoffs;
CREATE TRIGGER trg_fadv_handoffs_updated_at
  BEFORE UPDATE ON public.fadv_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- External DocuSign tracking only (no API or embedded signing)
CREATE TABLE IF NOT EXISTS public.docusign_tracking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  document_type text NOT NULL,
  sent_at timestamptz NULL,
  sender_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  envelope_id text NULL,
  completed_at timestamptz NULL,
  status text NOT NULL DEFAULT 'not_sent' CHECK (status IN ('not_sent', 'sent', 'completed', 'voided', 'declined')),
  external_link text NULL,
  storage_path text NULL,
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_docusign_tracking_updated_at ON public.docusign_tracking;
CREATE TRIGGER trg_docusign_tracking_updated_at
  BEFORE UPDATE ON public.docusign_tracking
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Segregated voluntary demographic data (Administrator-only; never visible to recruiters or exports)
CREATE TABLE IF NOT EXISTS public.voluntary_demographics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications(id) ON DELETE CASCADE,
  responses jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now()
);
