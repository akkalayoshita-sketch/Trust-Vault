# TrustVault — AI Prompt & Engineering Log (`PROMPTS.md`)

This log records the real prompts, technical decisions, AI/tooling errors detected during implementation and testing, how each issue was caught, and the verified fixes applied while building **TrustVault**.

---

## Entry 1 — Project Initialization & Next.js 16 `cacheComponents` Trap
- **Date:** 2026-12-07
- **Prompt / Goal:** Inspect the Windows environment, analyze the official Snovasys TrustVault challenge rules, and initialize a Next.js + TypeScript + Tailwind CSS project inside `C:\Projects\Snovasys\TrustVault`.
- **What happened / What the tool produced:**
  1. Running `npm` directly in Windows PowerShell failed because `npm.ps1` is blocked by the system execution policy (`PSSecurityException`).
  2. Running `npx create-next-app@latest .` rejected the uppercase workspace directory name `TrustVault`.
  3. Next.js `16.5.0` scaffolded `next.config.ts` with `cacheComponents: true` and `partialPrefetching: true`, and installed `@types/node@^20` which conflicted with `vitest@5.1.2` on Node `v24.19.0`.
- **Why this mattered for security (G2):**
  - Enabling `cacheComponents: true` keeps recently visited App Router routes mounted in React `<Activity mode="hidden">` during client-side navigation and alters `GET` handler caching. For TrustVault, **immediate revocation (G2)** requires that a user whose access was revoked never sees previously mounted or cached document views when navigating back.
- **What was done instead:**
  1. Invoked `npm.cmd` and `npx.cmd` consistently for Windows PowerShell compatibility.
  2. Scaffolded with lowercase package name `trustvault` and moved files cleanly to the repository root.
  3. Explicitly set `cacheComponents: false` in `next.config.ts`, added security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`), and upgraded `@types/node` to `^24`.
- **Commit & Verification:** Committed in local milestone `088ef69` (`chore: initialize Next.js 16 TypeScript project with test and security config`). Verified `tsc --noEmit` and `eslint` passed with zero errors.

---

## Entry 2 — Database Schema: Protecting Audit Trails on Delete & Deterministic Hash Chaining (Authorization / Audit Trail)
- **Date:** 2026-12-07
- **Prompt / Goal:** Design the PostgreSQL schema (`supabase/migrations/001_init_trustvault.sql`) and atomic audit logging (`src/lib/audit.ts`) to satisfy **G4 (Owner-Only Control)** and **G5 (Tamper-Evident Audit Trail)**.
- **What went wrong / Potential traps caught:**
  1. A naive foreign key `audit_logs.document_id REFERENCES documents(id) ON DELETE CASCADE` would wipe out a document's entire historical audit trail whenever the owner deletes the document — violating **G5 ("No gaps, no edits")**.
  2. Computing SHA-256 chain hashes over `JSON.stringify(metadata)` paired with PostgreSQL `NOW()` timestamps breaks verification on readback because PostgreSQL `JSONB` reorders object keys internally and PostgreSQL `TIMESTAMPTZ` stores microseconds whereas JS `Date.toISOString()` truncates to milliseconds.
  3. Using two separate HTTP/REST queries for a business action (e.g., revoking a share) and inserting an audit row is not atomic.
- **What was done instead:**
  1. Kept `documents` metadata on delete via soft-delete (`deleted_at = NOW()`), immediately revoked all `document_shares`, purged the private binary file from storage, and enforced `ON DELETE RESTRICT` plus `BEFORE UPDATE OR DELETE` PostgreSQL triggers (`trg_audit_logs_prevent_update`, `trg_audit_logs_prevent_delete`) on `public.audit_logs`.
  2. Implemented `canonicalJson()` (recursive alphabetical key sorting) and passed an explicit millisecond-precision UTC ISO timestamp (`createdAtIso`) from Node.js inside a serialized transaction (`pg_advisory_xact_lock(948271)`) so `writeAuditLog()` and `verifyAuditIntegrity()` produce identical SHA-256 hashes.
  3. Wrapped every mutation (`register`, `login`, `logout`, `upload`, `share`, `revoke`, `delete`, `view`, `download`, `access_denied`) and its `writeAuditLog()` call inside a single PostgreSQL `BEGIN ... COMMIT` transaction.
- **Commit & Verification:** Committed in local milestones `b89c991` and `a89d823`. Verified in `tests/backend-security.test.ts` (G5 test confirms document deletion preserves all historical audit rows, DB `UPDATE`/`DELETE` throws `append-only` exception, and `verifyAuditIntegrity()` passes).

---

## Entry 3 — Authorization & View-Only Enforcement: Stored XSS, StrictMode Double-Logging, and `getUser()` vs `getSession()` (Access Control)
- **Date:** 2026-12-07
- **Prompt / Goal:** Implement server-side authorization (`src/lib/documents.ts`, `src/lib/auth.ts`) and `/api/documents/[id]/view` vs `/download` routes to enforce **G1, G2, and G3**.
- **What went wrong / Security issues caught:**
  1. Relying on `supabase.auth.getSession()` on the server reads unverified cookie claims without checking token validity/revocation against Supabase Auth.
  2. Allowing arbitrary uploaded files (like `.html` or `.svg`) to render inline on `/api/documents/[id]/view` creates a same-origin **Stored XSS** vulnerability, and trusting file extensions alone allows attackers to rename HTML payloads as `.pdf`.
  3. Browser PDF viewers issue HTTP `Range` requests and React 19 StrictMode runs `useEffect` twice in development, which would silently record 2–3 duplicate `'view'` audit records for a single document view.
- **What was done instead:**
  1. Enforced `supabase.auth.getUser()` in Supabase mode and HMAC-SHA256 + DB profile lookup in local mode (`getCurrentUser()`), checking active `document_shares WHERE revoked_at IS NULL` in PostgreSQL on every request.
  2. Blocked dangerous active extensions (`.html`, `.svg`, `.js`, etc.) and verified binary file magic bytes (`%PDF-`, PNG, JPEG, WebP, DOCX/XLSX ZIP headers, NUL-free UTF-8 text) in `validateUploadedFile()`, plus strict `Content-Security-Policy` and `X-Content-Type-Options: nosniff` headers on `/view`.
  3. Set `Accept-Ranges: none` on `/api/documents/[id]/view`, added per-mount `x-view-instance` idempotency keys in `DocumentPreview.tsx` backed by `idx_audit_logs_idempotency` in PostgreSQL, and blocked `/api/documents/[id]/download` with HTTP `403` for `view`-only recipients.
- **Commit & Verification:** Committed in local milestone `a89d823`. Verified in `tests/backend-security.test.ts` (G1, G2, G3 tests + HTML/SVG/spoofed-PDF rejection tests).

---

## Entry 4 — Production Build & React 19 / Next.js 16 Compatibility Fixes
- **Date:** 2026-12-07
- **Prompt / Goal:** Build all 11+ frontend pages (`src/app/...`) and run `tsc --noEmit`, `eslint`, `vitest`, and `next build`.
- **What went wrong / Errors detected:**
  1. `next build` with Turbopack panicked on Windows with `TurbopackInternalError: failed to create junction point ... Access is denied (os error 5)` when symlinking `serverExternalPackages` (`@electric-sql/pglite`).
  2. `next/font/google` in the starter `layout.tsx` attempted outbound network requests to `fonts.googleapis.com` during offline/sandboxed builds.
  3. `vitest` test assertion regex `/signature/i` failed on `"File content does not match its declared type or extension."`, and `eslint` flagged unused `_request` params in `methodNotAllowed` handlers.
- **What was done instead:**
  1. Updated `package.json` build script to `next build --webpack` (supported by Next.js 16) to avoid NTFS junction-point creation issues on Windows.
  2. Replaced `next/font/google` with system UI and monospace CSS font stacks in `src/app/layout.tsx` and `src/app/globals.css` so builds succeed offline as well as online.
  3. Replaced `useEffect` theme state synchronization with `useSyncExternalStore` in `src/components/ThemeControls.tsx` (satisfying React 19 hooks rules), fixed the test assertion in `tests/unit-validation-and-audit.test.ts`, and removed unused parameters in `methodNotAllowed`.
- **Commit & Verification:** Verified with `tsc --noEmit`, `eslint`, `vitest run`, and `next build --webpack` *(local milestone commit `913dc76`)*.

---

## Entry 5 — Server-Side Session Revocation on Logout & Storage Checksum Tampering (Access Control)
- **Date:** 2026-12-07
- **Prompt / Goal:** Audit authentication and file delivery paths for replay and storage-tampering weaknesses during final security hardening.
- **What went wrong / Security gap detected:**
  1. In standalone local PostgreSQL mode, `logoutUser()` cleared the browser `tv_session` cookie (`maxAge: 0`) but did not invalidate the signed HMAC token on the server. If a malicious client copied the cookie value before clicking Sign out, replaying the `Cookie: tv_session=...` header could keep accessing endpoints until the 24-hour expiration.
  2. File bytes fetched from storage needed an explicit verification test proving checksum tampering fails closed instead of serving corrupted data.
- **What was done instead:**
  1. Added migration `supabase/migrations/003_session_revocations.sql` (`public.revoked_sessions`) and added a unique UUID `jti` claim to every signed session token in `src/lib/auth.ts`. `logoutUser()` now records `jti` inside PostgreSQL, and `getCurrentUser()` rejects any token whose `jti` appears in `revoked_sessions`.
  2. Added automated tests in `tests/backend-security.test.ts` (replaying captured cookies after logout -> HTTP `401`) and `tests/unit-validation-and-audit.test.ts` (out-of-band storage corruption -> `checksum mismatch` rejection), plus end-to-end verification in `scripts/verify-live-server.ts`.
- **Commit & Verification:** Verified with `db:migrate`, `tsc --noEmit`, `eslint`, `vitest run`, `next build --webpack`, and `scripts/verify-live-server.ts`.

---

## Entry 6 — Full Project Audit Rescue, Security Hardening & Vercel Readiness
- **Date:** 2026-12-10
- **Prompt / Goal:** Execute a complete audit of the existing TrustVault repository, fix Git/credential hygiene, harden authentication, rate limiting, audit checkpoints, and UI integrations, verify all 5 actors against G1–G5, and prepare Vercel + Supabase deployment.
- **What went wrong / Issues caught during inspection:**
  1. **Git Index & Credential Hygiene Incident:** A local commit `5d6f57b4` (`"modified backend"`) had accidentally staged deletions for `.gitignore`, `src/`, and `package.json`, added `node_modules/`, `.next/`, and `.trustvault-local-data/` (which even held an orphaned `.trustvault-local-data/.next` folder that caused ESLint to scan thousands of compiled JS warnings), and committed partial `NEXT_PUBLIC_SUPABASE_URL` / `DATABASE_URL` values inside `.env.example`.
  2. **Missing Serverless Auth Protections & Upload Alignment:** `TRUSTVAULT_RUNTIME_MODE=supabase` or Vercel deployments needed fail-loud config validation if `anon` / `service_role` keys were omitted; password hashing used `scrypt` instead of standard `bcrypt`; login/registration lacked serverless-safe database rate limiting and pre-login cookie revocation (session fixation); audit logs had SHA-256 chaining without server-HMAC checkpoints to detect full-chain rewrites; and the 25 MB upload cap exceeded Vercel's 4.5 MB serverless function request body ceiling.
  3. **Sandbox Build Error:** Running `next build --webpack` inside the Windows sandbox hit `EPERM: operation not permitted, mkdir '...\_global-error.segments\_global-error'` during multi-worker static page prerendering.
- **What was done instead:**
  1. Preserved the local `.env` values cleanly inside gitignored `.env.local`, restored clean placeholders in `.env.example`, reset the broken commit index safely back to `a9786206`, and added `.trustvault-local-data/**` to `eslint.config.mjs`.
  2. Added `supabase/migrations/004_security_hardening.sql` (`auth_rate_limits` and append-only `audit_checkpoints`), `src/lib/rateLimit.ts` (`429` + `Retry-After`), `bcryptjs` cost-12 password hashing (with legacy `scrypt$` compatibility), session fixation revocation (`revokePriorCookieIfPresent`), HMAC-SHA256 audit checkpoints verified in `verifyAuditIntegrity()`, `vercel.json`, and aligned upload limits to `4 MB` (`UPLOAD_CONSTRAINTS.maxBytes`) with an XHR upload progress bar (`UploadForm.tsx`) and registered-user directory endpoint (`/api/users/directory`) for share selection.
  3. Verified `next build --webpack` cleanly outside the sandbox and expanded automated coverage with `tests/phase5-hard-gate-matrix.test.ts` (User A/B/C/D + Admin) plus updated `scripts/verify-live-server.ts` HTTP E2E checks.
- **Verification:** `npm.cmd run db:migrate` (4 migrations), `npx.cmd tsc --noEmit` (0 errors), `npm.cmd run lint` (0 errors/warnings), `npm.cmd test` (3 test files, 11 tests passed), `npm.cmd run build` (clean webpack build), and `npx.cmd tsx scripts/verify-live-server.ts` (all live HTTP checks passed).

---

## Entry 7 — Live Vercel + Supabase Cloud Integration Fixes & Production Verification
- **Date:** 2026-12-10
- **Prompt / Goal:** Diagnose the HTTP `500` on the linked Vercel project (`akkalayoshita-sketch/trust-vault`), wire Supabase + Vercel environment variables cleanly, deploy, and execute full G1–G5 verification against the live production URL.
- **What went wrong / Cloud integration traps caught:**
  1. Vercel's official Supabase Marketplace integration provisions `POSTGRES_URL` / `POSTGRES_PRISMA_URL` / `POSTGRES_URL_NON_POOLING` rather than `DATABASE_URL`, and `TRUSTVAULT_RUNTIME_MODE`, `SUPABASE_STORAGE_BUCKET`, `TRUSTVAULT_SERVER_SECRET`, and `NEXT_PUBLIC_APP_URL` were not yet set in Vercel Production — causing `/api/health` on the existing deployment to fail with `500`.
  2. Vercel's pooled `POSTGRES_URL` includes `?sslmode=require`, which causes `pg` v8 to override `ssl: { rejectUnauthorized: false }` unless `sslmode` is stripped from the URL before creating the `pg.Pool`.
  3. Next.js serverless output tracing does not automatically include runtime-read `supabase/migrations/*.sql` files without `outputFileTracingIncludes`, and Supabase's `postgres` pooler role can encounter `insufficient_privilege` on `storage.objects` policy DDL inside SQL migrations.
- **What was done instead:**
  1. Updated `src/lib/config.ts` to resolve `DATABASE_URL || POSTGRES_URL || POSTGRES_PRISMA_URL || POSTGRES_URL_NON_POOLING` and standard `SUPABASE_*` aliases, and added `TRUSTVAULT_RUNTIME_MODE=supabase`, `SUPABASE_STORAGE_BUCKET=trustvault-documents`, `NEXT_PUBLIC_APP_URL`, and a newly generated 64-char sensitive `TRUSTVAULT_SERVER_SECRET` to Vercel Production & Preview.
  2. Updated `src/lib/db.ts` (`sanitizePgConnectionString`) to strip `sslmode` when connecting with TLS `{ rejectUnauthorized: false }`, configured `outputFileTracingIncludes: { "/**": ["./supabase/migrations/*.sql"] }` in `next.config.ts`, caught `insufficient_privilege` safely in `supabase/migrations/002_storage_bucket.sql`, and added `ensureSupabasePrivateBucket()` in `src/lib/storage.ts`.
- **Verification:** Re-ran `tsc --noEmit`, `eslint`, and `vitest run` (3/3 files, 11/11 tests passed), deployed via `vercel --prod --yes` to `https://trust-vault-opal.vercel.app`, and passed all 11 live production checks (Supabase Auth registration, private Supabase Storage PDF upload/retrieval, G1–G5 gates, HMAC audit checkpoints, `405` immutability, logout `401`, and `429` rate limit).

---

## Entry 8 — Production CSS Repair: Configuring `@tailwindcss/postcss` for Webpack & Vercel Builds
- **Date:** 2026-12-11
- **Prompt / Goal:** Diagnose why `https://trust-vault-opal.vercel.app/` rendered as plain unstyled HTML after deployment and restore the full TrustVault visual design in production.
- **What went wrong / Root cause diagnosed:**
  1. Inspecting live `https://trust-vault-opal.vercel.app/_next/static/css/713883ab01de47b7.css` showed Next.js served raw unprocessed `@import "tailwindcss"` (`@theme default { ... }`, `hasFlex=false`) because the project only configured `@tailwindcss/turbopack` in `next.config.ts` (`turbopack.rules`) without `postcss.config.mjs` or `@tailwindcss/postcss`.
  2. Since `"build"` runs `next build --webpack` (locally and on Vercel), Webpack bypassed `turbopack.rules` and emitted uncompiled CSS with zero generated utility classes.
- **What was done instead:**
  1. Installed `@tailwindcss/postcss@4.3.3` cleanly (`devDependencies`), created `postcss.config.mjs` (`plugins: { "@tailwindcss/postcss": {} }`), and removed the conflicting `turbopack.rules` entry in `next.config.ts` per Next.js 16's PostCSS guide (`node_modules/next/dist/docs/app/getting-started/css.md`).
- **Commit & Verification:** Committed in local `64970e6f`, verified `.next/static/css/57c901a97666378c.css` locally (`hasFlex=True`, `hasGrid=True`, `hasRounded3xl=True`, `hasRawTheme=False`), re-ran `vitest run` (3/3 files, 11/11 tests passed) and `scripts/verify-live-server.ts`, redeployed to Vercel (`dpl_5dyEdo8BZG8TdMpdHR8t97H1micm`), and verified live `https://trust-vault-opal.vercel.app/_next/static/css/03034b85620ee563.css` (`29,522 bytes`, `tailwindcss v4.3.3`, compiled utilities & `light-dark()` tokens), all 10 JS bundles (`200`), and all 11 live production E2E checks (`run id=1796929143816`).
