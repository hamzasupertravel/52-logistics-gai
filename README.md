# 52 Logistics, Inc. — Recruiting & Driver Operations Platform

Harrisburg Terminal 170 public recruiting website, employment application pipeline, Recruiter Workspace, authenticated Driver Portal, and Admin Console built with Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, and Supabase.

## Architecture Overview

- **Public Recruiting Site (`/`):** Home, About, Careers (`6` Harrisburg openings), Driver Resources Preview, Contact, FAQ, Legal drafts, and multi-step Employment Application (`/apply`, `/apply/resume/[token]`, `/apply/missing/[token]`).
- **Authentication (`/auth`, `/auth/setup`, `/auth/mfa`, `/auth/reset-password`):** Supabase Auth with mandatory MFA (`aal2`) for `admin`, `recruiter`, and `temp_developer` accounts, single-use hashed invitation links, and server-verified role isolation.
- **Driver Portal (`/portal/*`):** Dashboard, Profile & Emergency Contact, 6-module Driver Academy with server-graded quizzes and signature certification, Required Apps & Systems (Trip Buddy & restricted procedures gated until owner approval), versioned Driver Handbook with electronic acknowledgement receipts, 9+ Safety Center topics, Safety Meetings, Announcements, Acknowledgements ledger, and Contacts.
- **Recruiter Workspace (`/recruiter/*`):** Pipeline review, status history, missing-item request tokens, manual First Advantage and DocuSign handoff tracking, short-lived signed file downloads, and audited CSV/PDF exports (voluntary demographics excluded).
- **Admin Console (`/admin/*`):** 21 role-scoped tools covering CMS copy, openings, drivers, user invitations & expirations, Academy/Handbook/Safety/Meetings/Announcements authoring, Acknowledgements receipts, Forms & Retention controls, Operational Reports, Media Register (`sharp` SHA-256 + WebP derivative generation), Email Templates & Retry queue, Social/Indeed link checks, Organization Settings, Audit Log, and the 19-Gate Launch Checklist.

## Database Migrations (`supabase/migrations/`)

Run migrations `0001` through `0009` in numeric order against your Supabase Postgres instance:

1. `0001_enums_and_helpers.sql` — Enums, immutable audit/acknowledgement guards, Harrisburg-only text checks.
2. `0002_core_auth_profiles_settings.sql` — `profiles`, `user_invitations`, `settings`, `pages`, `content_blocks`, `social_links`, `rate_limits`, `audit_log`.
3. `0003_recruiting_and_handoffs.sql` — `jobs`, `applications`, `application_submissions`, `application_files`, `resume_tokens`, `status_history`, `recruiter_notes`, `fadv_handoffs`, `docusign_handoffs`, `voluntary_demographics`.
4. `0004_driver_portal_academy_safety.sql` — `drivers`, `modules`, `module_versions`, `quizzes`, `quiz_attempts`, `assignments`, `progress`, `system_resources`, `handbook_versions`, `safety_resources`, `safety_meetings`, `meeting_attendance`, `announcements`, `acknowledgements`.
5. `0005_media_notifications_storage.sql` — `media_assets`, `email_templates`, `notification_log`, storage buckets (`applicant-files`, `portal-documents`, `media-originals`, `media-approved`).
6. `0006_rls_policies.sql` — Strict Row-Level Security policies across all tables and storage buckets.
7. `0007_seed_data.sql` — Initial Harrisburg openings, approved draft copy, Safety topics, Driver Academy modules, systems, media register, and email templates.
8. `0008_promote_first_admin.sql` — First administrator bootstrap helper.
9. `0009_grants_and_service_role_fix.sql` — Explicit Postgres role & trigger grants.

## Environment Variables (`.env.example`)

- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Supabase anon/publishable key
- `SUPABASE_SECRET_KEY` — Server-only Supabase service-role key (never expose to browser)
- `NEXT_PUBLIC_SITE_URL` — Canonical site origin
- `APP_ENV` — `staging` (default; shows non-indexed banner and authorized staging copy-link fallbacks) or `production` (hides staging fallbacks, enables indexing, blocks launch until SMTP test passes)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — Authenticated domain SMTP settings (`secure: true` automatically applied when `SMTP_PORT=465`)
- `CRON_SECRET` — Bearer secret (`>= 16` chars) protecting `/api/cron/maintenance`

## Deferred SMTP & Production Cutover

- **Current Staging Behavior (`SMTP_*` unconfigured):** Workflows never crash when SMTP is unavailable; every notification records `"Not sent: SMTP not configured"` in `notification_log`, and an Admin Console banner highlights pending SMTP setup. When `APP_ENV=staging`, authorized admins, recruiters, and applicants get copyable expiring links on screen without storing raw tokens in logs.
- **Before Setting `APP_ENV=production`:**
  1. Configure all `SMTP_*` secrets and run a successful live test email from **Admin Console → Email & Templates** (currently **Blocked** until SMTP credentials are supplied).
  2. Complete all 19 items on **Admin Console → Launch Checklist** (verified Harrisburg address/ZIP, legal pages & brand qualifier approval, Trip Buddy / First Advantage / Gate Access approvals, Set B media confirmation, and owner UAT sign-off).
  3. Schedule a periodic `POST /api/cron/maintenance` request with `Authorization: Bearer <CRON_SECRET>` to auto-expire `temp_developer` accounts, flag overdue safety meetings, and health-check active social links.

## Verification Commands

- Unit tests: `npx --yes tsx --test lib/**/*.test.ts`
- Typecheck: `npx tsc --noEmit`
- Lint: `npm run lint`
- Production build: `npm run build`
