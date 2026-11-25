-- 0006_rls_policies.sql
-- Enable Row Level Security on EVERY table and enforce strict role + AAL2 + active account isolation.

DO $$
DECLARE
  t text;
  all_tables text[] := ARRAY[
    'profiles', 'role_permissions', 'user_invitations', 'settings', 'pages',
    'content_blocks', 'social_links', 'rate_limits', 'audit_log', 'jobs',
    'applications', 'application_submissions', 'resume_tokens', 'application_files',
    'application_notes', 'status_history', 'fadv_handoffs', 'docusign_tracking',
    'voluntary_demographics', 'drivers', 'modules', 'module_versions', 'quizzes',
    'quiz_attempts', 'assignments', 'progress', 'system_resources', 'handbook_versions',
    'safety_resources', 'safety_meetings', 'meeting_attendance', 'announcements',
    'acknowledgements', 'media_assets', 'email_templates', 'notification_log'
  ];
BEGIN
  FOREACH t IN ARRAY all_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
  END LOOP;
END $$;

-- 1. PROFILES
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR (public.current_user_role() IN ('admin', 'recruiter', 'content_manager') AND public.is_active_account())
  );

DROP POLICY IF EXISTS profiles_update_own_safe ON public.profiles;
CREATE POLICY profiles_update_own_safe ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() AND public.is_active_account())
  WITH CHECK (id = auth.uid() AND public.is_active_account());

DROP POLICY IF EXISTS profiles_admin_all ON public.profiles;
CREATE POLICY profiles_admin_all ON public.profiles
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2())
  WITH CHECK (public.current_user_role() = 'admin' AND public.is_aal2());

-- 2. ROLE PERMISSIONS
DROP POLICY IF EXISTS role_permissions_read_staff ON public.role_permissions;
CREATE POLICY role_permissions_read_staff ON public.role_permissions
  FOR SELECT TO authenticated
  USING (public.is_active_account());

-- 3. USER INVITATIONS (Admin only + server secret key)
DROP POLICY IF EXISTS user_invitations_admin ON public.user_invitations;
CREATE POLICY user_invitations_admin ON public.user_invitations
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2())
  WITH CHECK (public.current_user_role() = 'admin' AND public.is_aal2());

-- 4. SETTINGS
DROP POLICY IF EXISTS settings_public_safe_read ON public.settings;
CREATE POLICY settings_public_safe_read ON public.settings
  FOR SELECT TO anon, authenticated
  USING (
    key IN ('company_address', 'brand_qualifier', 'contact_emails', 'staging_banner', 'voluntary_demographics_enabled', 'dot_medical_upload_enabled')
    OR (public.current_user_role() IN ('admin', 'content_manager', 'recruiter'))
  );

DROP POLICY IF EXISTS settings_admin_write ON public.settings;
CREATE POLICY settings_admin_write ON public.settings
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2())
  WITH CHECK (public.current_user_role() = 'admin' AND public.is_aal2());

-- 5. PAGES & CONTENT BLOCKS
DROP POLICY IF EXISTS pages_public_read ON public.pages;
CREATE POLICY pages_public_read ON public.pages
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS pages_staff_write ON public.pages;
CREATE POLICY pages_staff_write ON public.pages
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

DROP POLICY IF EXISTS content_blocks_public_read ON public.content_blocks;
CREATE POLICY content_blocks_public_read ON public.content_blocks
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS content_blocks_staff_write ON public.content_blocks;
CREATE POLICY content_blocks_staff_write ON public.content_blocks
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- 6. SOCIAL LINKS (Only owner-approved active links are public)
DROP POLICY IF EXISTS social_links_public_read ON public.social_links;
CREATE POLICY social_links_public_read ON public.social_links
  FOR SELECT TO anon, authenticated
  USING (
    (is_active = true AND owner_approved = true)
    OR public.current_user_role() IN ('admin', 'content_manager')
  );

DROP POLICY IF EXISTS social_links_admin_write ON public.social_links;
CREATE POLICY social_links_admin_write ON public.social_links
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- 7. AUDIT LOG (Admin read; insert via authenticated or service role; no update/delete)
DROP POLICY IF EXISTS audit_log_admin_read ON public.audit_log;
CREATE POLICY audit_log_admin_read ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2());

DROP POLICY IF EXISTS audit_log_staff_insert ON public.audit_log;
CREATE POLICY audit_log_staff_insert ON public.audit_log
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_account());

-- 8. JOBS (Published jobs are public; management edits require admin/content_manager)
DROP POLICY IF EXISTS jobs_public_read ON public.jobs;
CREATE POLICY jobs_public_read ON public.jobs
  FOR SELECT TO anon, authenticated
  USING (
    status = 'published'
    OR public.current_user_role() IN ('admin', 'content_manager', 'recruiter')
  );

DROP POLICY IF EXISTS jobs_manage_write ON public.jobs;
CREATE POLICY jobs_manage_write ON public.jobs
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- 9. RECRUITING TABLES (NEVER directly readable/writable by anon, driver, or content_manager!)
-- Applicants go through verified server handlers using SUPABASE_SECRET_KEY.
DROP POLICY IF EXISTS applications_recruiter_admin ON public.applications;
CREATE POLICY applications_recruiter_admin ON public.applications
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2())
  WITH CHECK (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS submissions_recruiter_admin_read ON public.application_submissions;
CREATE POLICY submissions_recruiter_admin_read ON public.application_submissions
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS application_files_recruiter_admin ON public.application_files;
CREATE POLICY application_files_recruiter_admin ON public.application_files
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2())
  WITH CHECK (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS application_notes_recruiter_admin ON public.application_notes;
CREATE POLICY application_notes_recruiter_admin ON public.application_notes
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2())
  WITH CHECK (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS status_history_recruiter_admin ON public.status_history;
CREATE POLICY status_history_recruiter_admin ON public.status_history
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS status_history_recruiter_admin_insert ON public.status_history;
CREATE POLICY status_history_recruiter_admin_insert ON public.status_history
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS fadv_handoffs_recruiter_admin ON public.fadv_handoffs;
CREATE POLICY fadv_handoffs_recruiter_admin ON public.fadv_handoffs
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2())
  WITH CHECK (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

DROP POLICY IF EXISTS docusign_tracking_recruiter_admin ON public.docusign_tracking;
CREATE POLICY docusign_tracking_recruiter_admin ON public.docusign_tracking
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2())
  WITH CHECK (public.current_user_role() IN ('recruiter', 'admin') AND public.is_aal2());

-- Voluntary demographics: ADMIN ONLY (never visible to recruiters!)
DROP POLICY IF EXISTS voluntary_demographics_admin_only ON public.voluntary_demographics;
CREATE POLICY voluntary_demographics_admin_only ON public.voluntary_demographics
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2());

-- 10. DRIVERS & PORTAL RESOURCES
DROP POLICY IF EXISTS drivers_own_or_admin ON public.drivers;
CREATE POLICY drivers_own_or_admin ON public.drivers
  FOR SELECT TO authenticated
  USING (
    (id = auth.uid() AND public.is_active_account())
    OR (public.current_user_role() IN ('admin', 'content_manager') AND public.is_active_account())
  );

DROP POLICY IF EXISTS drivers_admin_write ON public.drivers;
CREATE POLICY drivers_admin_write ON public.drivers
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2())
  WITH CHECK (public.current_user_role() = 'admin' AND public.is_aal2());

-- Modules & versions: titles/objectives visible in preview, full restricted content only to active drivers/staff
DROP POLICY IF EXISTS modules_read ON public.modules;
CREATE POLICY modules_read ON public.modules
  FOR SELECT TO anon, authenticated
  USING (
    (is_restricted = false)
    OR (public.is_active_account() AND public.current_user_role() IN ('driver', 'content_manager', 'admin'))
  );

DROP POLICY IF EXISTS modules_admin_write ON public.modules;
CREATE POLICY modules_admin_write ON public.modules
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

DROP POLICY IF EXISTS module_versions_portal_read ON public.module_versions;
CREATE POLICY module_versions_portal_read ON public.module_versions
  FOR SELECT TO authenticated
  USING (
    public.is_active_account()
    AND public.current_user_role() IN ('driver', 'content_manager', 'admin')
  );

DROP POLICY IF EXISTS module_versions_admin_write ON public.module_versions;
CREATE POLICY module_versions_admin_write ON public.module_versions
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- Quizzes: ONLY admin/content_manager can read quiz answer keys directly! Drivers submit answers to server endpoint.
DROP POLICY IF EXISTS quizzes_staff_only ON public.quizzes;
CREATE POLICY quizzes_staff_only ON public.quizzes
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

DROP POLICY IF EXISTS quiz_attempts_own_or_admin ON public.quiz_attempts;
CREATE POLICY quiz_attempts_own_or_admin ON public.quiz_attempts
  FOR SELECT TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.current_user_role() IN ('admin', 'content_manager')
  );

DROP POLICY IF EXISTS assignments_own_or_admin ON public.assignments;
CREATE POLICY assignments_own_or_admin ON public.assignments
  FOR SELECT TO authenticated
  USING (
    (driver_id = auth.uid() AND public.is_active_account())
    OR public.current_user_role() IN ('admin', 'content_manager')
  );

DROP POLICY IF EXISTS assignments_admin_write ON public.assignments;
CREATE POLICY assignments_admin_write ON public.assignments
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

DROP POLICY IF EXISTS progress_own_or_admin ON public.progress;
CREATE POLICY progress_own_or_admin ON public.progress
  FOR SELECT TO authenticated
  USING (
    (driver_id = auth.uid() AND public.is_active_account())
    OR public.current_user_role() IN ('admin', 'content_manager')
  );

DROP POLICY IF EXISTS progress_admin_write ON public.progress;
CREATE POLICY progress_admin_write ON public.progress
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager') OR public.is_authorized_management())
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager') OR public.is_authorized_management());

-- System resources: non-restricted names visible in public preview; restricted AVR/gate instructions require active portal/staff
DROP POLICY IF EXISTS system_resources_read ON public.system_resources;
CREATE POLICY system_resources_read ON public.system_resources
  FOR SELECT TO anon, authenticated
  USING (
    (is_restricted = false AND owner_approved = true)
    OR (public.is_active_account() AND public.current_user_role() IN ('driver', 'content_manager', 'admin'))
  );

DROP POLICY IF EXISTS system_resources_write ON public.system_resources;
CREATE POLICY system_resources_write ON public.system_resources
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- Handbook versions: authenticated active drivers & staff only
DROP POLICY IF EXISTS handbook_read ON public.handbook_versions;
CREATE POLICY handbook_read ON public.handbook_versions
  FOR SELECT TO authenticated
  USING (public.is_active_account() AND public.current_user_role() IN ('driver', 'content_manager', 'admin'));

DROP POLICY IF EXISTS handbook_write ON public.handbook_versions;
CREATE POLICY handbook_write ON public.handbook_versions
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- Safety resources: non-restricted topic summaries visible in public preview; full/restricted content only to active drivers & staff
DROP POLICY IF EXISTS safety_resources_read ON public.safety_resources;
CREATE POLICY safety_resources_read ON public.safety_resources
  FOR SELECT TO anon, authenticated
  USING (
    (is_restricted = false)
    OR (public.is_active_account() AND public.current_user_role() IN ('driver', 'content_manager', 'admin'))
  );

DROP POLICY IF EXISTS safety_resources_write ON public.safety_resources;
CREATE POLICY safety_resources_write ON public.safety_resources
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- Safety meetings & attendance
DROP POLICY IF EXISTS safety_meetings_read ON public.safety_meetings;
CREATE POLICY safety_meetings_read ON public.safety_meetings
  FOR SELECT TO authenticated
  USING (public.is_active_account() AND public.current_user_role() IN ('driver', 'content_manager', 'admin'));

DROP POLICY IF EXISTS safety_meetings_write ON public.safety_meetings;
CREATE POLICY safety_meetings_write ON public.safety_meetings
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager') OR public.is_authorized_management())
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager') OR public.is_authorized_management());

DROP POLICY IF EXISTS meeting_attendance_read ON public.meeting_attendance;
CREATE POLICY meeting_attendance_read ON public.meeting_attendance
  FOR SELECT TO authenticated
  USING (
    (driver_id = auth.uid() AND public.is_active_account())
    OR public.current_user_role() IN ('admin', 'content_manager')
    OR public.is_authorized_management()
  );

DROP POLICY IF EXISTS meeting_attendance_write ON public.meeting_attendance;
CREATE POLICY meeting_attendance_write ON public.meeting_attendance
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager') OR public.is_authorized_management())
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager') OR public.is_authorized_management());

-- Announcements
DROP POLICY IF EXISTS announcements_read ON public.announcements;
CREATE POLICY announcements_read ON public.announcements
  FOR SELECT TO authenticated
  USING (public.is_active_account() AND public.current_user_role() IN ('driver', 'content_manager', 'admin'));

DROP POLICY IF EXISTS announcements_write ON public.announcements;
CREATE POLICY announcements_write ON public.announcements
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- Acknowledgements (driver sees own; admin/content_manager/authorized_management see all; insert via server/driver own)
DROP POLICY IF EXISTS acknowledgements_read ON public.acknowledgements;
CREATE POLICY acknowledgements_read ON public.acknowledgements
  FOR SELECT TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.current_user_role() IN ('admin', 'content_manager')
    OR public.is_authorized_management()
  );

DROP POLICY IF EXISTS acknowledgements_insert ON public.acknowledgements;
CREATE POLICY acknowledgements_insert ON public.acknowledgements
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active_account());

-- Media assets (only approved public assets readable by anon; all readable/writable by admin/content_manager)
DROP POLICY IF EXISTS media_assets_read ON public.media_assets;
CREATE POLICY media_assets_read ON public.media_assets
  FOR SELECT TO anon, authenticated
  USING (
    approval_state = 'approved'
    OR public.current_user_role() IN ('admin', 'content_manager')
  );

DROP POLICY IF EXISTS media_assets_write ON public.media_assets;
CREATE POLICY media_assets_write ON public.media_assets
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('admin', 'content_manager'))
  WITH CHECK (public.current_user_role() IN ('admin', 'content_manager'));

-- Email templates & notification log (Admin only)
DROP POLICY IF EXISTS email_templates_admin ON public.email_templates;
CREATE POLICY email_templates_admin ON public.email_templates
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin' AND public.is_aal2())
  WITH CHECK (public.current_user_role() = 'admin' AND public.is_aal2());

DROP POLICY IF EXISTS notification_log_admin ON public.notification_log;
CREATE POLICY notification_log_admin ON public.notification_log
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('admin', 'recruiter') AND public.is_aal2());

-- STORAGE POLICIES (Private buckets protected by role + active account)
DROP POLICY IF EXISTS storage_applicant_files_staff_read ON storage.objects;
CREATE POLICY storage_applicant_files_staff_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'applicant-files'
    AND public.current_user_role() IN ('recruiter', 'admin')
    AND public.is_aal2()
  );

DROP POLICY IF EXISTS storage_portal_docs_read ON storage.objects;
CREATE POLICY storage_portal_docs_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'portal-documents'
    AND public.is_active_account()
    AND public.current_user_role() IN ('driver', 'content_manager', 'admin')
  );

DROP POLICY IF EXISTS storage_media_originals_admin ON storage.objects;
CREATE POLICY storage_media_originals_admin ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'media-originals'
    AND public.current_user_role() IN ('admin', 'content_manager')
  )
  WITH CHECK (
    bucket_id = 'media-originals'
    AND public.current_user_role() IN ('admin', 'content_manager')
  );

DROP POLICY IF EXISTS storage_media_approved_public_read ON storage.objects;
CREATE POLICY storage_media_approved_public_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'media-approved');

-- 11. LEAST-PRIVILEGE SCHEMA / TABLE / SEQUENCE / FUNCTION GRANTS
-- PostgreSQL evaluates table GRANTs before RLS policies; ensure PostgREST roles have scoped access.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Authenticated users remain strictly governed by the RLS policies above;
-- rate_limits and resume_tokens stay server-only (no direct authenticated/anon access).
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

-- Anon role: strictly limited to SELECT on public-read tables enforced by RLS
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
