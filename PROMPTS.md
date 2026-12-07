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
