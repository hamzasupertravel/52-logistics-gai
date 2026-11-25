-- 0001_enums_and_helpers.sql
-- 52 Logistics, Inc. — Ordered, re-runnable baseline enums, triggers, and security helpers.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM (
    'public',
    'applicant',
    'recruiter',
    'driver',
    'content_manager',
    'admin',
    'temp_developer'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.account_status AS ENUM (
    'invited',
    'active',
    'inactive_disabled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.job_status AS ENUM (
    'draft',
    'pending_approval',
    'published',
    'paused',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.application_status AS ENUM (
    'new',
    'incomplete',
    'ready_for_review',
    'ready_to_invite_fadv',
    'fadv_invitation_sent',
    'candidate_completing_fadv',
    'screening_complete_management_review',
    'hired',
    'rejected',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.approval_status AS ENUM (
    'draft',
    'under_review',
    'approved',
    'retired'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.meeting_driver_state AS ENUM (
    'assigned',
    'viewed',
    'attended',
    'acknowledged',
    'overdue',
    'excused',
    'not_applicable'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.announcement_category AS ENUM (
    'company',
    'safety',
    'terminal_fedex_communication',
    'operations',
    'training',
    'urgent'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.announcement_priority AS ENUM (
    'normal',
    'high',
    'critical'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.notification_status AS ENUM (
    'queued',
    'sent',
    'failed',
    'retrying',
    'suppressed_staging'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.media_approval_state AS ENUM (
    'pending',
    'hold_owner_confirmation',
    'approved',
    'rejected',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Generic updated_at timestamp trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Append-only guard for immutable legal/audit tables
CREATE OR REPLACE FUNCTION public.prevent_mutation_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; UPDATE and DELETE are prohibited.', TG_TABLE_NAME;
END;
$$;

-- Forbidden legacy location check (Metuchen & Fairless Hills must never appear)
CREATE OR REPLACE FUNCTION public.assert_harrisburg_only_text(p_text text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_text IS NULL OR (
    p_text !~* '\mmetuchen\M'
    AND p_text !~* 'fairless\s+hills'
  );
$$;
