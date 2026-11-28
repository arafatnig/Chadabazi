# Chadabazi — Anonymous Reporting Platform

A secure, anonymous, evidence-based web platform for reporting and tracking extortion (*chadabazi*) cases in Bangladesh with strict separation of duties, full English & Bangla (`বাংলা`) support, EXIF/GPS metadata stripping, SHA-256 hashing, and immutable audit logging.

## Quick Start (Open in Antigravity / VS Code)

The Next.js frontend works **immediately out of the box** in local demo mode (with persistent browser storage across all 6 separated accounts) AND connects seamlessly to Supabase + the Node.js Evidence Processing Service when environment variables are added.

```bash
# Terminal 1 — Run the Next.js Web App (Port 3000)
cd web
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### Demo Accounts (Strict Separation of Duties)
| Role | Username | Password |
| :--- | :--- | :--- |
| Victim (Individual Reporter) | `victim` | `victim` |
| Evidence Reviewer 1 | `review1` | `review1` |
| Evidence Reviewer 2 | `review2` | `review2` |
| Urgency Reviewer | `urgency` | `urgency` |
| Case Officer | `officer` | `officer` |
| System Admin | `admin` | `admin` |

*(Victim Email OTP mode is also available on the Sign In screen — demo OTP code is `123456`, and disposable domains like `mailinator.com` are blocked.)*

## Optional: Connect Live Supabase + Evidence Processing Service
1. Create a free Supabase project and run `supabase/FULL_SETUP_RUN_ONCE.sql` in the SQL Editor.
2. Create a **Private** storage bucket named `evidence-private`.
3. Copy `web/.env.local.example` -> `web/.env.local` and `processing-service/.env.example` -> `processing-service/.env`, adding your Supabase keys.
4. Start the evidence sanitization server:
```bash
# Terminal 2 — Evidence Processing Service (Port 4001)
cd processing-service
npm install
npm start
```
