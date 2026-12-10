"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Check, Copy, ShieldX, UserPlus } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { formatTimestamp } from "@/components/FormatHelpers";

export interface ShareItem {
  id: string;
  documentId: string;
  sharedWithUserId: string;
  recipientEmail: string;
  recipientName: string;
  permission: "view" | "download";
  createdAt: string;
  revokedAt: string | null;
}

export interface DirectoryRecipient {
  id: string;
  email: string;
  fullName: string;
}

export function ShareManagerClient({
  documentId,
  initialShares,
  initialDirectoryUsers = [],
}: {
  documentId: string;
  initialShares: ShareItem[];
  initialDirectoryUsers?: DirectoryRecipient[];
}) {
  const router = useRouter();
  const captionId = useId();
  const [shares, setShares] = useState<ShareItem[]>(initialShares);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryRecipient[]>(initialDirectoryUsers);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [permission, setPermission] = useState<"view" | "download">("view");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ShareItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/users/directory", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.users)) {
          setDirectoryUsers(data.users);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function refreshShares() {
    const res = await fetch(`/api/documents/${documentId}/shares`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setShares(data.shares);
    }
    router.refresh();
  }

  async function handleGrantShare(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setStatusMsg("");
    try {
      const res = await fetch(`/api/documents/${documentId}/shares`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientEmail, permission }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Unable to share document.");
        return;
      }
      setStatusMsg(
        data.unchanged
          ? `${recipientEmail} already had ${permission} permission.`
          : `Granted ${permission} permission to ${recipientEmail}.`
      );
      setRecipientEmail("");
      await refreshShares();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokeConfirmed() {
    if (!revokeTarget) return;
    setRevoking(true);
    setError("");
    setStatusMsg("");
    try {
      const res = await fetch(
        `/api/documents/${documentId}/shares/${revokeTarget.sharedWithUserId}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Failed to revoke access.");
        return;
      }
      setStatusMsg(
        `Immediately revoked access for ${revokeTarget.recipientEmail}. Any previous links are now invalid.`
      );
      setRevokeTarget(null);
      await refreshShares();
    } finally {
      setRevoking(false);
    }
  }

  async function copyShareLink(shareId: string) {
    const link = `${window.location.origin}/share/${shareId}`;
    await navigator.clipboard.writeText(link);
    setCopiedId(shareId);
    setTimeout(() => setCopiedId((curr) => (curr === shareId ? null : curr)), 2000);
  }

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--text-primary)]">
          <UserPlus className="h-5 w-5 text-[var(--brand)]" aria-hidden="true" />
          <span>Grant or Update User Access</span>
        </h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Share with a specific registered user email. Only that authenticated user can open the resulting share link.
        </p>

        <form method="POST" onSubmit={handleGrantShare} className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="md:col-span-1">
            <label htmlFor="share-email" className="block text-sm font-medium text-[var(--text-primary)]">
              Recipient email <span aria-hidden="true">*</span>
            </label>
            <input
              id="share-email"
              name="recipientEmail"
              type="email"
              required
              list="registered-recipients-list"
              spellCheck={false}
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="colleague@example.com"
              className="tv-input mt-1.5"
            />
            <datalist id="registered-recipients-list">
              {directoryUsers.map((u) => (
                <option key={u.id} value={u.email}>
                  {u.fullName}
                </option>
              ))}
            </datalist>
          </div>

          <fieldset className="md:col-span-1">
            <legend className="text-sm font-medium text-[var(--text-primary)]">
              Permission level
            </legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium ${
                  permission === "view"
                    ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                }`}
              >
                <input
                  type="radio"
                  name="permission"
                  value="view"
                  checked={permission === "view"}
                  onChange={() => setPermission("view")}
                />
                <span>View only</span>
              </label>
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium ${
                  permission === "download"
                    ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                }`}
              >
                <input
                  type="radio"
                  name="permission"
                  value="download"
                  checked={permission === "download"}
                  onChange={() => setPermission("download")}
                />
                <span>Download</span>
              </label>
            </div>
          </fieldset>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[var(--brand)] px-4 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? "Saving permission..." : "Grant / Update Access"}
            </button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
          >
            {error}
          </div>
        )}
        {statusMsg && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-[var(--success)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success)]"
          >
            {statusMsg}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          Share History &amp; Active Recipients
        </h2>
        {shares.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            This document is currently private and has not been shared with anyone.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
            <table className="tv-table">
              <caption id={captionId} className="visually-hidden">
                Document access grants and revocation status
              </caption>
              <thead>
                <tr>
                  <th scope="col">Recipient</th>
                  <th scope="col">Permission</th>
                  <th scope="col">Status</th>
                  <th scope="col">Granted</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shares.map((s) => {
                  const isActive = s.revokedAt === null;
                  return (
                    <tr key={s.id}>
                      <th scope="row">
                        <div>{s.recipientName}</div>
                        <div className="text-xs font-normal text-[var(--text-secondary)]">
                          {s.recipientEmail}
                        </div>
                      </th>
                      <td data-label="Permission">
                        <span className="rounded-full bg-[var(--bg-muted)] px-2.5 py-0.5 text-xs font-semibold capitalize">
                          {s.permission}
                        </span>
                      </td>
                      <td data-label="Status">
                        {isActive ? (
                          <span className="rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--success)]">
                            Active
                          </span>
                        ) : (
                          <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--danger)]">
                            Revoked {formatTimestamp(s.revokedAt!)}
                          </span>
                        )}
                      </td>
                      <td data-label="Granted" className="text-xs text-[var(--text-secondary)]">
                        {formatTimestamp(s.createdAt)}
                      </td>
                      <td data-label="Actions">
                        {isActive ? (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => copyShareLink(s.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                            >
                              {copiedId === s.id ? (
                                <Check className="h-3.5 w-3.5 text-[var(--success)]" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{copiedId === s.id ? "Copied" : "Copy Link"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRevokeTarget(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--danger)] hover:opacity-85"
                            >
                              <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Revoke Immediately</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--text-secondary)]">Link invalidated</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={revokeTarget !== null}
        title="Revoke access immediately?"
        description={
          revokeTarget
            ? `Revoking ${revokeTarget.recipientEmail} immediately blocks all document endpoints, previews, downloads, and previously copied share links.`
            : ""
        }
        confirmLabel="Revoke Access"
        busy={revoking}
        onConfirm={handleRevokeConfirmed}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}
