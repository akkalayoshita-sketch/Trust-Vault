"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, History, Share2, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";

export function DocumentActionsClient({
  documentId,
  title,
  canDownload,
  canManageSharing,
  canDelete,
  canViewAudit,
}: {
  documentId: string;
  title: string;
  canDownload: boolean;
  canManageSharing: boolean;
  canDelete: boolean;
  canViewAudit: boolean;
}) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    setDeleting(true);
    setError("");
    try {
      const res = await fetch(`/api/documents/${documentId}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Unable to delete document.");
        return;
      }
      setConfirmOpen(false);
      router.push("/documents");
      router.refresh();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {canDownload && (
          <a
            href={`/api/documents/${documentId}/download`}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Download File</span>
          </a>
        )}
        {canManageSharing && (
          <Link
            href={`/documents/${documentId}/shares`}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            <span>Manage Sharing</span>
          </Link>
        )}
        {canViewAudit && (
          <Link
            href={`/audit?documentId=${documentId}`}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>View Audit Trail</span>
          </Link>
        )}
        {canDelete && (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--danger)] hover:opacity-90"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Delete</span>
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-[var(--danger)]">
          {error}
        </p>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Delete document permanently?"
        description={`Deleting "${title}" immediately invalidates all shared access and removes the private file bytes. Its historical audit trail remains intact.`}
        confirmLabel="Delete document"
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
