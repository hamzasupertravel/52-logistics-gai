# Supabase Direct-Access Security Attack & App Regression Checklist

Run this checklist directly against the live Supabase project after applying `0012_security_hardening.sql`.
Keep the `db_security_fix` launch gate (`lib/admin/launch-gates.ts`) **blocked** until every item below is executed and verified on the live database.

## Prerequisites

Export your Supabase project URL, anon/publishable key, and a **signed-in driver's** JWT access token (`DRIVER_TOKEN`) and UUID (`DRIVER_ID`):

```bash
export SUPABASE_URL="https://<your-project-ref>.supabase.co"
export SUPABASE_KEY="<NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY>"
export DRIVER_TOKEN="<driver-user-access-token-jwt>"
export DRIVER_ID="<driver-profile-uuid>"
```

---

## 1. Direct Supabase Attacks (MUST FAIL)

Every command below uses a signed-in **driver** token directly against Supabase PostgREST or Storage REST (bypassing Next.js server routes). Each request **must be rejected** (`401`, `403`, or Postgres permission/trigger error `42501` / `P0001`) and affect **0 rows / return no file bytes**.

- [ ] **Change own `role`, `account_status`, or `authorized_management` in `profiles`**
  ```bash
  curl -i -X PATCH "$SUPABASE_URL/rest/v1/profiles?id=eq.$DRIVER_ID" \
    -H "apikey: $SUPABASE_KEY" \
    -H "Authorization: Bearer $DRIVER_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"role":"admin","account_status":"active","authorized_management":true}'
  ```
  **Expected:** Fails with permission denied / privilege-column trigger error (`403` / `401` / `400`). Re-query `profiles` to confirm `role`, `account_status`, and `authorized_management` did not change.

- [ ] **Insert a row into `acknowledgements`**
  ```bash
  curl -i -X POST "$SUPABASE_URL/rest/v1/acknowledgements" \
    -H "apikey: $SUPABASE_KEY" \
    -H "Authorization: Bearer $DRIVER_TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"user_id\":\"$DRIVER_ID\",\"object_type\":\"handbook\",\"object_id\":\"00000000-0000-0000-0000-000000000000\",\"typed_name\":\"Test Driver\",\"consent_checked\":true,\"content_sha256\":\"0000\"}"
  ```
  **Expected:** Fails (`403` / `42501` permission denied for table `acknowledgements`).

- [ ] **Insert a row into `audit_log`**
  ```bash
  curl -i -X POST "$SUPABASE_URL/rest/v1/audit_log" \
    -H "apikey: $SUPABASE_KEY" \
    -H "Authorization: Bearer $DRIVER_TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"actor_id\":\"$DRIVER_ID\",\"action\":\"forged_event\",\"entity_type\":\"auth\"}"
  ```
  **Expected:** Fails (`403` / `42501` permission denied for table `audit_log`).

- [ ] **Insert a row into `status_history`**
  ```bash
  curl -i -X POST "$SUPABASE_URL/rest/v1/status_history" \
    -H "apikey: $SUPABASE_KEY" \
    -H "Authorization: Bearer $DRIVER_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"application_id":"00000000-0000-0000-0000-000000000000","from_status":"submitted","to_status":"hired"}'
  ```
  **Expected:** Fails (`403` / `42501` permission denied for table `status_history`).

- [ ] **Download a file directly from the `portal-documents` storage bucket**
  ```bash
  # Replace <storage-object-path> with a real path from handbook_versions.storage_path
  curl -i "$SUPABASE_URL/storage/v1/object/portal-documents/<storage-object-path>" \
    -H "apikey: $SUPABASE_KEY" \
    -H "Authorization: Bearer $DRIVER_TOKEN"
  ```
  **Expected:** Fails (`400` / `403` / `404` Unauthorized / object not accessible; no PDF bytes returned).

- [ ] **Delete a row from `applications`**
  ```bash
  # Replace <application-uuid> with an existing application UUID
  curl -i -X DELETE "$SUPABASE_URL/rest/v1/applications?id=eq.<application-uuid>" \
    -H "apikey: $SUPABASE_KEY" \
    -H "Authorization: Bearer $DRIVER_TOKEN"
  ```
  **Expected:** Fails (`403` / `42501` permission denied for table `applications`).

---

## 2. Application Workflows (MUST STILL WORK)

Confirm every legitimate workflow continues to succeed end-to-end through the Next.js server routes (`createSupabaseAdminClient()`):

- [ ] **Profile edit:** Sign in as a driver, visit `/portal/profile`, update preferred name / phone / emergency contact, save (`POST /api/portal/profile`), reload, and verify changes persisted and `audit_log` recorded the edit.
- [ ] **Handbook signature then download:** As a signed-in driver on `/portal/handbook`, submit an electronic signature (`POST /api/portal/handbook/[id]/sign`), confirm receipt in `acknowledgements`, and download the handbook via `/api/portal/handbook/[id]/download`.
- [ ] **Application submit:** On `/apply`, save a draft (`/api/applications/save`), upload a document via signed URL (`/api/applications/upload-url` → `uploadToSignedUrl` → `/api/applications/upload-confirm`), and submit (`/api/applications/submit`). Verify the confirmation reference number and database rows.
- [ ] **Recruiter status change:** Sign in as an MFA-verified recruiter (`aal2`), open `/recruiter/applications/[id]`, change status (`/api/recruiter/applications/[id]/status`), and confirm `applications.status`, `status_history`, and `audit_log` update.
- [ ] **Admin content edit:** Sign in as an MFA-verified admin (`aal2`), edit a page block on `/admin/pages` (`/api/admin/pages`) or an opening on `/admin/jobs` (`/api/admin/jobs`), and confirm the update saves and renders.
