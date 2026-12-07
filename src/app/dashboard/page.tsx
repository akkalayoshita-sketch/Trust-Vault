import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, FileText, History, ShieldAlert, UploadCloud, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatActionBadge, formatBytes, formatTimestamp } from "@/components/FormatHelpers";
import { listAuditLogsForActor, verifyAuditIntegrity } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listMyDocuments, listSharedWithMe } from "@/lib/documents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const db = await getDb();
  const [owned, shared, recentLogs, integrity] = await Promise.all([
    listMyDocuments(user),
    listSharedWithMe(user),
    listAuditLogsForActor(db, user, { limit: 8 }),
    verifyAuditIntegrity(db),
  ]);

  const activeSharesTotal = owned.reduce((sum, doc) => sum + (doc.activeShareCount ?? 0), 0);

  return (
    <AppShell user={user}>
      <div className="space-y-8">
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
              Welcome back, {user.fullName}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Manage private files, active colleague shares, and verifiable audit events.
            </p>
          </div>
          <Link
            href="/upload"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90"
          >
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            <span>Upload Private Document</span>
          </Link>
        </section>

        <section aria-label="Vault overview statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/documents"
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 hover:border-[var(--brand)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text-secondary)]">My Documents</span>
              <FileText className="h-5 w-5 text-[var(--brand)]" aria-hidden="true" />
            </div>
            <p className="mt-3 text-3xl font-bold text-[var(--text-primary)]">{owned.length}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">Private by default</p>
          </Link>

          <Link
            href="/shared"
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 hover:border-[var(--brand)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text-secondary)]">Shared With Me</span>
              <Users className="h-5 w-5 text-[var(--brand)]" aria-hidden="true" />
            </div>
            <p className="mt-3 text-3xl font-bold text-[var(--text-primary)]">{shared.length}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">Active colleague permissions</p>
          </Link>

          <Link
            href="/documents"
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 hover:border-[var(--brand)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text-secondary)]">Active Grants</span>
              <UploadCloud className="h-5 w-5 text-[var(--success)]" aria-hidden="true" />
            </div>
            <p className="mt-3 text-3xl font-bold text-[var(--text-primary)]">{activeSharesTotal}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">Across your documents</p>
          </Link>

          <Link
            href="/audit"
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 hover:border-[var(--brand)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text-secondary)]">Audit Chain</span>
              {integrity.valid ? (
                <CheckCircle2 className="h-5 w-5 text-[var(--success)]" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-[var(--danger)]" aria-hidden="true" />
              )}
            </div>
            <p className="mt-3 text-xl font-bold text-[var(--text-primary)]">
              {integrity.valid ? "Verified Intact" : "Alert Detected"}
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {recentLogs.length} visible recent events
            </p>
          </Link>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">Recent Documents</h2>
              <Link href="/documents" className="text-sm font-medium text-[var(--brand)] hover:underline">
                View all
              </Link>
            </div>
            {owned.length === 0 && shared.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                No documents yet. Upload your first confidential file to get started.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {[...owned.slice(0, 4), ...shared.slice(0, 3)].slice(0, 5).map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="block truncate text-sm font-semibold text-[var(--brand)] hover:underline"
                      >
                        {doc.title}
                      </Link>
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {doc.originalFilename} · {formatBytes(doc.sizeBytes)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--bg-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
                      {doc.effectivePermission}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--text-primary)]">
                <History className="h-4 w-4 text-[var(--brand)]" aria-hidden="true" />
                <span>Recent Security Audit Events</span>
              </h2>
              <Link href="/audit" className="text-sm font-medium text-[var(--brand)] hover:underline">
                Full trail
              </Link>
            </div>
            {recentLogs.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">No audit records recorded yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {recentLogs.slice(0, 5).map((entry) => {
                  const badge = formatActionBadge(entry.action);
                  return (
                    <li key={entry.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge.tone}`}>
                            {badge.label}
                          </span>
                          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {entry.documentTitle || "Account / Session"}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
                          Actor: {entry.actorEmail}
                          {entry.targetEmail ? ` → ${entry.targetEmail}` : ""}
                        </p>
                      </div>
                      <time className="shrink-0 text-xs text-[var(--text-secondary)]">
                        {formatTimestamp(entry.createdAt)}
                      </time>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
