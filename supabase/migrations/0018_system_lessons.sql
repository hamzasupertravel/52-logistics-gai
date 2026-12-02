-- 0018_system_lessons.sql
-- SRS v4.5 §13.2 and Appendix B: one guided lesson per system, with completion evidence,
-- practical verification, due/renewal dates and versioning. Safe to re-run.
-- No credentials, codes, ELD data, inspection details or license images are stored anywhere here.

CREATE TABLE IF NOT EXISTS public.system_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  system_resource_id uuid NOT NULL UNIQUE REFERENCES public.system_resources(id) ON DELETE CASCADE,
  version_number int NOT NULL DEFAULT 1,

  -- "Before you download/access"
  audience text NOT NULL DEFAULT '',
  device_requirements text NOT NULL DEFAULT '',
  estimated_minutes int NULL CHECK (estimated_minutes IS NULL OR estimated_minutes > 0),
  prerequisites text NOT NULL DEFAULT '',
  help_contact text NOT NULL DEFAULT '',
  privacy_notice text NOT NULL DEFAULT '',

  -- Lesson body
  written_steps_markdown text NOT NULL DEFAULT '',
  visual_walkthrough_url text NULL,
  visual_transcript_markdown text NOT NULL DEFAULT '',
  troubleshooting_markdown text NOT NULL DEFAULT '',
  -- "Before you operate"
  before_operate_markdown text NOT NULL DEFAULT '',
  parked_use_warning text NOT NULL DEFAULT 'Do not use a phone, tablet or this portal while operating equipment. Complete this lesson only while parked or at a safe stop.',

  -- Source governance (Appendix B.1)
  source_label text NOT NULL DEFAULT 'official_provider_instruction'
    CHECK (source_label IN ('official_provider_instruction', 'company_requirement', 'restricted_fedex_terminal', 'troubleshooting_escalation')),
  source_title text NOT NULL DEFAULT '',
  source_url text NULL,
  source_publisher text NOT NULL DEFAULT '',
  source_checked_at date NULL,
  company_policy_overlay text NOT NULL DEFAULT '',
  owner_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  backup_owner_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  effective_date date NULL,
  change_summary text NOT NULL DEFAULT '',

  -- Completion rules
  completion_evidence text NOT NULL DEFAULT 'quiz'
    CHECK (completion_evidence IN ('quiz', 'quiz_and_practical', 'practical_only', 'acknowledgement_and_practical', 'vendor_evidence', 'checklist_only')),
  passing_score int NOT NULL DEFAULT 80 CHECK (passing_score BETWEEN 1 AND 100),
  max_attempts int NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  due_days int NULL CHECK (due_days IS NULL OR due_days > 0),
  renewal_days int NULL CHECK (renewal_days IS NULL OR renewal_days > 0),

  is_restricted boolean NOT NULL DEFAULT false,
  terminal_ids uuid[] NOT NULL DEFAULT '{}',
  approval_state public.approval_status NOT NULL DEFAULT 'draft',
  approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_system_lessons_updated_at ON public.system_lessons;
CREATE TRIGGER trg_system_lessons_updated_at
  BEFORE UPDATE ON public.system_lessons
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Knowledge check questions reuse the existing quizzes table (correct answers stay server-side).
ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS system_lesson_id uuid NULL REFERENCES public.system_lessons(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS public.system_lesson_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  system_lesson_id uuid NOT NULL REFERENCES public.system_lessons(id) ON DELETE CASCADE,
  lesson_version int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'in_progress', 'passed', 'failed', 'awaiting_practical', 'complete', 'expired')),
  started_at timestamptz NULL,
  links_opened jsonb NOT NULL DEFAULT '[]'::jsonb,           -- logged only; never counts as completion
  content_reviewed_at timestamptz NULL,
  driver_confirmed_access_at timestamptz NULL,               -- "I installed / can access this system"
  quiz_attempts_used int NOT NULL DEFAULT 0,
  quiz_passed_at timestamptz NULL,
  vendor_evidence_confirmed_at timestamptz NULL,
  practical_verified_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  practical_verified_at timestamptz NULL,
  practical_notes text NOT NULL DEFAULT '',
  completed_at timestamptz NULL,
  due_at timestamptz NULL,
  expires_at timestamptz NULL,
  reset_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (driver_id, system_lesson_id, lesson_version)       -- a new version creates a new assignment; old rows stay reportable
);

CREATE INDEX IF NOT EXISTS idx_system_lesson_progress_status ON public.system_lesson_progress (status);
CREATE INDEX IF NOT EXISTS idx_system_lesson_progress_driver ON public.system_lesson_progress (driver_id);

DROP TRIGGER IF EXISTS trg_system_lesson_progress_updated_at ON public.system_lesson_progress;
CREATE TRIGGER trg_system_lesson_progress_updated_at
  BEFORE UPDATE ON public.system_lesson_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Server-only tables: drivers read and write through the app (service key). Staff may read directly.
ALTER TABLE public.system_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_lesson_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS system_lessons_staff_read ON public.system_lessons;
CREATE POLICY system_lessons_staff_read ON public.system_lessons
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'));

DROP POLICY IF EXISTS system_lesson_progress_staff_read ON public.system_lesson_progress;
CREATE POLICY system_lesson_progress_staff_read ON public.system_lesson_progress
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('admin', 'recruiter'));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.system_lessons, public.system_lesson_progress FROM authenticated, anon;
REVOKE SELECT ON public.system_lessons, public.system_lesson_progress FROM anon;
GRANT SELECT ON public.system_lessons, public.system_lesson_progress TO authenticated;
GRANT ALL ON public.system_lessons, public.system_lesson_progress TO service_role;
