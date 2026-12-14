# Chadabazi — Anonymous Extortion Reporting Platform

An anonymous, evidence-based platform for reporting and tracking extortion (*chadabazi*) cases in Bangladesh. Reporting, evidence review, urgency review, and case handling are separated by role, and the interface supports English and Bangla (`বাংলা`).

> This repository ships **no demo accounts and no local demo mode**. Signing in requires a configured Supabase project, and evidence uploads additionally require the processing service.

## Repository layout

```
web/                  Next.js 14 app (App Router, TypeScript, Tailwind)
processing-service/   Express service: validates, sanitises, hashes, and stores evidence
supabase/
  migrations/         Schema, RLS, guards, rate limiting, identity protection (run 001–010 in order)
  seed/               bd_locations.sql
```

## Prerequisites

- Node.js 20 LTS (Next.js 14 requires 18.17 or later)
- npm
- A Supabase project
- An SMTP provider for production OTP email (Supabase’s built-in email is rate-limited and intended for development)

## 1. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. In the SQL Editor, run every migration in `supabase/migrations/` **in numeric order**, `001` through `010`. Migration `009` creates the rate-limit table and RPC functions the app depends on; migration `010` denies staff direct access to victim identity rows. You can also run `supabase/FULL_SETUP_RUN_ONCE.sql` once, which applies all of them.
3. Run `supabase/seed/bd_locations.sql` to load the location list.
4. Under **Storage**, create a **private** bucket named `evidence-private`. Do not make it public.
5. Under **Authentication → Email**, make sure email sign-in is enabled and that the OTP email template includes `{{ .Token }}`. Configure custom SMTP before production use.

## 2. Configure environment variables

Copy the examples:

```powershell
Copy-Item web/.env.local.example web/.env.local
Copy-Item processing-service/.env.example processing-service/.env
```

### Web (`web/.env.local`)

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (safe for the browser) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used by API routes; never expose it to the client |
| `NEXT_PUBLIC_PROCESSOR_URL` | Base URL of the processing service, e.g. `http://localhost:4001` |
| `EMAIL_HASH_PEPPER` | Random secret used to HMAC email addresses; **required** |
| `SESSION_SIGNING_KEY` | Random secret used to sign session cookies |

`EMAIL_HASH_PEPPER` and `SESSION_SIGNING_KEY` must each be long random values, and different from each other. Changing the pepper breaks lookups of previously hashed emails.

### Processing service (`processing-service/.env`)

| Variable | Purpose |
| --- | --- |
| `PORT` | Listen port, default `4001` |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used to write to storage and the database |
| `ALLOWED_ORIGIN` | Exact web origin allowed by CORS, e.g. `http://localhost:3000`; required in production |

Never commit either `.env` file.

## 3. Run locally

```powershell
# Terminal 1 — web app on http://localhost:3000
cd web
npm install
npm run dev
```

```powershell
# Terminal 2 — evidence processing service on http://localhost:4001
cd processing-service
npm install
npm start
```

Check the service with `http://localhost:4001/health`.

Without Supabase credentials the app cannot authenticate or submit reports. Evidence uploads are **fail-closed**: if the processing service is unavailable or the session has no access token, the report is rejected and any stored evidence is discarded rather than saved unprocessed.

## 4. Accounts and roles

| Role | Responsibility |
| --- | --- |
| `victim` | Submits reports and evidence |
| `evidence_reviewer` | Reviews submitted evidence |
| `urgency_reviewer` | Assigns urgency |
| `case_officer` | Manages cases and communicates with the reporter |
| `system_admin` | Creates staff accounts and administers users |

**Victim sign-up:** the reporter enters an email address, receives a one-time code, verifies it, and then chooses a username and password. The profile is anonymous: only an HMAC hash of the email is stored.

**Staff accounts:** a `system_admin` creates them from the admin page with a real email address. Staff sign in with a username and password, then enter a 6-digit code sent to that email (two-factor authentication). Legacy accounts created with an internal `@chadabazi.local` address are asked to enroll a real email once, then use that address for every later sign-in. The admin staff table shows whether each account has a 2FA email and lets the administrator set or replace it.

**First administrator:** there is no seeded admin, so bootstrap one manually:

1. In the Supabase dashboard, create an Auth user with an email and password.
2. Copy that user’s UUID and run:

```sql
INSERT INTO public.profiles (user_id, username, pseudonym_id, role, status)
VALUES ('<AUTH_USER_UUID>', 'admin', 'ADM-01', 'system_admin', 'active');
```

3. Sign in with username `admin` and the password you set. Create all further staff accounts from the admin page.

## 5. Evidence handling

- Up to **5 files**, **25 MB** each, per report.
- Supported types: **JPEG, PNG, WebP, and GIF only**. Audio, video, and PDF files are rejected because their container metadata cannot be removed reliably with the installed tooling.
- The declared MIME type is checked against the file’s magic bytes before processing.
- Every accepted image is re-encoded to JPEG with `sharp`: EXIF, GPS, device, XMP, and comment metadata are stripped and the image is resized and compressed.
- The SHA-256 hash is generated **after** sanitisation, and the stored object is re-downloaded and re-hashed so the recorded hash provably matches the bytes in storage.
- Every stored file is recorded with its SHA-256 hash in the private `evidence-private` bucket.
- There is **no direct-upload fallback**. If the processing service is unavailable, unsupported, or returns an error, the evidence upload is rejected and the report and any partially stored evidence are removed.

## 6. Security model

- Row Level Security is enabled on application tables; privileged access uses the service-role key only in server-side code.
- Session cookies are HMAC-signed, `HttpOnly`, and `Secure` in production; `session_version` allows revocation.
- Staff sign-in requires two factors: password plus a short-lived email OTP. The passwordless victim OTP flow cannot issue a staff session.
- Email addresses are stored only as HMAC-SHA256 hashes with a server-side pepper; the Auth email is used solely to deliver OTP codes.
- OTP send/verify and login attempts are rate-limited through database-backed counters, so limits survive restarts and work across instances.
- Disposable email domains are blocked and the recipient domain must have valid MX records.
- The audit log is append-only: a database trigger rejects updates and deletes.

## 7. Production notes

- Serve the web app over HTTPS; cookies are marked `Secure` when `NODE_ENV=production`.
- Set `ALLOWED_ORIGIN` to the exact production origin and keep the processing service off the public internet where possible.
- Use distinct, randomly generated secrets for `EMAIL_HASH_PEPPER` and `SESSION_SIGNING_KEY`.
- Configure Supabase SMTP for reliable OTP delivery.
- Back up both the database and the storage bucket.
- Build the web app with `npm run build` and run it with `npm start`.

## Troubleshooting

- **No OTP email** — check Supabase SMTP settings and that the template includes `{{ .Token }}`.
- **“Evidence processing is unavailable”** — confirm `NEXT_PUBLIC_PROCESSOR_URL`, that the service is running, and that its Supabase keys match.
- **Rejected evidence** — check file type, size (25 MB), and the five-file limit.
- **429 responses** — rate limits are active; wait for the window to expire.
- **Credentials setup rejected** — the setup token is short-lived; verify the email again and retry.
