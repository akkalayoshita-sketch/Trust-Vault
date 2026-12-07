# TrustVault

**Secure Private Document Sharing with Immediate Revocation & a Tamper-Evident Audit Trail**  
Built for the **Snovasys Fresher Hiring Challenge 2026**.

TrustVault is a full-stack secure document vault where every uploaded file is **private by default**, permissions (`view` vs. `download`) are strictly enforced on the server on every request, revoking access invalidates every route and share link **immediately**, and all security-relevant actions are recorded in an **append-only, hash-chained PostgreSQL audit trail**.

---

## Core Features

- **Server-Side Accounts & Sessions:** User registration, login, and logout with `HttpOnly` session cookies and server-verified identity (`@supabase/ssr` + `getUser()` in Supabase mode; `scrypt` + HMAC-SHA256 cookies in standalone local PostgreSQL mode).
- **Private-by-Default Uploads:** Uploaded documents are stored in private storage with no public URLs. File extensions, MIME types, sizes (max 25 MB), and binary magic bytes (`%PDF-`, PNG, JPEG, WebP, DOCX/XLSX, UTF-8 text) are verified server-side.
- **Granular Per-User Sharing (`view` vs. `download`):** Owners can share a document with specific registered users by email and generate recipient-locked share links (`/share/[shareId]`). View-only recipients can preview inline but are strictly blocked from the download endpoint (`HTTP 403`).
- **Immediate Revocation:** Revoking a recipient marks the share revoked inside PostgreSQL atomically; every subsequent request to metadata, preview, download, or old share links returns `403 Forbidden` immediately, with `Cache-Control: no-store, private` headers.
- **Owner-Only Control:** Only a document's owner or an administrator can view sharing lists, grant/update shares, revoke shares, delete documents, or inspect document audit logs.
- **Tamper-Evident Append-Only Audit Trail:** Every `register`, `login`, `logout`, `upload`, `share`, `revoke`, `view`, `download`, `delete`, and `access_denied` event is committed atomically inside a PostgreSQL transaction with a SHA-256 hash chain (`prev_hash` → `entry_hash`) and database triggers blocking `UPDATE` and `DELETE`.
- **11+ Accessible UI Pages (Light & Dark Themes):** Landing page, Register, Login, Main Dashboard, My Documents, Shared With Me, Upload Document, Document Details (with inline preview), Owner Share Management, Share Link Resolver, Audit Logs (with live hash-chain verification), and Profile & Settings.

---

## Technology Stack

- **Frontend & Server Routes:** Next.js 16.5 (App Router, Turbopack dev / Webpack build), React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Validation:** Zod v4 + custom binary magic-byte inspection
- **Database:** PostgreSQL (Supabase PostgreSQL in production; embedded `@electric-sql/pglite` PostgreSQL for standalone local execution and isolated Vitest security suites)
- **Authentication & Storage:** Supabase Auth (`@supabase/ssr` + admin API) & Private Supabase Storage bucket (`public = false`) in production; `scrypt` + local private vault directory outside web root in standalone local mode
- **Testing:** Vitest (`vitest run`) + PGlite + live Next.js HTTP end-to-end verification

---

## Architecture Overview

```text
Browser (Next.js App Router UI)
   │  HttpOnly cookies (never sees service_role key, DB URL, or storage URLs)
   ▼
Next.js Server Components & API Routes (/api/*)
   ├── src/lib/auth.ts       ── Server-side session verification & role checks
   ├── src/lib/validation.ts ── Zod schemas & file magic-byte verification
   ├── src/lib/documents.ts  ── Central authorization gate (G1–G4) & transactions
   ├── src/lib/audit.ts      ── Atomic, idempotent SHA-256 hash-chained logging (G5)
   └── src/lib/storage.ts    ── Private object storage adapter (Supabase or local vault)
   ▼
PostgreSQL (supabase/migrations/001_init_trustvault.sql & 002_storage_bucket.sql)
   ├── profiles, documents, document_shares, audit_logs
   ├── BEFORE UPDATE / DELETE triggers on audit_logs (append-only enforcement)
   └── Row-Level Security (RLS) policies + private storage bucket policies
```

---

## Security Architecture (Guarantees G1–G5)

1. **G1 — No Unauthorised Access:** Every API route and Server Component calls `requireAuth()` / `getCurrentUser()` and `authorizeDocumentAccess()` against PostgreSQL. Malformed IDs return `400`, missing/deleted documents return `404`, unauthenticated requests return `401`, and unauthorized document IDs return `403`.
2. **G2 — Immediate Revocation:** Revocation updates `document_shares.revoked_at = NOW()` inside PostgreSQL in a transaction. No long-lived signed URLs are issued, `cacheComponents` is disabled (`false`), and all protected responses return `Cache-Control: no-store, no-cache, must-revalidate, private`.
3. **G3 — Permission Enforcement:** `GET /api/documents/[id]/download` requires effective permission `owner`, `admin`, or `download`. Users with `view` receive `403 Forbidden` and an `access_denied` audit entry.
4. **G4 — Owners Only:** `share`, `revoke`, `delete`, and `audit` operations check `owner_id === actor.id || actor.role === 'admin'`. Profile updates use strict Zod schemas that reject `role` modification.
5. **G5 — Tamper-Evident Audit Trail:** All mutations write their audit row inside the same PostgreSQL transaction (`pg_advisory_xact_lock` for gapless SHA-256 chain links). `POST`/`PUT`/`PATCH`/`DELETE` on `/api/audit` return `405 Method Not Allowed`, and PostgreSQL triggers raise an exception on any `UPDATE` or `DELETE` against `public.audit_logs`. Deleting a document soft-deletes metadata and purges storage bytes so audit history never loses document attribution.

---

## Installation & Environment Setup

### Prerequisites
- **Node.js** `20.9+` (tested on `v24.19.0`)
- **npm** (on Windows PowerShell where `.ps1` scripts are restricted, use `npm.cmd` and `npx.cmd`)

### 1. Install Dependencies
```bash
npm.cmd install
```

### 2. Environment Variables (`.env.local`)
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```

- **Local Standalone Mode (Zero External Setup):** Leave Supabase variables blank or set `TRUSTVAULT_RUNTIME_MODE=local`. TrustVault automatically runs a persistent disk-backed PostgreSQL database (`.trustvault-local-data/pg`) and private file vault (`.trustvault-local-data/vault`).
- **Supabase Production / Cloud Mode:** Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `SUPABASE_STORAGE_BUCKET=trustvault-documents`, `TRUSTVAULT_SERVER_SECRET` (64-char hex), and `TRUSTVAULT_RUNTIME_MODE=supabase`.

> **Security Rule:** Never expose `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, or `TRUSTVAULT_SERVER_SECRET` with a `NEXT_PUBLIC_` prefix, and never commit `.env.local`.

---

## Database Setup & Migrations

Apply SQL migrations (`supabase/migrations/001_init_trustvault.sql` and `002_storage_bucket.sql`):

```bash
npm.cmd run db:migrate
```

*(Note: When running in `local` mode, migrations also run automatically on first startup.)*

---

## Running Locally

### Development Mode
```bash
npm.cmd run dev
```
Open [http://localhost:3000](http://localhost:3000).

### Production Build & Start
```bash
npm.cmd run build
npm.cmd run start
```

---

## Testing Instructions

Run TypeScript check, ESLint, and the automated Vitest unit & G1–G5 security test suite:

```bash
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
```

Run the live HTTP end-to-end production server verification script (builds/starts `next start`, tests SSR pages, auth cookies, upload, G1–G5 guarantees, and cleans up):

```bash
npx.cmd tsx scripts/verify-live-server.ts
```

---

## Deployment Instructions (Vercel + Supabase)

1. Create a free project on **Supabase** and copy the Project URL, `anon` key, `service_role` key, and PostgreSQL connection string (`DATABASE_URL`).
2. Run `npm.cmd run db:migrate` locally with `DATABASE_URL` pointing to your Supabase database (or run the SQL files in `supabase/migrations/` in the Supabase SQL Editor).
3. Push your **private** `TrustVault` GitHub repository (keep it private until the challenge deadline: **11 Dec 2026, 9:00 AM**).
4. Import the repository into **Vercel** and add all environment variables from `.env.example` (with `TRUSTVAULT_RUNTIME_MODE=supabase` and a strong 64-char `TRUSTVAULT_SERVER_SECRET`).
5. Deploy and verify registration, private upload, sharing, view-only download denial (`403`), immediate revocation, and audit trail integrity in an incognito browser window.

---

## Known Limitations

- **Screenshots & Screen Recording:** While TrustVault strictly prevents view-only users from calling the application download endpoint (`403`), any standard web browser must decode pixels/text in memory to display a document on screen. Screenshots, screen recordings, or external camera captures cannot be technically prevented by a web application.
- **No Self-Service Password Reset / Email Verification Flow:** Registration auto-confirms accounts server-side so test accounts and evaluators are never blocked by email delivery limits; password recovery / MFA is left as future work.
- **Admin Elevation:** Public registration always assigns `role = 'user'`; elevating a user to `'admin'` requires an intentional database operation by an operator.
- **Single-Node Rate Limiting:** Built-in brute-force rate limiting (e.g., Redis/Upstash IP throttling on `/api/auth/login`) is not included in the base setup and is recommended for high-traffic production deployments.
