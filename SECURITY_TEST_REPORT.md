# TrustVault — Security Test Report (`SECURITY_TEST_REPORT.md`)

**Evaluation Scope:** Mandatory Snovasys Hard Gates **G1–G5**, Authentication & Session Security, Input/Upload Validation, Rate Limiting, Local HTTP E2E, and Live Vercel + Supabase Cloud Verification.  
**Latest Verified Run Date:** `2026-12-10`  
**Live Cloud Status:** **VERIFIED LIVE** at [`https://trust-vault-opal.vercel.app`](https://trust-vault-opal.vercel.app) (`mode: "supabase"`, all 11 live E2E production checks passed; Admin SQL elevation verified in the 5-actor Vitest suite because public API registration cannot create admin accounts).

---

## 1. Execution Summary

| Verification Suite | Command | Scope & Actors Covered | Result |
|---|---|---|---|
| **Database Schema & Migrations** | `npm.cmd run db:migrate` | Migrations `001` through `004` (`profiles`, `documents`, `document_shares`, `audit_logs`, `revoked_sessions`, `auth_rate_limits`, `audit_checkpoints`) | **PASS** (4/4 applied) |
| **TypeScript Static Check** | `npx.cmd tsc --noEmit` | Strict type-checking across App Router pages, API routes, DB & auth helpers, and test suites | **PASS** (0 errors) |
| **ESLint Check** | `npm.cmd run lint` | `eslint-config-next/core-web-vitals` & `typescript` across `src/`, `tests/`, `scripts/` | **PASS** (0 errors, 0 warnings) |
| **Automated Security & Unit Suite** | `npm.cmd test` (`vitest run`) | **3 test files / 11 tests** simulating **User A (Owner)**, **User B (`view`)**, **User C (`download`)**, **User D (Unauthorized)**, and **Admin** | **PASS** (11/11 tests passed) |
| **Production Webpack Build** | `npm.cmd run build` (`next build --webpack`) | Compiled & bundled all 12 page routes (`/`–`/upload` + `/_not-found`), Proxy middleware, and 18 API routes | **PASS** (exit code 0) |
| **Live Production HTTP E2E (Local `next start`)** | `npx.cmd tsx scripts/verify-live-server.ts` | Spawned real `next start -p 3107` HTTP server; tested SSR auth redirects, HTTP-only cookies, uploads, G1–G5, checkpoints, `429` rate limit, and logout replay | **PASS** (exit code 0) |
| **Live Production URL E2E (Vercel + Supabase)** | `https://trust-vault-opal.vercel.app` verification run (`id=1796929143816`) | Executed 11 end-to-end checks against hosted Vercel functions, live Supabase Auth, Supabase PostgreSQL (`POSTGRES_URL`), and private Supabase Storage (`trustvault-documents`) | **PASS** (11/11 checks) |

---

## 2. Simulated 5-Actor Test Model

Verified primarily in `tests/phase5-hard-gate-matrix.test.ts` and complemented by `tests/backend-security.test.ts`, `tests/unit-validation-and-audit.test.ts`, and `scripts/verify-live-server.ts`:

| Actor | Role / Access State | Intended Capabilities |
|---|---|---|
| **User A (`usera@example.com`)** | Registered `user`, Document Owner | Uploads private documents, shares with `view`/`download`, revokes recipients, deletes own document, views document audit log |
| **User B (`userb@example.com`)** | Registered `user`, `view` Recipient | Can read metadata & view shared document inline; **blocked** from `/download`, modifying shares, deleting docs, or reading doc audit; loses all access immediately upon revocation |
| **User C (`userc@example.com`)** | Registered `user`, `download` Recipient | Can read metadata, view inline, and call `/download`; **blocked** from owner operations (`share`, `revoke`, `delete`, `audit`) |
| **User D (`userd@example.com`)** | Registered `user`, Unauthorized Outsider | Has zero share grants; **blocked (`403`)** from every endpoint targeting User A's document |
| **Admin (`admin@example.com`)** | Elevated `role = 'admin'` (DB-only) | Permitted to inspect global audit trail (`/api/audit`), document audit (`/api/documents/[id]/audit`), and HMAC checkpoints; ordinary users cannot self-escalate to admin |

---

## 3. Detailed Hard-Gate Test Matrix (G1–G5)

### G1 — No Unauthorised Access

| Test ID | Procedure | Expected Result | Actual Result | Evidence |
|---|---|---|---|---|
| **G1-01** | Unauthenticated client calls protected SSR routes (`/dashboard`) and APIs (`/api/documents`, `/api/documents/[id]`, `/api/audit`) without session cookies. | SSR redirects (`307` to `/login`); API routes return `401 Unauthorized`. | **PASS** | `tests/backend-security.test.ts`, `scripts/verify-live-server.ts` |
| **G1-02** | User A uploads private PDF `"Board M&A Strategy"`. Before sharing, User B, User C, and User D call `GET /api/documents/[id]`, `/view`, and `/download`. | All 9 cross-user requests return `403 Forbidden`; no document bytes or metadata leak. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 125–142), `scripts/verify-live-server.ts` |
| **G1-03** | Attacker supplies malformed/guessed UUID strings in `/api/documents/[id]` and tamper-modified `tv_session` cookies. | Malformed IDs return `400 Bad Request`; missing UUIDs return `404`; tampered cookies return `401`. | **PASS** | `tests/backend-security.test.ts`, `tests/unit-validation-and-audit.test.ts` |
| **G1-04** | User uploads malicious `.html`, `.svg`, or HTML payload masquerading as `spoofed.pdf`, or attempts path traversal `../../etc/passwd` in filenames. | Dangerous MIME/extensions and mismatched magic bytes rejected (`400`); filenames sanitized to base name without traversal. | **PASS** | `tests/backend-security.test.ts`, `tests/unit-validation-and-audit.test.ts` |

### G2 — Immediate Revocation

| Test ID | Procedure | Expected Result | Actual Result | Evidence |
|---|---|---|---|---|
| **G2-01** | User A grants `view` share (`shareBId`) to User B. Verify User B accesses `/view` (`200`) and `/share/[shareBId]` (`307`). User A calls `DELETE /api/documents/[id]/shares/[userB.id]`. | `document_shares.revoked_at` set atomically; owner receives `200`. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts`, `scripts/verify-live-server.ts` |
| **G2-02** | Immediately after revocation, User B requests `GET /api/documents/[id]`, `GET /api/documents/[id]/view`, `GET /api/documents/[id]/download`, and `GET /api/shares/[shareBId]` (old share link). | Every subsequent request immediately returns `403 Forbidden`; `/view` responses carry `Cache-Control: no-store, no-cache, must-revalidate, private`. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 252–283), `scripts/verify-live-server.ts` |
| **G2-03** | User captures valid `tv_session` cookie, calls `POST /api/auth/logout`, and replays captured cookie on `GET /api/auth/me`. Re-login (session fixation check) with an existing cookie in request. | Logout revokes `jti` in `public.revoked_sessions`; replaying old cookie or stale pre-login cookie immediately returns `401 Unauthorized`. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 80–94), `scripts/verify-live-server.ts` |

### G3 — Permission Level Enforcement (`view` vs. `download`)

| Test ID | Procedure | Expected Result | Actual Result | Evidence |
|---|---|---|---|---|
| **G3-01** | User B has `view` share. User B requests `GET /api/documents/[id]/view` and then directly calls `GET /api/documents/[id]/download` and `GET /api/documents/[id]/download?permission=download`. | `/view` returns `200` (`Content-Disposition: inline`); direct `/download` and parameter tampering both return `403 Forbidden` and write `access_denied` audit entry. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 169–185), `scripts/verify-live-server.ts` |
| **G3-02** | User C has `download` share. User C requests `/view` and `/download`. | Both `/view` (`200`) and `/download` (`200`, `Content-Disposition: attachment`) succeed. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 188–198), `scripts/verify-live-server.ts` |

### G4 — Owner-Only Control

| Test ID | Procedure | Expected Result | Actual Result | Evidence |
|---|---|---|---|---|
| **G4-01** | Non-owners (User B with `view`, User C with `download`, User D unauthorized) attempt `POST /shares`, `DELETE /shares/[userId]`, `DELETE /api/documents/[id]`, and `GET /api/documents/[id]/audit`. | Every non-owner request is rejected with `403 Forbidden`. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 208–242), `scripts/verify-live-server.ts` |
| **G4-02** | User sends `{ "fullName": "Hack", "role": "admin" }` to `PATCH /api/profile`. Admin inspects `GET /api/documents/[id]/audit` and `GET /api/audit`. | Profile `.strict()` Zod schema rejects `role` escalation (`400`); elevated Admin reads global and per-document audit logs (`200`). | **PASS** | `tests/backend-security.test.ts`, `tests/phase5-hard-gate-matrix.test.ts` (lines 244–250) |

### G5 — Tamper-Evident Append-Only Audit Trail

| Test ID | Procedure | Expected Result | Actual Result | Evidence |
|---|---|---|---|---|
| **G5-01** | Perform `register`, `login`, `upload`, `share`, `view`, `download`, `revoke`, `access_denied`, `delete`, and `logout`; inspect `audit_logs` & `verifyAuditIntegrity()`. | Every action commits atomically with actor, action, document (when applicable), UTC timestamp, `prev_hash`, `entry_hash`, and HMAC checkpoints (`verifiedCheckpoints >= 2`). | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 286–302), `tests/backend-security.test.ts` |
| **G5-02** | Call `PATCH /api/audit`, `DELETE /api/audit`, and execute direct SQL `UPDATE`/`DELETE` against `public.audit_logs` and `public.audit_checkpoints`. | API rejects mutations with `405 Method Not Allowed`; PostgreSQL triggers raise `"append-only"` exception on both `audit_logs` and `audit_checkpoints`. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 292–298), `tests/backend-security.test.ts` |
| **G5-03** | Retry identical `/shares` request, send duplicate `idempotencyKey`, delete a document, and corrupt storage bytes out-of-band. | Duplicate operations return `200`/`404` without duplicate audit logs; deleted doc keeps historical audit trail (`ON DELETE RESTRICT` + soft-delete); corrupted file bytes detected via SHA-256 mismatch. | **PASS** | `tests/unit-validation-and-audit.test.ts`, `tests/backend-security.test.ts` |

### Additional Hardening Verification (Auth Rate Limiting & Storage Integrity)

| Test ID | Procedure | Expected Result | Actual Result | Evidence |
|---|---|---|---|---|
| **SEC-01** | Send 8 failed `POST /api/auth/login` requests for a user from one IP, followed by a 9th request. | First 8 return `401 Invalid credentials`; 9th returns `429 Too Many Requests` with `Retry-After` header via PostgreSQL `auth_rate_limits`. | **PASS** | `tests/phase5-hard-gate-matrix.test.ts` (lines 303–326), `scripts/verify-live-server.ts` |
| **SEC-02** | Corrupt stored file contents directly in storage vault and call `serveDocumentBytes()`. | Server verifies SHA-256 checksum against DB metadata and rejects delivery rather than serving tampered bytes. | **PASS** | `tests/unit-validation-and-audit.test.ts` |

---

## 4. Sample Observed Output Logs

```text
> trustvault@0.1.0 test
> vitest run

 ✓ tests/backend-security.test.ts (6 tests) 23990ms
 ✓ tests/unit-validation-and-audit.test.ts (4 tests) 13179ms
 ✓ tests/phase5-hard-gate-matrix.test.ts (1 test) 12403ms

 Test Files  3 passed (3)
      Tests  11 passed (11)
```

```text
> npx.cmd tsx scripts/verify-live-server.ts

> ✓ Production server healthy: {
>   ok: true,
>   service: 'TrustVault',
>   mode: 'local',
>   timestamp: '2026-12-10T18:22:32.024Z'
> }
> ✓ All authenticated UI routes return HTTP 200
> ✓ ALL live HTTP E2E checks (G1–G5 + checkpoints + 429 rate limit + logout replay + routes) PASSED!
> ```
>
> ---
>
> ## 5. Live Vercel + Supabase Production Output (`https://trust-vault-opal.vercel.app`)
>
> ```text
> Discovered CSS URLs: [ '/_next/static/css/03034b85620ee563.css' ]
> Discovered JS chunk URLs: 10
> ✓ CSS OK (29522 bytes, text/css; charset=utf-8): /_next/static/css/03034b85620ee563.css
> ✓ All 10 JavaScript bundle URLs returned HTTP 200 with application/javascript MIME type
> Testing live Vercel deployment at https://trust-vault-opal.vercel.app (run id=1796929143816)...
> ✓ 1. /api/health OK: {
>   ok: true,
>   service: 'TrustVault',
>   mode: 'supabase',
>   timestamp: '2026-12-10T18:59:05.883Z'
> }
> ✓ 2. Public routes, SSR /dashboard redirect (307), and API 401 checks passed
> ✓ 3. Registered 4 independent actors via live Supabase Auth + PostgreSQL
> ✓ 4. All authenticated SSR routes (200) and /api/users/directory passed
> ✓ 5. Private PDF upload to Supabase Storage succeeded (201) and HTML payload blocked (400)
> ✓ 6. G1 Unauthorized Access checks (B, C, D across metadata/view/download/audit) passed (403)
> ✓ 7. G3 VIEW vs DOWNLOAD enforcement & Supabase Storage retrieval passed
> ✓ 8. G4 Owner-only enforcement & role escalation rejection passed
> ✓ 9. G2 Immediate revocation verified across metadata, view, download, and share links
> ✓ 10. G5 Audit trail, HMAC checkpoints, 405 immutability, and delete preservation passed
> ✓ 11. Logout invalidation (401) & PostgreSQL login rate limiting (429) passed
>
> ALL 11 LIVE VERCEL + SUPABASE PRODUCTION VERIFICATION CHECKS PASSED!
> ```
