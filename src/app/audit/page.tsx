import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuditLogsClient } from "@/components/AuditLogsClient";
import { listAuditLogsForActor, verifyAuditIntegrity } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { ApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Audit Logs" };

export default async function AuditLogsPage(props: {
  searchParams: Promise<{ documentId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { documentId } = await props.searchParams;
  const db = await getDb();

  let logs: Awaited<ReturnType<typeof listAuditLogsForActor>> = [];
  let integrity: Awaited<ReturnType<typeof verifyAuditIntegrity>> = {
    valid: true,
    totalEntries: 0,
    verifiedCheckpoints: 0,
  };
  let deniedMessage = "";

  try {
    [logs, integrity] = await Promise.all([
      listAuditLogsForActor(db, user, { documentId, limit: 200 }),
      verifyAuditIntegrity(db),
    ]);
  } catch (err) {
    deniedMessage =
      err instanceof ApiError
        ? err.message
        : "You do not have permission to view this audit trail.";
  }

  if (deniedMessage) {
    return (
      <AppShell user={user}>
        <div className="mx-auto max-w-xl py-10">
          <section className="space-y-4 rounded-2xl border border-[var(--danger)] bg-[var(--danger-soft)] p-6 text-[var(--danger)]">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-bold">Owner-Only Audit Trail (403)</h1>
            </div>
            <p className="text-sm">{deniedMessage}</p>
            <Link
              href="/audit"
              className="inline-flex items-center rounded-xl bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)]"
            >
              View Your Audit Logs
            </Link>
          </section>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            {user.role === "admin" ? "System Audit Trail (Admin)" : "Document & Session Audit Logs"}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Append-only log of uploads, shares, revocations, views, downloads, deletions, access denials, and logins.
          </p>
        </div>

        <AuditLogsClient
          initialLogs={logs}
          initialValid={integrity.valid}
          initialBrokenReason={integrity.reason}
          initialVerifiedCheckpoints={integrity.verifiedCheckpoints ?? 0}
          filteredDocumentId={documentId}
        />
      </div>
    </AppShell>
  );
}
