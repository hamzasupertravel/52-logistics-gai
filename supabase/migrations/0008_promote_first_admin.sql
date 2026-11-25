-- 0008_promote_first_admin.sql
-- ONE-TIME BOOTSTRAP SNIPPET:
-- Step 1: Create your first administrator account in Supabase Dashboard -> Authentication -> Users -> Add user
--         (remember: public sign-ups must be disabled in Supabase Auth settings).
-- Step 2: Replace 'owner@52logisticsinc.com' below with that user's exact email and run this snippet once
--         in the Supabase SQL Editor.
-- Step 3: Sign in at /auth — you will be guided to /auth/mfa to enroll TOTP MFA (required for admin/recruiter).

UPDATE public.profiles
SET
  role = 'admin',
  account_status = 'active',
  authorized_management = true,
  full_name = CASE WHEN full_name = '' THEN 'Primary Administrator' ELSE full_name END
WHERE lower(email) = lower('blacklinkage@gmail.com');

INSERT INTO public.audit_log (actor_email, actor_role, action, entity_type, entity_id, reason, metadata)
SELECT
  email,
  'admin'::public.app_role,
  'bootstrap_first_admin',
  'profiles',
  id::text,
  'Initial administrator promotion via 0008_promote_first_admin.sql',
  jsonb_build_object('authorized_management', true)
FROM public.profiles
WHERE lower(email) = lower('blacklinkage@gmail.com');
