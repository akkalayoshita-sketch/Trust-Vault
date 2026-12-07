import Link from "next/link";
import { ArrowRight, FileLock2, History, KeyRound, ShieldCheck, UserX } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const user = await getCurrentUser();

  const guarantees = [
    {
      icon: FileLock2,
      title: "G1 — Server-Enforced Privacy",
      body: "Documents are private by default in non-public storage. Every API call, preview stream, and metadata read verifies your identity and share permission on the server.",
    },
    {
      icon: UserX,
      title: "G2 — Immediate Revocation",
      body: "Revoking access invalidates every share record inside PostgreSQL immediately with Cache-Control: no-store responses, blocking old links and IDs right away.",
    },
    {
      icon: KeyRound,
      title: "G3 & G4 — Least-Privilege Sharing",
      body: "View-only recipients cannot trigger the download endpoint (HTTP 403). Only document owners or admins can share, revoke, delete, or view full document logs.",
    },
    {
      icon: History,
      title: "G5 — Tamper-Evident Audit Trail",
      body: "Every upload, share, revoke, view, download, and login writes an atomic, SHA-256 hash-chained log protected by PostgreSQL append-only triggers.",
    },
  ];

  return (
    <AppShell user={user}>
      <div className="space-y-12 py-4">
        <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 sm:p-12">
          <div className="max-w-3xl space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--brand)]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Zero-Trust Document Vault &amp; Verifiable Audit Trail</span>
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-5xl">
              Share confidential files without losing control.
            </h1>

            <p className="text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              TrustVault ensures unauthorized users genuinely cannot reach your documents,
              enforces view-only vs. download permissions on the server, revokes access
              instantaneously, and maintains an append-only cryptographic audit trail.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              {user ? (
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand)] px-5 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90"
                >
                  <span>Go to Dashboard</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand)] px-5 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90"
                  >
                    <span>Create Free Account</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                  >
                    <span>Sign In</span>
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>

        <section aria-labelledby="guarantees-heading" className="space-y-5">
          <h2 id="guarantees-heading" className="text-xl font-bold text-[var(--text-primary)]">
            Verified Security Guarantees
          </h2>
          <div className="grid gap-5 md:grid-cols-2">
            {guarantees.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
                >
                  <div className="flex items-start gap-3.5">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </h3>
                      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                        {item.body}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
