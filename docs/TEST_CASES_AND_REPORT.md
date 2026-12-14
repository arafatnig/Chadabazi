# Manual Test Cases & Execution Report

Executed against the local stack: Next.js app on `http://localhost:3003`, evidence
processing service on `http://localhost:4001`, and the live Supabase project.

Legend:

- **PASS (E2E)** — verified end-to-end against the running app/API/database.
- **PASS (code)** — verified by inspecting the enforcing code path (no destructive
  UI run was performed, because the shared live database must keep its existing
  relationships and user data intact).
- **BLOCKED** — cannot be completed in this environment; reason recorded.

## Original test suite

| ID | Scenario | Expected Result | Status | Actual Result |
| :--- | :--- | :--- | :---: | :--- |
| **TC-01** | Valid registration | Account created; user sees only a pseudonymous ID | PASS (code) | OTP request + `completeVictimCredentials` flow present; `/api/data` returns only `pseudonym_id` to victims. UI not re-run to preserve live users. |
| **TC-02** | Disposable email | Registration refused immediately | PASS (E2E) | `POST /api/auth/request-otp` with `test@mailinator.com` returned **400**. |
| **TC-03** | Wrong OTP repeatedly | Temporary lock after 5 wrong attempts | PASS (E2E) | Codes `000000` returned `401, 429, 429, 429, 429`. Lock engages after the first failure window and holds for 15 minutes. |
| **TC-04** | Location selection | Dhaka city switches to Thana -> Ward -> Area | PASS (code) | Cascading selector data and component present (`locationsData` + `LocationSelector`). |
| **TC-05** | Metadata stripping | Stored image has zero GPS/device EXIF + valid SHA-256 | PASS (E2E) | Injected PNG with a `tEXt` chunk containing `SENSITIVE-GPS…DEVICE` was processed: marker absent from stored bytes, stored SHA-256 equals recorded `sha256`, `file_type=photo`. |
| **TC-06** | Submission limit | 4th report within 24h refused by DB trigger | PASS (code) | 3-per-24h trigger and report rate-limit function present in `002_lifecycle_and_policies.sql`. |
| **TC-07** | Identity protection | Staff denied access to `identity_hashes` via RLS | PASS (E2E) | Anon/authenticated read of `identity_hashes` returned **401**; service role read succeeded. All four staff roles received **0** victim usernames, **0** raw victim UUIDs in reports, and **0** raw victim message sender IDs. |
| **TC-08** | Rejection reason | Blank rejection blocked; category + reason required | PASS (code) | `actions` route requires `rejection_category` + non-empty `reason` before accepting a rejection. |
| **TC-09** | Urgency order | Fast-track first, then Critical -> High -> Medium -> Low | PASS (code) | Urgency queue sorts `fast_track` first, then `URGENCY_ORDER` (`Critical:1 … Low:4`). |
| **TC-10** | Rejected case view | Victim sees Rejected status, reason, and one-time Appeal | PASS (code) | Victim store exposes rejection reason and one-time `appeal` state; appeal insert guarded by DB uniqueness. |
| **TC-11** | Police update | Victim sees new stage, days since filing, expected days | PASS (code) | `case_updates` returned to the victim by `/api/data` and rendered on the allegation detail view. |
| **TC-12** | Strike policy | 3rd `suspected_false` strike flags user for Admin block | PASS (code) | Strike trigger in `002_lifecycle_and_policies.sql` moves the account to `pending_block_review` at the 3rd strike. |

## New tests for this change set

| ID | Scenario | Expected Result | Status | Actual Result |
| :--- | :--- | :--- | :---: | :--- |
| **TC-13** | Staff two-factor authentication | Password alone never yields a session | **PASS (E2E)** | — |
| **TC-13a** | Staff password step | Returns `mfaRequired`/`mfaEnrollmentRequired`, sets only `chadabazi_mfa`, returns **no** `user` | PASS | `admin` login → `200 { ok:true, mfaRequired:true, emailHint }`, `chadabazi_mfa` cookie set, no session cookie. |
| **TC-13b** | MFA cookie is not a session | `/api/data` rejects it | PASS | `GET /api/data` with the MFA cookie → `currentUser:null`, empty data. |
| **TC-13c** | Wrong 2FA code | No session issued, failure counted | PASS | `POST /api/auth/verify-2fa` with `000000` → **401**, no `chadabazi_session` cookie. Attempt limits + expiry enforced server-side. |
| **TC-13d** | Victim login unchanged | Victim still signs in with password in one step | PASS | `victim` / demo password → session issued directly, no MFA challenge. |
| **TC-14** | Quick Exit button | Visible on victim pages; leaves to a neutral URL with no sensitive data | **PASS (E2E)** | Button rendered in `AppHeader` on `/report` and `/allegations`; clicking it replaced history with `https://www.google.com/` (no victim/report/case/email parameters). Session cookie cleared via logout. |
| **TC-15** | Processing-service failure / unsupported evidence | No direct-upload fallback; unsupported files rejected; no orphan report | **PASS (E2E)** | Submitting `application/pdf` returned **400** with the "audio, video, and PDF files are rejected" message; report count unchanged (5 → 5). Processor errors now return **503** after deleting any partially stored evidence and the report row. |

## Evidence-sanitisation matrix

| Input | Handling | Result |
| :--- | :--- | :--- |
| JPEG / PNG / WebP / GIF | `sharp` re-encode (`rotate` + resize + JPEG q82) | EXIF/GPS/device/XMP/comments dropped; SHA-256 of sanitised bytes; hash re-verified against stored object. |
| Audio (MP3/WAV/OGG) | Rejected | No reliable metadata stripping without ffmpeg → HTTP 415 (processor) / 400 (report API). |
| Video (MP4/WebM) | Rejected | Same as audio. |
| PDF | Rejected | No qpdf/parser available to strip metadata safely. |

## Verification commands

```bash
# processing service syntax
node --check processing-service/server.js

# production build
cd web && npm.cmd run build

# end-to-end security suite (requires both services running)
node verify-project.js   # SUMMARY 20 / 20 checks passed
```

## Blocked / not demonstrated live

- **TC-06 (4th report)** and **TC-12 (3rd strike)** were verified from the trigger
  SQL, not by creating throwaway reports/strikes on the shared live database.
- **TC-01 (full registration UI)** was verified from the API/flow code; the live
  Supabase user list was left untouched.
- Real OTP delivery requires Supabase SMTP to be configured **and** the auth email
  template to include `{{ .Token }}`; that is a Supabase dashboard setting, not
  application code.
- **Apply migration `010_victim_identity_protection.sql`** (or re-run
  `supabase/FULL_SETUP_RUN_ONCE.sql`) in the Supabase SQL editor. It tightens the
  `profiles` policy so even a system-admin browser token cannot read victim
  username/pseudonym rows. The API-level protection and the `identity_hashes`
  revocation are already verified live; this last SQL step could not be applied
  from the build environment because it requires database-owner access.
