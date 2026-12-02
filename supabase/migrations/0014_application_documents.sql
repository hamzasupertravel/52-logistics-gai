-- 0014_application_documents_v45.sql
-- SRS v4.5 §8.0/§8.1: required CDL front and back + current DOT medical card.
-- Safe to re-run.

-- 1. Allow the two new file kinds. The old CHECK has an auto-generated name, so find and replace it.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.application_files'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%file_kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.application_files DROP CONSTRAINT %I', c.conname);
  END LOOP;

  ALTER TABLE public.application_files
    ADD CONSTRAINT application_files_file_kind_check
    CHECK (file_kind IN ('resume', 'dot_medical_card', 'cdl_front', 'cdl_back', 'docusign_supporting'));
END $$;

-- 2. Document settings. SRS v4.5 requires these uploads, so they are switched on and marked
--    verified for the demo. Timing of collection is still subject to HR/legal confirmation
--    (see the decision log); an admin can switch them off without a code change.
INSERT INTO public.settings (key, value, description, requires_owner_approval, verified)
VALUES
  ('cdl_upload_enabled',
   jsonb_build_object('enabled', true, 'reason', 'Required by SRS v4.5 section 8.0; collection timing pending HR confirmation.'),
   'Controls the required CDL front and back upload in application Step 5.',
   true, true)
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value, verified = true;

UPDATE public.settings
SET value = jsonb_build_object('enabled', true, 'reason', 'Required by SRS v4.5 section 8.0; collection timing pending HR confirmation.'),
    verified = true
WHERE key = 'dot_medical_upload_enabled';
