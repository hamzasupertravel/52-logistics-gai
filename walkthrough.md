# Security Summary & Walkthrough

**Reviewed Files**: API route handlers, authentication/session helpers, RLS migrations (`0001`–`0010`), and frontend shells

## Open Critical Issues (Blocking Production Launch — NOT Completed)

| ID | Critical Issue | Launch Gate Status | Scope & Risk | Resolution Required |
|---|---|---|---|---|
| **A5** | **Database security fix (profile privileges, signature and audit write access) applied and tested** | **BLOCKED (Open)** | Existing database RLS policies and write privileges covering `profiles` role/privilege updates, electronic signature / acknowledgement immutability, and `audit_logs` write access require an audited database security remediation migration and verification against live Supabase before production cutover. | Author, apply, and integration-test the RLS/privilege hardening migration on live Supabase, then update the `db_security_fix` launch gate (`lib/admin/launch-gates.ts`) after verification. **Do NOT mark complete until applied and tested.** |

---

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Single-Use Token Race & Expiry Preservation | `app/api/auth/setup/route.ts` | 94 | Invitation tokens were checked and marked consumed in separate steps, and temporary developer accounts did not preserve or enforce an expiration timestamp on activation. | Medium | Fixed | Added an atomic conditional update on `consumed_at` before account creation/update and enforced an explicit `expires_at` timestamp for `temp_developer` activations. |
| Session Revocation on Disable (`A3`) | `app/api/admin/users/route.ts`, `app/api/admin/drivers/route.ts`, `app/api/cron/maintenance/route.ts` | — | Account disable handlers called `auth.admin.signOut(userId)` which expects an access token JWT rather than a `userId`. | High | Fixed | Replaced invalid `signOut(userId)` calls with `auth.admin.updateUserById(userId, { ban_duration: '876000h' })` on disable and `{ ban_duration: 'none' }` on enable with error handling and audit logging; all pages, APIs, and file downloads enforce active `profiles.account_status` checks. |
| Identifier Validation & Filename Allowlist | `app/api/portal/announcements/[id]/attachment/route.ts` | 16 | Route parameter `id` was passed without UUID format validation and attachment file extensions were read directly for download headers. | Low | Fixed | Added strict UUID format validation on `id` and restricted download extensions to the allowlisted file types (`pdf`, `png`, `jpg`, `jpeg`, `webp`). |
| Identifier Validation | `app/api/portal/handbook/[id]/download/route.ts` | 18 | Route parameter `id` was passed to database lookups without validating UUID syntax first. | Low | Fixed | Added strict UUID format validation on `id` before querying handbook versions or acknowledgements. |
| Search & Filter Sanitization | `app/api/recruiter/exports/route.ts` | 39 | Search text stripped `%_,` but retained `.`, `(`, `)`, and `*` characters inside `.or(...)` filters, and `jobId` was not checked as a UUID. | Low | Fixed | Added UUID validation on `jobId` and stripped filter delimiter characters before building query expressions. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Key Isolation | `.env.example`, `lib/env.ts`, `lib/supabase/admin.ts` | `SUPABASE_SECRET_KEY`, `SMTP_PASS`, and `CRON_SECRET` are accessed only on the server and never exposed to client bundles. |
| Access Control & MFA | `lib/auth/guards.ts`, `lib/auth/api-guard.ts`, `supabase/migrations/0006_rls_policies.sql` | Protected routes verify active account status, non-expired `temp_developer` timestamps, role allowlists, and `aal2` MFA for `admin`, `recruiter`, and `temp_developer` accounts. |
| Quiz & Restricted Procedure Isolation | `lib/portal/academy.ts`, `app/api/portal/academy/[module]/quiz/route.ts` | Quiz answer keys (`correctIndex`) are stripped before reaching browser props and graded server-side with attempt limits; restricted Terminal Gate Access codes are never seeded or logged. |
| Outbound URL Protection | `lib/admin/validation.ts`, `app/api/admin/systems/route.ts`, `app/api/admin/social-links/route.ts` | Link checkers enforce `https:` schemes and block loopback, private, and cloud metadata IP ranges. |
| Structured Data & Exports | `lib/public/seo.ts`, `lib/admin/reports.ts`, `app/api/recruiter/exports/route.ts` | JSON-LD serialization escapes `<` characters, and CSV cells neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tab). |
| Deferred SMTP & Staging Boundaries | `lib/email/mailer.ts`, `app/api/admin/staging-links/route.ts`, `lib/admin/launch-gates.ts` | Staging copy-link fallbacks return `403` when `APP_ENV=production`, and the Production Launch Checklist blocks launch until live SMTP test delivery succeeds. |

---

## PoC Verification

### 1. Concurrent Single-Use Invitation Replay & Unbounded Temp Developer Activation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Single-Use Token Replay Window & Missing Account Expiry |
| Impact | Medium |
| Affected File | `app/api/auth/setup/route.ts:94` |
| Test Scenario | Two simultaneous `POST /api/auth/setup` calls carrying the same valid `token`, or a `temp_developer` invitation completed via setup. |

#### How It Was Fixed
The setup handler now executes an atomic `UPDATE ... WHERE id = ? AND consumed_at IS NULL AND revoked_at IS NULL RETURNING *` claim before invoking Supabase Auth user creation/update, releasing the claim only if account provisioning fails, and writes a bounded `expires_at` timestamp whenever `target_role === 'temp_developer'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Concurrent requests enter `POST /api/auth/setup` with the same raw token | Both hash the token and read the invitation row |
| 2 | First request reaches `app/api/auth/setup/route.ts:95` (`update({ consumed_at }) ... is('consumed_at', null)`) | First request claims the row; second request receives `null` |
| 3 | Second request evaluates `if (claimError \|\| !claimedInvite)` at line 104 | Returns HTTP `410` immediately without creating a duplicate session or profile update |
| 4 | First request checks `invite.target_role === 'temp_developer'` at line 131 | Persists bounded `expires_at` on `profiles` |

#### Conclusion
**Fix Verified** - Only one request can claim a single-use invitation token, and every temporary developer account activates with a strict expiration timestamp.

---

### 2. Unvalidated Route IDs and Attachment Header Extension Injection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Identifier Validation & Permissive Header Extension |
| Impact | Low |
| Affected File | `app/api/portal/announcements/[id]/attachment/route.ts:16` |
| Test Scenario | `GET /api/portal/announcements/not-a-uuid/attachment` or `GET /api/portal/handbook/not-a-uuid/download` |

#### How It Was Fixed
Both download routes now verify that `id` matches a canonical UUID regex before querying the database or constructing `Content-Disposition`, and attachment extensions are validated against `['pdf', 'png', 'jpg', 'jpeg', 'webp']`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed-in request arrives with non-UUID `id` | Guard verifies session role first |
| 2 | Regex check runs at `route.ts:16` / `download/route.ts:18` | Rejects malformed identifier immediately |
| 3 | Final result | Returns HTTP `400` without touching database or storage |

#### Conclusion
**Fix Verified** - Only valid UUID identifiers reach storage lookups and download headers always use allowlisted extensions.

---

### 3. Recruiter Export Filter Operator Escaping

#### Summary
| Field | Value |
|---|---|
| Issue Type | Permissive PostgREST `.or()` Search Sanitization |
| Impact | Low |
| Affected File | `app/api/recruiter/exports/route.ts:39` |
| Test Scenario | `GET /api/recruiter/exports?q=test),status.eq.new&jobId=invalid` |

#### How It Was Fixed
`jobId` must match a strict UUID regex before being applied, and search strings strip `[%_,().*\\]` filter characters before constructing the `.or(...)` filter.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated, MFA-verified recruiter requests `/api/recruiter/exports` | `requireApiRole(['recruiter', 'admin'], { requireMfa: true })` passes |
| 2 | `jobId` checked against UUID regex at line 39; `q` stripped at line 48 | Filter operators removed and invalid `jobId` ignored |
| 3 | Final result | Query executes cleanly across approved columns only |

#### Conclusion
**Fix Verified** - Export filters cannot break or inject PostgREST `.or()` syntax and strictly exclude voluntary demographics, recruiter notes, and secret tokens.

---

## Final Phase 6 QA Status

- **Unit Test Suite:** Passed (`38 / 38` automated tests across domain rules, deferred SMTP mailer, recruiting validation, Driver Academy & Portal logic, and Admin helpers).
- **TypeScript & Linting:** `npx tsc --noEmit`, `npm run lint`, and `npm run build` all pass cleanly.
- **Public Site, Recruiting & Portals:** Verified across desktop (`1280x800`) and mobile (`320x740`) viewports with zero console errors and zero horizontal overflow; all 21 `/admin/*` pages, `/portal/*`, `/recruiter/*`, and `/api/*` auth boundaries block unauthenticated requests cleanly.
- **Email Delivery Verification:** **Blocked** — SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) are not yet configured. All email notifications gracefully log `"Not sent: SMTP not configured"` without blocking workflows, staging copy-link fallbacks remain gated to `APP_ENV=staging`, and the Production Launch Checklist blocks launch until a live test email succeeds.
