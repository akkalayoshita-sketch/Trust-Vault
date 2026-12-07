import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DocumentActionsClient } from "@/components/DocumentActionsClient";
import { DocumentPreview } from "@/components/DocumentPreview";
import { formatBytes, formatTimestamp } from "@/components/FormatHelpers";
import { getCurrentUser } from "@/lib/auth";
import { getDocumentDetails } from "@/lib/documents";
import { ApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Document Details" };

export default async function DocumentDetailsPage(props: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { id } = await props.params;
  let details: Awaited<ReturnType<typeof getDocumentDetails>> | null = null;
  let deniedMessage = "";

  try {
    details = await getDocumentDetails(id, user);
  } catch (err) {
    deniedMessage =
      err instanceof ApiError
        ? err.message
        : "You do not have permission to access this document.";
  }

  if (!details) {
    return (
      <AppShell user={user}>
        <div className="mx-auto max-w-xl py-10">
          <section className="space-y-4 rounded-2xl border border-[var(--danger)] bg-[var(--danger-soft)] p-6 text-[var(--danger)]">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-bold">Access Denied or Unavailable</h1>
            </div>
            <p className="text-sm">{deniedMessage}</p>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Return to Dashboard</span>
            </Link>
          </section>
        </div>
      </AppShell>
    );
  }

  const { document: doc, shares } = details;
  const activeShares = shares.filter((s) => s.revokedAt === null);

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <Link
              href={doc.effectivePermission === "owner" ? "/documents" : "/shared"}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--brand)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to list</span>
            </Link>
            <h1 className="text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
              {doc.title}
            </h1>
            {doc.description && (
              <p className="max-w-3xl text-sm text-[var(--text-secondary)]">{doc.description}</p>
            )}
          </div>

          <DocumentActionsClient
            documentId={doc.id}
            title={doc.title}
            canDownload={doc.canDownload}
            canManageSharing={doc.canManageSharing}
            canDelete={doc.canDelete}
            canViewAudit={doc.canViewAudit}
          />
        </div>

        <section
          aria-label="Document security metadata"
          className="grid gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              Original File
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-[var(--text-primary)]">
              {doc.originalFilename}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {doc.mimeType} · {formatBytes(doc.sizeBytes)}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              Your Access Level
            </p>
            <p className="mt-1 text-sm font-semibold capitalize text-[var(--brand)]">
              {doc.effectivePermission}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Owner: {doc.ownerEmail}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              Uploaded
            </p>
            <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {formatTimestamp(doc.createdAt)}
            </p>
            {doc.canManageSharing && (
              <p className="text-xs text-[var(--text-secondary)]">
                {activeShares.length} active share{activeShares.length === 1 ? "" : "s"}
              </p>
            )}
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              SHA-256 Integrity
            </p>
            <p className="mt-1 truncate font-mono text-xs text-[var(--text-primary)]" title={doc.sha256Checksum}>
              {doc.sha256Checksum}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">Verified on every stream</p>
          </div>
        </section>

        <DocumentPreview
          documentId={doc.id}
          title={doc.title}
          mimeType={doc.mimeType}
          canDownload={doc.canDownload}
        />
      </div>
    </AppShell>
  );
}
