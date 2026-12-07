# TrustVault — AI Prompt & Engineering Log (`PROMPTS.md`)

This log tracks the real prompts, technical decisions, AI/tooling errors caught during development, and verified fixes applied while building **TrustVault**.

---

## Entry 1 — Project Initialization & Next.js 16 Cache-Component Trap
- **Date:** 2026-12-07
- **Prompt / Goal:** Inspect the Windows environment, read the official Snovasys challenge requirements, and scaffold a clean Next.js + TypeScript + Tailwind CSS project inside `C:\Projects\Snovasys\TrustVault`.
- **What happened / What the tool produced:**
  1. Running `npm` directly in Windows PowerShell failed because `npm.ps1` is blocked by the system execution policy (`PSSecurityException`).
  2. Running `npx create-next-app@latest .` failed because npm package names cannot contain capital letters (`TrustVault`).
  3. The generated `next.config.ts` in Next.js `16.5.0` automatically enabled `cacheComponents: true` and `partialPrefetching: true`, and `create-next-app` installed `@types/node@^20`, which caused an `ERESOLVE` conflict when installing `vitest@5.1.2` on Node `v24.19.0`.
- **Why this mattered (especially for security):**
  - Leaving `cacheComponents: true` enabled in Next.js 16 causes visited App Router routes to remain mounted in a hidden React `<Activity>` state during navigation and changes `GET` route handler caching semantics. For TrustVault, **Guarantee G2 (immediate revocation)** requires that once a user's document share is revoked, navigating back or re-fetching never shows cached/hidden document data.
- **What was changed instead:**
  1. Standardized scripts/commands to invoke `npm.cmd` and `npx.cmd` on Windows.
  2. Scaffolded with lowercase package name `trustvault` and moved files cleanly to the repository root.
  3. Explicitly set `cacheComponents: false` in `next.config.ts`, added baseline security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`), and upgraded `@types/node` to `^24` to match Node `v24.19.0`.
- **Verification & Commit:** Verified `npx.cmd vitest --version` (`vitest/5.1.2`) and `npx.cmd tsc --noEmit` succeed cleanly. *(Commit link will be added once the private GitHub repository is connected and initial commit is pushed.)*
