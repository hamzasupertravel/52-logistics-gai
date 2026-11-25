-- 0002_core_auth_profiles_settings.sql
-- Profiles, RBAC permissions, invitation tokens, settings, CMS pages/blocks, social links, rate limits, and audit log.

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL DEFAULT '',
  preferred_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  role public.app_role NOT NULL DEFAULT 'driver',
  account_status public.account_status NOT NULL DEFAULT 'invited',
  authorized_management boolean NOT NULL DEFAULT false,
  expires_at timestamptz NULL,
  mfa_enrolled boolean NOT NULL DEFAULT false,
  last_login_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role_status ON public.profiles(role, account_status);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent non-service-role users from altering their own role, account_status, or authorized_management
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

DROP TRIGGER IF EXISTS trg_protect_profile_privileges ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileges
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privilege_columns();

-- Sync newly created auth.users row into public.profiles safely
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role, account_status)
  VALUES (
    NEW.id,
    lower(NEW.email),
    coalesce(NEW.raw_user_meta_data->>'full_name', ''),
    'driver',
    'invited'
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Role permission catalog
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role public.app_role NOT NULL,
  permission_key text NOT NULL,
  description text NOT NULL DEFAULT '',
  PRIMARY KEY (role, permission_key)
);

-- Single-use, button-verified invitation and setup tokens (hash only)
CREATE TABLE IF NOT EXISTS public.user_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  target_role public.app_role NOT NULL DEFAULT 'driver',
  authorized_management boolean NOT NULL DEFAULT false,
  invited_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  revoked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_invitations_email ON public.user_invitations(email);

-- System settings (including owner-supplied address with verified flag, retention, staging gates)
CREATE TABLE IF NOT EXISTS public.settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text NOT NULL DEFAULT '',
  requires_owner_approval boolean NOT NULL DEFAULT true,
  verified boolean NOT NULL DEFAULT false,
  updated_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_settings_no_legacy_locations CHECK (public.assert_harrisburg_only_text(value::text))
);

DROP TRIGGER IF EXISTS trg_settings_updated_at ON public.settings;
CREATE TRIGGER trg_settings_updated_at
  BEFORE UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Public CMS pages & blocks
CREATE TABLE IF NOT EXISTS public.pages (
  slug text PRIMARY KEY,
  title text NOT NULL,
  meta_description text NOT NULL DEFAULT '',
  approval_state public.approval_status NOT NULL DEFAULT 'draft',
  legal_draft_notice boolean NOT NULL DEFAULT false,
  updated_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_pages_no_legacy_locations CHECK (
    public.assert_harrisburg_only_text(title)
    AND public.assert_harrisburg_only_text(meta_description)
  )
);

CREATE TABLE IF NOT EXISTS public.content_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_slug text NOT NULL REFERENCES public.pages(slug) ON DELETE CASCADE,
  block_key text NOT NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  approval_state public.approval_status NOT NULL DEFAULT 'draft',
  sort_order int NOT NULL DEFAULT 0,
  version int NOT NULL DEFAULT 1,
  updated_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page_slug, block_key),
  CONSTRAINT chk_blocks_no_legacy_locations CHECK (
    public.assert_harrisburg_only_text(title)
    AND public.assert_harrisburg_only_text(body)
    AND public.assert_harrisburg_only_text(metadata::text)
  )
);

-- Admin-managed social & Indeed links
CREATE TABLE IF NOT EXISTS public.social_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL,
  label text NOT NULL,
  url text NOT NULL,
  accessible_label text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  owner_approved boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  last_checked_at timestamptz NULL,
  last_check_status text NULL,
  updated_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_social_url_scheme CHECK (url ~* '^https://')
);

-- Postgres-backed rate limits (safe for serverless)
CREATE TABLE IF NOT EXISTS public.rate_limits (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  attempt_count int NOT NULL DEFAULT 1
);

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key text,
  p_max int,
  p_window_seconds int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_count int;
BEGIN
  INSERT INTO public.rate_limits (bucket_key, window_start, attempt_count)
  VALUES (p_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
    SET attempt_count = CASE
      WHEN public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now THEN 1
      ELSE public.rate_limits.attempt_count + 1
    END,
    window_start = CASE
      WHEN public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now THEN v_now
      ELSE public.rate_limits.window_start
    END
  RETURNING attempt_count INTO v_count;

  RETURN v_count <= p_max;
END;
$$;

-- Append-only Audit Log
CREATE TABLE IF NOT EXISTS public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text NULL,
  actor_role public.app_role NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NULL,
  reason text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON public.audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON public.audit_log(entity_type, entity_id);

DROP TRIGGER IF EXISTS trg_audit_log_append_only ON public.audit_log;
CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation_append_only();

-- Security helper functions for RLS (rely on active profile + non-expired temp_developer)
CREATE OR REPLACE FUNCTION public.is_active_account()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status = 'active'
      AND (p.expires_at IS NULL OR p.expires_at > now())
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT p.role
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.account_status = 'active'
        AND (p.expires_at IS NULL OR p.expires_at > now())
    ),
    'public'::public.app_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_authorized_management()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status = 'active'
      AND (p.expires_at IS NULL OR p.expires_at > now())
      AND (p.role = 'admin' OR p.authorized_management = true)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_aal2()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(auth.jwt()->>'aal', 'aal1') = 'aal2';
$$;
