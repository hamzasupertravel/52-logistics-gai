-- 0009_grants_and_service_role_fix.sql
-- Re-runnable patch for existing databases:
-- 1) Grants PostgreSQL schema/table/sequence/function permissions to PostgREST roles (strictly gated by RLS).
-- 2) Updates SECURITY DEFINER trigger checks to recognize PostgreSQL `service_role` (`sb_secret_` API keys).

CREATE OR REPLACE FUNCTION public.protect_profile_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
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

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles,
  public.user_invitations,
  public.settings,
  public.pages,
  public.content_blocks,
  public.social_links,
  public.jobs,
  public.applications,
  public.application_files,
  public.application_notes,
  public.fadv_handoffs,
  public.docusign_tracking,
  public.drivers,
  public.modules,
  public.module_versions,
  public.quizzes,
  public.assignments,
  public.progress,
  public.system_resources,
  public.handbook_versions,
  public.safety_resources,
  public.safety_meetings,
  public.meeting_attendance,
  public.announcements,
  public.media_assets,
  public.email_templates
TO authenticated;

GRANT SELECT ON
  public.role_permissions,
  public.application_submissions,
  public.voluntary_demographics,
  public.quiz_attempts,
  public.notification_log
TO authenticated;

GRANT SELECT, INSERT ON
  public.audit_log,
  public.status_history,
  public.acknowledgements
TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.is_active_account(),
  public.current_user_role(),
  public.is_authorized_management(),
  public.is_aal2(),
  public.assert_harrisburg_only_text(text)
TO anon, authenticated;

GRANT SELECT ON
  public.settings,
  public.pages,
  public.content_blocks,
  public.social_links,
  public.jobs,
  public.modules,
  public.system_resources,
  public.safety_resources,
  public.media_assets
TO anon;
