"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Download, Eye, Lock, Share2, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { formatBytes, formatTimestamp } from "@/components/FormatHelpers";

export interface DocumentListItem {
  id: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  ownerEmail: string;
  effectivePermission: string;
  canDownload: boolean;
  canManageSharing: boolean;
  canDelete: boolean;
  activeShareCount?: number;
  createdAt: string;
}

export function DocumentsTable({
  documents,
  caption,
  emptyTitle,
  emptyDescription,
  mode,
}: {
  documents: DocumentListItem[];
  caption: string;
  emptyTitle: string;
  emptyDescription: string;
  mode: "owned" | "shared";
}) {
  const router = useRouter();
  const captionId = useId();
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DocumentListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState("");

  const filtered = documents.filter((doc) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      doc.title.toLowerCase().includes(q) ||
      doc.originalFilename.toLowerCase().includes(q) ||
      doc.ownerEmail.toLowerCase().includes(q)
    );
  });

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback("");
    try {
      const res = await fetch(`/api/documents/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback(data?.error || "Failed to delete document.");
      } else {
        setFeedback(`Deleted "${deleteTarget.title}" and revoked all active shares.`);
        setDeleteTarget(null);
        router.refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <search className="w-full max-w-md">
          <label htmlFor={`search-${mode}`} className="visually-hidden">
            Filter documents
          </label>
          <input
            id={`search-${mode}`}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by title, filename, or owner email..."
            spellCheck={false}
            className="tv-input"
          />
        </search>
        {mode === "owned" && (
          <Link
            href="/upload"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90"
          >
            Upload Document
          </Link>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-3 text-sm text-[var(--text-primary)]"
        >
          {feedback}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
          <Lock className="mx-auto h-8 w-8 text-[var(--text-secondary)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            {search ? "No matching documents" : emptyTitle}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {search ? "Try clearing your search filter." : emptyDescription}
          </p>
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
          <table className="tv-table">
            <caption id={captionId} className="visually-hidden">
              {caption}
            </caption>
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">{mode === "owned" ? "Privacy & Shares" : "Shared By"}</th>
                <th scope="col">Access</th>
                <th scope="col">Size</th>
                <th scope="col">Uploaded</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((doc) => (
                <tr key={doc.id}>
                  <th scope="row">
                    <Link
                      href={`/documents/${doc.id}`}
                      className="font-semibold text-[var(--brand)] hover:underline"
                    >
                      {doc.title}
                    </Link>
                    <div className="mt-0.5 text-xs font-normal text-[var(--text-secondary)]">
                      {doc.originalFilename}
                    </div>
                  </th>
                  <td data-label={mode === "owned" ? "Shares" : "Shared By"}>
                    {mode === "owned" ? (
                      doc.activeShareCount && doc.activeShareCount > 0 ? (
                        <span className="inline-flex items-center rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--brand)]">
                          Shared ({doc.activeShareCount})
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-[var(--bg-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)]">
                          Private only
                        </span>
                      )
                    ) : (
                      <span className="text-xs text-[var(--text-secondary)]">{doc.ownerEmail}</span>
                    )}
                  </td>
                  <td data-label="Access">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        doc.effectivePermission === "view"
                          ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                          : "bg-[var(--success-soft)] text-[var(--success)]"
                      }`}
                    >
                      {doc.effectivePermission === "owner"
                        ? "Owner"
                        : doc.effectivePermission === "download"
                        ? "View + Download"
                        : "View only"}
                    </span>
                  </td>
                  <td data-label="Size" className="text-xs text-[var(--text-secondary)]">
                    {formatBytes(doc.sizeBytes)}
                  </td>
                  <td data-label="Uploaded" className="text-xs text-[var(--text-secondary)]">
                    {formatTimestamp(doc.createdAt)}
                  </td>
                  <td data-label="Actions">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open</span>
                      </Link>
                      {doc.canDownload && (
                        <a
                          href={`/api/documents/${doc.id}/download`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--brand)] hover:bg-[var(--bg-muted)]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Download</span>
                        </a>
                      )}
                      {doc.canManageSharing && (
                        <Link
                          href={`/documents/${doc.id}/shares`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                        >
                          <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Share</span>
                        </Link>
                      )}
                      {doc.canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          aria-label={`Delete ${doc.title}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--danger)] hover:opacity-85"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete document permanently?"
        description={
          deleteTarget
            ? `Deleting "${deleteTarget.title}" immediately revokes all active shares and removes the private stored file. Existing audit log entries will remain preserved for tamper-evident accountability.`
            : ""
        }
        confirmLabel="Delete document"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
