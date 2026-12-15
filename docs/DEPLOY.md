# Deploying Chadabazi

Two Vercel projects back this app:

| Project | URL | What it is |
| --- | --- | --- |
| `chadabaz/chadabazi` | https://chadabazi.vercel.app | The Next.js web app (`web/`) |
| `chadabaz/chadabazi-processor` | https://chadabazi-processor.vercel.app | Evidence sanitiser (`processing-service/`) |

Both are already deployed and live.

## Redeploying

```bash
# web app
cd web
vercel deploy --prod

# evidence processor
cd processing-service
vercel deploy --prod
```

The Vercel CLI is installed globally. If you prefer Git-based deploys, import
`arafatnig/Chadabazi` in the Vercel dashboard and set **Root Directory** to
`web` for the web project and `processing-service` for the processor project.

## Environment variables

### `web` (Project → Settings → Environment Variables)

| Name | Scope | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | `https://<project>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** | Server only, never expose with a `NEXT_PUBLIC_` prefix |
| `EMAIL_HASH_PEPPER` | **Secret** | Pepper for deterministic email hashes |
| `SESSION_SIGNING_KEY` | **Secret** | Signs session cookies; falls back to the pepper when unset |
| `NEXT_PUBLIC_PROCESSOR_URL` | Public | `https://chadabazi-processor.vercel.app` |

### `processing-service`

| Name | Notes |
| --- | --- |
| `SUPABASE_URL` | Same project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (used to verify user tokens and write evidence rows) |
| `ALLOWED_ORIGIN` | `https://chadabazi.vercel.app` |

## Supabase settings after deploying

These cannot be set from the CLI — they need the Supabase dashboard:

1. **Authentication → URL Configuration**
   - Site URL: `https://chadabazi.vercel.app`
   - Redirect URLs: add `https://chadabazi.vercel.app/**`
2. **Authentication → Emails** — victim OTP codes and staff 2FA codes need SMTP.
   Configure custom SMTP and make sure the templates include `{{ .Token }}`.
   Until that is done, live OTP delivery falls back to Supabase's low-volume
   built-in sender.
3. **SQL editor** — run `supabase/migrations/010_victim_identity_protection.sql`
   (or the whole `supabase/FULL_SETUP_RUN_ONCE.sql` on a fresh project) to apply
   the victim-identity policy hardening.

## Known limits of the Vercel processor

Vercel caps serverless request bodies at about **4.5 MB**. Evidence uploads larger
than that are rejected by the platform before they reach the processor, even
though the service itself accepts up to 25 MB.

- Small phone photos (under ~4.5 MB) upload fine.
- For the full 25 MB limit, host `processing-service/` on Render, Railway or Fly
  (it is a plain Express app — `npm install && npm start`), then point
  `NEXT_PUBLIC_PROCESSOR_URL` at that host and redeploy the web project.

A local processor is still the default for development:

```bash
cd processing-service
npm start          # http://localhost:4001
```
