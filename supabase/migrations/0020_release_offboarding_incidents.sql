-- 0020_release_offboarding_incidents.sql
-- SRS v4.5 §34.2 (release-to-service gate), §34.7 (offboarding checklist), §34.5 (technology/data incident),
-- plus a lessons-learned log. Safe to re-run.
-- Run in the Supabase SQL editor with "Run without RLS" (this script enables RLS itself), then verify.
-- Privacy rule: these tables store status, dates, reviewer and short non-sensitive references only.
-- No SSNs, medical details, investigation facts, credentials or FedEx data belong in any column.

-- ---------------------------------------------------------------------------
-- 1. Release-to-service gate
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.driver_release_gates (
  driver_id uuid PRIMARY KEY REFERENCES public.drivers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'not_released'
    CHECK (status IN ('not_released','released','restricted','suspended','pending_investigation')),
  release_scope text NOT NULL DEFAULT '',
  limitations text NOT NULL DEFAULT '',
  released_at timestamptz NULL,
  released_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  status_reason_category text NULL
    CHECK (status_reason_category IS NULL OR status_reason_category IN
      ('qualification','training','clearance','credential','fitness','safety','security','administrative','other')),
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  status_changed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.driver_release_gate_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  gate_key text NOT NULL
    CHECK (gate_key IN ('employment_onboarding','driver_qualification','screening_clearance',
                        'training','credentials_access','vehicle_systems')),
  verified boolean NOT NULL DEFAULT false,
  verified_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz NULL,
  evidence_reference text NOT NULL DEFAULT '' CHECK (char_length(evidence_reference) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (driver_id, gate_key)
);

CREATE INDEX IF NOT EXISTS idx_release_gate_items_driver ON public.driver_release_gate_items(driver_id);

DROP TRIGGER IF EXISTS trg_driver_release_gates_updated_at ON public.driver_release_gates;
CREATE TRIGGER trg_driver_release_gates_updated_at
  BEFORE UPDATE ON public.driver_release_gates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_driver_release_gate_items_updated_at ON public.driver_release_gate_items;
CREATE TRIGGER trg_driver_release_gate_items_updated_at
  BEFORE UPDATE ON public.driver_release_gate_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- A driver cannot be released unless: all six evidence gates are verified, a manager who is not the driver
-- records the release, and that manager is an administrator flagged authorized_management.
CREATE OR REPLACE FUNCTION public.enforce_release_gate_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_verified int;
  v_ok boolean;
BEGIN
  IF NEW.status = 'released' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'released') THEN
    IF NEW.released_by IS NULL THEN
      RAISE EXCEPTION 'A release must record the authorized manager who approved it.';
    END IF;
    IF NEW.released_by = NEW.driver_id THEN
      RAISE EXCEPTION 'A person cannot release themselves to service.';
    END IF;
    SELECT (p.role = 'admin' AND p.authorized_management AND p.account_status = 'active')
      INTO v_ok FROM public.profiles p WHERE p.id = NEW.released_by;
    IF coalesce(v_ok, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Only an active administrator marked as authorized management can release a driver.';
    END IF;
    SELECT count(*) INTO v_verified
      FROM public.driver_release_gate_items i
      WHERE i.driver_id = NEW.driver_id AND i.verified;
    IF v_verified < 6 THEN
      RAISE EXCEPTION 'All six evidence gates must be verified before release (% of 6 verified).', v_verified;
    END IF;
    IF btrim(NEW.release_scope) = '' THEN
      RAISE EXCEPTION 'A release must record its scope.';
    END IF;
    NEW.released_at := coalesce(NEW.released_at, now());
  END IF;

  IF NEW.status IN ('restricted','suspended','pending_investigation')
     AND NEW.status_reason_category IS NULL THEN
    RAISE EXCEPTION 'A reason category is required when restricting, suspending or setting pending investigation.';
  END IF;

  IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.status_changed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_driver_release_gates_rules ON public.driver_release_gates;
CREATE TRIGGER trg_driver_release_gates_rules
  BEFORE INSERT OR UPDATE ON public.driver_release_gates
  FOR EACH ROW EXECUTE FUNCTION public.enforce_release_gate_rules();

-- Evidence cannot be un-verified while the driver is released: restrict the driver first.
-- A verifier cannot verify their own gates.
CREATE OR REPLACE FUNCTION public.enforce_release_gate_item_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text;
BEGIN
  IF NEW.verified THEN
    IF NEW.verified_by IS NULL THEN
      RAISE EXCEPTION 'A verified gate must record who verified it.';
    END IF;
    IF NEW.verified_by = NEW.driver_id THEN
      RAISE EXCEPTION 'A person cannot verify their own release gates.';
    END IF;
    NEW.verified_at := coalesce(NEW.verified_at, now());
  ELSE
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
    SELECT status INTO v_status FROM public.driver_release_gates WHERE driver_id = NEW.driver_id;
    IF v_status = 'released' AND TG_OP = 'UPDATE' AND OLD.verified THEN
      RAISE EXCEPTION 'Restrict or suspend the driver before removing verified evidence.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_driver_release_gate_items_rules ON public.driver_release_gate_items;
CREATE TRIGGER trg_driver_release_gate_items_rules
  BEFORE INSERT OR UPDATE ON public.driver_release_gate_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_release_gate_item_rules();

-- ---------------------------------------------------------------------------
-- 2. Offboarding workflow
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.offboarding_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason_category text NOT NULL
    CHECK (reason_category IN ('resignation','end_of_contract','performance','safety','security','qualification','administrative','other')),
  effective_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  started_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  closed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  closed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Only one open case per person.
CREATE UNIQUE INDEX IF NOT EXISTS uq_offboarding_one_open_case
  ON public.offboarding_cases(user_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS public.offboarding_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.offboarding_cases(id) ON DELETE CASCADE,
  item_type text NOT NULL
    CHECK (item_type IN ('company_badge','third_party_credential','keys_access_devices','scanner_phone',
                         'documents','vehicle_assignment','downstream_account','other_property')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','returned','revoked','not_applicable')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  resolved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_offboarding_items_case ON public.offboarding_items(case_id);

DROP TRIGGER IF EXISTS trg_offboarding_cases_updated_at ON public.offboarding_cases;
CREATE TRIGGER trg_offboarding_cases_updated_at
  BEFORE UPDATE ON public.offboarding_cases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_offboarding_items_updated_at ON public.offboarding_items;
CREATE TRIGGER trg_offboarding_items_updated_at
  BEFORE UPDATE ON public.offboarding_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- A case cannot close while any item is open. A resolved item records who resolved it (not the subject).
CREATE OR REPLACE FUNCTION public.enforce_offboarding_case_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_open int;
BEGIN
  IF NEW.status = 'closed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'closed') THEN
    SELECT count(*) INTO v_open FROM public.offboarding_items WHERE case_id = NEW.id AND status = 'open';
    IF v_open > 0 THEN
      RAISE EXCEPTION 'Cannot close the offboarding case: % checklist item(s) are still open.', v_open;
    END IF;
    IF NEW.closed_by IS NULL THEN
      RAISE EXCEPTION 'Closing an offboarding case must record who closed it.';
    END IF;
    NEW.closed_at := coalesce(NEW.closed_at, now());
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'closed' AND NEW.status = 'open' THEN
    RAISE EXCEPTION 'A closed offboarding case cannot be reopened. Start a new case.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_offboarding_case_rules ON public.offboarding_cases;
CREATE TRIGGER trg_offboarding_case_rules
  BEFORE INSERT OR UPDATE ON public.offboarding_cases
  FOR EACH ROW EXECUTE FUNCTION public.enforce_offboarding_case_rules();

CREATE OR REPLACE FUNCTION public.enforce_offboarding_item_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_case_status text;
  v_subject uuid;
BEGIN
  SELECT status, user_id INTO v_case_status, v_subject FROM public.offboarding_cases WHERE id = NEW.case_id;
  IF v_case_status = 'closed' THEN
    RAISE EXCEPTION 'This offboarding case is closed and its checklist can no longer change.';
  END IF;
  IF NEW.status <> 'open' THEN
    IF NEW.resolved_by IS NULL THEN
      RAISE EXCEPTION 'Resolving a checklist item must record who verified it.';
    END IF;
    IF NEW.resolved_by = v_subject THEN
      RAISE EXCEPTION 'The person being offboarded cannot verify their own checklist.';
    END IF;
    NEW.resolved_at := coalesce(NEW.resolved_at, now());
  ELSE
    NEW.resolved_by := NULL;
    NEW.resolved_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_offboarding_item_rules ON public.offboarding_items;
CREATE TRIGGER trg_offboarding_item_rules
  BEFORE INSERT OR UPDATE ON public.offboarding_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_offboarding_item_rules();

-- ---------------------------------------------------------------------------
-- 3. Confidential technology/data incident report
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.data_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  discovered_at timestamptz NOT NULL,
  affected_category text NOT NULL
    CHECK (affected_category IN ('phone_or_device','motive','whip_around','myfleetai','trip_buddy_or_scanner',
                                 'portal_account','email_or_message','document_or_screenshot','other')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 1500),
  containment_action text NOT NULL DEFAULT '' CHECK (char_length(containment_action) <= 1000),
  management_notified_at timestamptz NULL,
  management_notified_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','under_review','contained','closed')),
  management_notes text NOT NULL DEFAULT '' CHECK (char_length(management_notes) <= 1500),
  closed_at timestamptz NULL,
  closed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_data_incidents_status ON public.data_incidents(status, created_at DESC);

DROP TRIGGER IF EXISTS trg_data_incidents_updated_at ON public.data_incidents;
CREATE TRIGGER trg_data_incidents_updated_at
  BEFORE UPDATE ON public.data_incidents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_incident_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'closed' THEN
    IF NEW.closed_by IS NULL THEN
      RAISE EXCEPTION 'Closing an incident must record who closed it.';
    END IF;
    NEW.closed_at := coalesce(NEW.closed_at, now());
  ELSE
    NEW.closed_at := NULL;
    NEW.closed_by := NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- The reporter's original statement is never edited after submission.
    IF NEW.description IS DISTINCT FROM OLD.description
       OR NEW.discovered_at IS DISTINCT FROM OLD.discovered_at
       OR NEW.reporter_id IS DISTINCT FROM OLD.reporter_id
       OR NEW.affected_category IS DISTINCT FROM OLD.affected_category THEN
      RAISE EXCEPTION 'The original incident report cannot be edited. Add management notes instead.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_data_incident_rules ON public.data_incidents;
CREATE TRIGGER trg_data_incident_rules
  BEFORE INSERT OR UPDATE ON public.data_incidents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_incident_rules();

-- ---------------------------------------------------------------------------
-- 4. Lessons-learned log (admin only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lessons_learned (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  category text NOT NULL DEFAULT 'process'
    CHECK (category IN ('process','security','training','content','integration','release','other')),
  what_happened text NOT NULL DEFAULT '' CHECK (char_length(what_happened) <= 2000),
  what_changed text NOT NULL DEFAULT '' CHECK (char_length(what_changed) <= 2000),
  owner_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','action_taken','closed')),
  related_incident_id uuid NULL REFERENCES public.data_incidents(id) ON DELETE SET NULL,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_lessons_learned_updated_at ON public.lessons_learned;
CREATE TRIGGER trg_lessons_learned_updated_at
  BEFORE UPDATE ON public.lessons_learned
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Security: server routes only. Browser roles get no access at all.
-- ---------------------------------------------------------------------------
ALTER TABLE public.driver_release_gates      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_release_gate_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offboarding_cases         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offboarding_items         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_incidents            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons_learned           ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.driver_release_gates, public.driver_release_gate_items,
              public.offboarding_cases, public.offboarding_items,
              public.data_incidents, public.lessons_learned
  FROM authenticated, anon;
GRANT ALL ON public.driver_release_gates, public.driver_release_gate_items,
             public.offboarding_cases, public.offboarding_items,
             public.data_incidents, public.lessons_learned
  TO service_role;

-- Verify afterwards (all six rows should show relrowsecurity = true):
-- SELECT relname, relrowsecurity FROM pg_class
--  WHERE relname IN ('driver_release_gates','driver_release_gate_items','offboarding_cases',
--                    'offboarding_items','data_incidents','lessons_learned');
