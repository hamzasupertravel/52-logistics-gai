-- 0004_driver_portal_academy_safety.sql
-- Drivers, Academy modules/versions, quizzes/attempts, assignments, progress, required apps/systems,
-- Handbook versions, Safety Center resources, Safety Meetings & attendance, Announcements, and immutable Acknowledgements.

CREATE TABLE IF NOT EXISTS public.drivers (
  id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  employee_code text NULL UNIQUE,
  terminal text NOT NULL DEFAULT 'FedEx – Harrisburg, Terminal 170',
  hire_date date NULL,
  portal_invited_at timestamptz NULL,
  portal_activated_at timestamptz NULL,
  disabled_at timestamptz NULL,
  disabled_reason text NULL,
  emergency_contact jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_drivers_terminal CHECK (public.assert_harrisburg_only_text(terminal))
);

DROP TRIGGER IF EXISTS trg_drivers_updated_at ON public.drivers;
CREATE TRIGGER trg_drivers_updated_at
  BEFORE UPDATE ON public.drivers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  module_number int NOT NULL UNIQUE,
  title text NOT NULL,
  objective text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  is_restricted boolean NOT NULL DEFAULT false,
  approval_state public.approval_status NOT NULL DEFAULT 'draft',
  current_version_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_modules_updated_at ON public.modules;
CREATE TRIGGER trg_modules_updated_at
  BEFORE UPDATE ON public.modules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.module_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  version_number int NOT NULL DEFAULT 1,
  title text NOT NULL,
  content_markdown text NOT NULL DEFAULT '',
  media_url text NULL,
  transcript_markdown text NOT NULL DEFAULT '',
  acknowledgement_statement text NOT NULL DEFAULT '',
  completion_rule jsonb NOT NULL DEFAULT '{}'::jsonb,
  passing_score int NOT NULL DEFAULT 80,
  max_attempts int NOT NULL DEFAULT 5,
  prerequisite_module_id uuid NULL REFERENCES public.modules(id) ON DELETE SET NULL,
  due_days int NULL,
  audience text NOT NULL DEFAULT 'all_drivers',
  approval_state public.approval_status NOT NULL DEFAULT 'draft',
  approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module_id, version_number)
);

-- Link modules.current_version_id if not yet linked
DO $$ BEGIN
  ALTER TABLE public.modules
    ADD CONSTRAINT fk_modules_current_version
    FOREIGN KEY (current_version_id) REFERENCES public.module_versions(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Quizzes (correct answers inside questions jsonb are NEVER exposed directly to drivers; server evaluates attempts)
CREATE TABLE IF NOT EXISTS public.quizzes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_version_id uuid NULL REFERENCES public.module_versions(id) ON DELETE CASCADE,
  safety_resource_id uuid NULL,
  safety_meeting_id uuid NULL,
  title text NOT NULL,
  passing_score int NOT NULL DEFAULT 80,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  score int NOT NULL DEFAULT 0,
  passed boolean NOT NULL DEFAULT false,
  attempt_number int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  object_type text NOT NULL CHECK (object_type IN ('module', 'handbook', 'safety_resource', 'safety_meeting', 'announcement')),
  object_id uuid NOT NULL,
  due_date timestamptz NULL,
  assigned_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (driver_id, object_type, object_id)
);

CREATE TABLE IF NOT EXISTS public.progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  module_id uuid NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  module_version_id uuid NOT NULL REFERENCES public.module_versions(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed', 'verified', 'reset')),
  started_at timestamptz NULL,
  links_opened jsonb NOT NULL DEFAULT '[]'::jsonb,
  content_reviewed_at timestamptz NULL,
  quiz_passed_at timestamptz NULL,
  driver_certified_at timestamptz NULL,
  management_verified_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  management_verified_at timestamptz NULL,
  reset_reason text NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (driver_id, module_id)
);

DROP TRIGGER IF EXISTS trg_progress_updated_at ON public.progress;
CREATE TRIGGER trg_progress_updated_at
  BEFORE UPDATE ON public.progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.system_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  resource_type text NOT NULL CHECK (resource_type IN ('mobile_app', 'web_portal', 'telephone_procedure', 'restricted_procedure', 'external_reference')),
  purpose text NOT NULL DEFAULT '',
  account_creator text NOT NULL DEFAULT '',
  ios_url text NULL,
  android_url text NULL,
  web_url text NULL,
  phone_number text NULL,
  training_video_url text NULL,
  first_login_steps text NOT NULL DEFAULT '',
  company_config text NOT NULL DEFAULT '',
  support_contact text NOT NULL DEFAULT '',
  privacy_warning text NOT NULL DEFAULT '',
  is_restricted boolean NOT NULL DEFAULT false,
  is_required boolean NOT NULL DEFAULT true,
  owner_approved boolean NOT NULL DEFAULT false,
  last_reviewed_at timestamptz NULL,
  last_link_test_at timestamptz NULL,
  last_link_test_ok boolean NULL,
  sort_order int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_system_resources_updated_at ON public.system_resources;
CREATE TRIGGER trg_system_resources_updated_at
  BEFORE UPDATE ON public.system_resources
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.handbook_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_label text NOT NULL,
  title text NOT NULL,
  effective_date date NULL,
  change_summary text NOT NULL DEFAULT '',
  content_markdown text NOT NULL DEFAULT '',
  pdf_storage_path text NULL,
  approval_state public.approval_status NOT NULL DEFAULT 'draft',
  is_current boolean NOT NULL DEFAULT false,
  acknowledgement_statement text NOT NULL DEFAULT '',
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safety_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  topic text NOT NULL,
  source_name text NOT NULL DEFAULT '',
  source_url text NULL,
  owner_name text NOT NULL DEFAULT '52 Logistics, Inc.',
  summary_markdown text NOT NULL DEFAULT '',
  full_text_markdown text NOT NULL DEFAULT '',
  media_url text NULL,
  transcript_markdown text NOT NULL DEFAULT '',
  version_label text NOT NULL DEFAULT '0.1-draft',
  review_date date NULL,
  effective_date date NULL,
  audience text NOT NULL DEFAULT 'all_drivers',
  status public.approval_status NOT NULL DEFAULT 'draft',
  is_restricted boolean NOT NULL DEFAULT false,
  requires_acknowledgement boolean NOT NULL DEFAULT true,
  acknowledgement_statement text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_safety_no_legacy_locations CHECK (
    public.assert_harrisburg_only_text(topic)
    AND public.assert_harrisburg_only_text(summary_markdown)
    AND public.assert_harrisburg_only_text(full_text_markdown)
  )
);

DROP TRIGGER IF EXISTS trg_safety_resources_updated_at ON public.safety_resources;
CREATE TRIGGER trg_safety_resources_updated_at
  BEFORE UPDATE ON public.safety_resources
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.safety_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  scheduled_at timestamptz NULL,
  audience text NOT NULL DEFAULT 'all_drivers',
  delivery_mode text NOT NULL DEFAULT 'in_person' CHECK (delivery_mode IN ('in_person', 'remote_review', 'hybrid')),
  agenda text NOT NULL DEFAULT '',
  materials_url text NULL,
  materials_markdown text NOT NULL DEFAULT '',
  attendance_method text NOT NULL DEFAULT 'manager_roster',
  acknowledgement_statement text NOT NULL DEFAULT '',
  due_date timestamptz NULL,
  owner_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  status public.approval_status NOT NULL DEFAULT 'draft',
  requires_quiz boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_safety_meetings_updated_at ON public.safety_meetings;
CREATE TRIGGER trg_safety_meetings_updated_at
  BEFORE UPDATE ON public.safety_meetings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.meeting_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.safety_meetings(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  state public.meeting_driver_state NOT NULL DEFAULT 'assigned',
  viewed_at timestamptz NULL,
  attended_at timestamptz NULL,
  attended_marked_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_at timestamptz NULL,
  excused_reason text NULL,
  reminder_sent_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meeting_id, driver_id)
);

DROP TRIGGER IF EXISTS trg_meeting_attendance_updated_at ON public.meeting_attendance;
CREATE TRIGGER trg_meeting_attendance_updated_at
  BEFORE UPDATE ON public.meeting_attendance
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category public.announcement_category NOT NULL DEFAULT 'company',
  priority public.announcement_priority NOT NULL DEFAULT 'normal',
  audience text NOT NULL DEFAULT 'all_drivers',
  source_attribution text NOT NULL DEFAULT '52 Logistics, Inc.',
  source_date date NULL,
  summary text NOT NULL DEFAULT '',
  content_markdown text NOT NULL DEFAULT '',
  attachment_path text NULL,
  requires_acknowledgement boolean NOT NULL DEFAULT false,
  acknowledgement_statement text NOT NULL DEFAULT '',
  deadline_at timestamptz NULL,
  publish_at timestamptz NULL,
  expire_at timestamptz NULL,
  version int NOT NULL DEFAULT 1,
  status public.approval_status NOT NULL DEFAULT 'draft',
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_announcements_no_legacy_locations CHECK (
    public.assert_harrisburg_only_text(title)
    AND public.assert_harrisburg_only_text(summary)
    AND public.assert_harrisburg_only_text(content_markdown)
  )
);

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Immutable Acknowledgements (append-only)
CREATE TABLE IF NOT EXISTS public.acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  object_type text NOT NULL CHECK (object_type IN ('module_version', 'handbook_version', 'safety_resource', 'safety_meeting', 'announcement', 'gate_access')),
  object_id uuid NOT NULL,
  object_version text NOT NULL DEFAULT '1',
  exact_statement text NOT NULL,
  signature_name text NOT NULL,
  signature_data text NULL,
  source_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'recorded',
  signed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_acknowledgements_user ON public.acknowledgements(user_id, object_type, object_id);

DROP TRIGGER IF EXISTS trg_acknowledgements_immutable ON public.acknowledgements;
CREATE TRIGGER trg_acknowledgements_immutable
  BEFORE UPDATE OR DELETE ON public.acknowledgements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation_append_only();

-- Foreign keys from quizzes back to safety_resources / safety_meetings
DO $$ BEGIN
  ALTER TABLE public.quizzes
    ADD CONSTRAINT fk_quizzes_safety_resource
    FOREIGN KEY (safety_resource_id) REFERENCES public.safety_resources(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.quizzes
    ADD CONSTRAINT fk_quizzes_safety_meeting
    FOREIGN KEY (safety_meeting_id) REFERENCES public.safety_meetings(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
