-- 0013_application_statuses_v45.sql
-- SRS v4.5 §9: 14 application statuses. Adds the 4 missing ones; existing values are kept
-- (relabelled in the app). Safe to re-run.
--   existing -> SRS label
--   new -> Application Submitted | ready_for_review -> Recruiter Review
--   ready_to_invite_fadv -> Qualified for First Advantage | fadv_invitation_sent -> First Advantage Initiated
--   candidate_completing_fadv -> First Advantage In Progress
--   screening_complete_management_review -> First Advantage Completed / FedEx Approval Confirmed
--   hired -> Hired / Driver Onboarding | incomplete -> Incomplete Application
--   rejected -> Does Not Meet Qualifications | archived -> Archived
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'ready_for_hiring';
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'additional_info_required';
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'fadv_not_cleared';
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'withdrawn';

-- Decision statuses require authorized management. Compared as text so the new enum values
-- are not used inside the same transaction that creates them.
-- Runs as the caller; service key / SQL editor (no logged-in user) is allowed, as in 0012.
CREATE OR REPLACE FUNCTION public.enforce_application_status_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status::text IN ('ready_for_hiring', 'hired', 'rejected', 'fadv_not_cleared')
     AND auth.uid() IS NOT NULL
     AND NOT public.is_authorized_management() THEN
    RAISE EXCEPTION 'Only authorized management may record this hiring decision.';
  END IF;
  RETURN NEW;
END;
$$;
