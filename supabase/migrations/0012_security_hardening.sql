-- 0012_security_hardening.sql
-- Closes findings 1-5 and 8, and the direct table writes in 7. Finding 6 is deferred. Safe to re-run.
-- Why: every legitimate write in the app goes through server routes that use the
-- service key, so the browser-facing "authenticated" role never needs to write.

-- 1 + 5. Privilege / status triggers.
-- Bug: inside a SECURITY DEFINER function current_user is the function owner
-- (postgres), so the old "current_user IN (...)" check was always true and the
-- trigger never blocked anyone. Fix: run as the caller (SECURITY INVOKER) and
-- trust only "no logged-in user" (service key or SQL editor => auth.uid() IS NULL).
CREATE OR REPLACE FUNCTION public.protect_profile_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.account_status IS DISTINCT FROM OLD.account_status
     OR NEW.authorized_management IS DISTINCT FROM OLD.authorized_management
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'Privilege columns on profiles can only be modified by an administrator.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_application_status_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status IN ('hired', 'rejected')
     AND auth.uid() IS NOT NULL
     AND NOT public.is_authorized_management() THEN
    RAISE EXCEPTION 'Only authorized management may record a Hired or Rejected hiring decision.';
  END IF;
  RETURN NEW;
END;
$$;

-- 2 + 3. Forged acknowledgements and audit entries: no direct inserts from browsers.
DROP POLICY IF EXISTS acknowledgements_insert ON public.acknowledgements;
DROP POLICY IF EXISTS audit_log_staff_insert ON public.audit_log;
DROP POLICY IF EXISTS status_history_recruiter_admin_insert ON public.status_history;
REVOKE INSERT, UPDATE, DELETE ON public.acknowledgements, public.audit_log, public.status_history FROM authenticated;

-- 4. Handbook PDFs: drivers must download through the server route that checks the
-- acknowledgement. Staff keep direct read.
DROP POLICY IF EXISTS storage_portal_docs_read ON storage.objects;
CREATE POLICY storage_portal_docs_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'portal-documents'
    AND public.is_active_account()
    AND public.current_user_role() IN ('content_manager', 'admin')
  );

-- 6. Draft content visibility: deferred. Limiting pages/content_blocks to approved rows
-- would stop draft text edits from appearing on the staging site. Fix with an app change.

-- 7 + 8. Wide staff writes without MFA, and recruiters able to delete:
-- remove direct write access for the browser-facing role on every table.
-- (service_role keeps full access; the app writes only through server routes.)
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated, anon', t);
  END LOOP;
END $$;

-- Future tables must not hand out write access by default.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE INSERT, UPDATE, DELETE ON TABLES FROM authenticated, anon;

-- Extra: the rate-limit function is only called by the server. Stop browsers calling it
-- (otherwise anyone could use up another person's login attempts).
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;
