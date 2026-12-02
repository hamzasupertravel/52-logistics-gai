# 52 Logistics, Inc. — Recruiting & Driver Operations Platform

Harrisburg Terminal 170 public recruiting website, employment application pipeline, Recruiter Workspace, authenticated Driver Portal, and Admin Console built with Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, and Supabase.

## Architecture Overview

- **Public Recruiting Site (`/`):** Home, About, Careers (`6` Harrisburg openings), Driver Resources Preview, Contact, FAQ, Legal drafts, and multi-step Employment Application (`/apply`, `/apply/resume/[token]`, `/apply/missing/[token]`) with Step 5 private uploads for `CDL front`, `CDL back`, `DOT medical card`, and optional `Resume` (PDF, JPG, PNG, HEIC; plus DOCX for Resume), governed by `cdl_upload_enabled` and `dot_medical_upload_enabled` settings.
- **Authentication (`/auth`, `/auth/setup`, `/auth/mfa`, `/auth/reset-password`):** Supabase Auth with mandatory MFA (`aal2`) for `admin`, `recruiter`, and `temp_developer` accounts, single-use hashed invitation links, and server-verified role isolation.
- **Driver Portal (`/portal/*`):** Dashboard, Profile & Emergency Contact, Driver Academy with server-graded quizzes and signature certification, Required Apps & Systems (`/portal/systems` and data-driven 9-section orientation lessons at `/portal/systems/[slug]/lesson` with server-graded quizzes, versioned progress, renewal expiration, and restricted preview auditing), versioned Driver Handbook with electronic acknowledgement receipts, Safety Center topics, Safety Meetings, Announcements, Acknowledgements ledger, and Contacts—all filtered server-side by assigned terminal (`terminalApplies(item.terminal_ids, driver.terminal_id)` with `admin` and `content_manager` preview access).
- **Recruiter Workspace (`/recruiter/*`):** Pipeline review, status history, missing-item request tokens, manual First Advantage and DocuSign handoff tracking (including `POST /api/recruiter/applications/[id]/fadv/package` to assemble temporary 5-minute signed ZIP packages in private bucket `fadv-packages`), short-lived signed file downloads, and audited CSV/PDF exports preserving combined status and terminal filters (voluntary demographics and document URLs/paths excluded).
- **Admin Console (`/admin/*`):** Role-scoped tools covering CMS copy, multi-terminal directory (`/admin/terminals` with soft deactivation instead of `DELETE`), openings, drivers (canonical `terminals.id` / `terminal_id`), user invitations & expirations, Academy/Systems/Practical Verification (`/admin/systems/verification` with MFA + hiring-decision authority)/Handbook/Safety/Meetings/Announcements authoring with multi-terminal `terminal_ids` selection, Acknowledgements receipts, Forms & Retention controls, Operational Reports (combined status + terminal CSV/PDF filtering), Media Register (`sharp` SHA-256 + WebP derivative generation), Email Templates & Retry queue, Social/Indeed link checks, Organization Settings, Audit Log, and the Launch Checklist. Public and portal terminal map pins render only when both `map_pin_enabled` and `address_verified` are true (`shouldShowTerminalMapPin`).

## Database Migrations (`supabase/migrations/`)

Run migrations `0001` through `0018` in numeric order against your Supabase Postgres instance:

1. `0001_enums_and_helpers.sql` — Enums, immutable audit/acknowledgement guards, Harrisburg-only text checks.
2. `0002_core_auth_profiles_settings.sql` — `profiles`, `user_invitations`, `settings`, `pages`, `content_blocks`, `social_links`, `rate_limits`, `audit_log`.
3. `0003_recruiting_and_handoffs.sql` — `jobs`, `applications`, `application_submissions`, `application_files`, `resume_tokens`, `status_history`, `recruiter_notes`, `fadv_handoffs`, `docusign_handoffs`, `voluntary_demographics`.
4. `0004_driver_portal_academy_safety.sql` — `drivers`, `modules`, `module_versions`, `quizzes`, `quiz_attempts`, `assignments`, `progress`, `system_resources`, `handbook_versions`, `safety_resources`, `safety_meetings`, `meeting_attendance`, `announcements`, `acknowledgements`.
5. `0005_media_notifications_storage.sql` — `media_assets`, `email_templates`, `notification_log`, storage buckets (`applicant-files`, `portal-documents`, `media-originals`, `media-approved`).
6. `0006_rls_policies.sql` — Strict Row-Level Security policies across all tables and storage buckets.
7. `0007_seed_data.sql` — Initial openings, approved draft copy, Safety topics, Driver Academy modules, systems, media register, and email templates.
8. `0008_promote_first_admin.sql` — First administrator bootstrap helper.
9. `0009_grants_and_service_role_fix.sql` — Explicit Postgres role & trigger grants.
10. `0010_srs_v45_terminals_flex_copy.sql` — Terminals (`170` & `176`), Flex columns/copy, SRS v4.5 openings, and social link verification metadata.
11. `0011_srs_v45_review_fixes.sql` — Verbatim approved copy defaults, unified Flex block key, minimum age 21 checks, and historical unit `338917` media restoration.
12. `0012_security_hardening.sql` — Revokes direct table write privileges from `anon`/`authenticated`, hardens `SECURITY INVOKER` privilege triggers, restricts `check_rate_limit` to `service_role`, and locks `portal-documents` direct storage downloads.
13. `0013_application_statuses_v45.sql` — Applied in Supabase: SRS v4.5 14 application statuses.
14. `0014_application_documents.sql` — Applied in Supabase: adds `cdl_front` and `cdl_back` file kinds and enables `cdl_upload_enabled` and `dot_medical_upload_enabled`.
15. `0015_applicant_files_heic.sql` — Applied in Supabase: adds HEIC/HEIF mime types to `applicant-files`.
16. `0016_fadv_package.sql` — Applied in Supabase: private `fadv-packages` bucket and `fadv_handoffs` completion/approval date columns.
17. `0017_terminal_assignments.sql` — Applied in Supabase: adds `terminal_ids uuid[]` (default empty = all terminals) to `modules`, `system_resources`, `safety_resources`, `safety_meetings`, and `announcements`; adds `terminal_applies(item_ids uuid[], terminal_id uuid)`; and blocks deleting terminals via trigger.
18. `0018_system_lessons.sql` — Applied in Supabase: creates `system_lessons` (one per `system_resources` row), `quizzes.system_lesson_id`, and `system_lesson_progress` (UNIQUE per `driver_id, system_lesson_id, lesson_version`) for the Systems Orientation lesson engine.

## Security model

- **No browser table writes:** The browser-facing Postgres roles (`authenticated` and `anon`) cannot insert, update, delete, or truncate rows in any `public` table. Direct file uploads from the applicant browser are limited to short-lived signed upload URLs (`uploadToSignedUrl`) scoped to the private `applicant-files` bucket.
- **Server-side writes with the service key:** All table writes execute exclusively in Next.js server routes and server modules via `createSupabaseAdminClient()` using `SUPABASE_SECRET_KEY`, only after enforcing server-side session, active-account, role, MFA (`aal2`), or signed-token verification (`requireApiRole` / `requireApiSession`).
- **Service key isolation:** `SUPABASE_SECRET_KEY` is read strictly in server-only modules (`lib/env.ts`, `lib/supabase/admin.ts`) and never reaches client components (`components/` or `"use client"` files).
- **Open item:** Draft `pages` and `content_blocks`, as well as unapproved `jobs` pay details (`pay_summary`), remain readable through the public API (intentionally deferred from `0012_security_hardening.sql` for staging review).
- **Live verification gate:** Keep the `db_security_fix` launch gate blocked until every attack and regression check in `supabase/tests/security-attacks.md` has been executed and verified against the live database.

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
  2. Complete all items on **Admin Console → Launch Checklist** (verified Harrisburg address/ZIP, legal pages & brand qualifier approval, Trip Buddy / First Advantage / Gate Access approvals, Set B media confirmation, and owner UAT sign-off).
  3. Automated daily maintenance is scheduled in `vercel.json` (`0 3 * * *` -> `/api/cron/maintenance`, authenticated with `Authorization: Bearer <CRON_SECRET>`) to auto-expire `temp_developer` accounts, flag overdue safety meetings, health-check active social links, delete expired temporary packages in `fadv-packages` older than 1 hour, and mark expired `system_lesson_progress` rows past `expires_at` as `expired`.

## Verification Commands

- Unit & route tests: `npx --yes tsx --test 'lib/**/*.test.ts' 'app/**/*.test.ts'`
- Typecheck: `npx tsc --noEmit`
- Lint: `npm run lint`
- Production build: `npm run build`
