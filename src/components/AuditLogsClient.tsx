"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatActionBadge, formatTimestamp } from "@/components/FormatHelpers";

export interface AuditLogItem {
  seq: number;
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  documentId: string | null;
  documentTitle: string | null;
  targetUserId: string | null;
  targetEmail: string | null;
  permissionLevel: string | null;
  entryHash: string;
  createdAt: string;
}

export function AuditLogsClient({
  initialLogs,
  initialValid,
  initialBrokenReason,
  initialVerifiedCheckpoints = 0,
  filteredDocumentId,
}: {
  initialLogs: AuditLogItem[];
  initialValid: boolean;
  initialBrokenReason?: string;
  initialVerifiedCheckpoints?: number;
  filteredDocumentId?: string;
}) {
  const captionId = useId();
  const [actionFilter, setActionFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [chainValid, setChainValid] = useState(initialValid);
  const [brokenReason, setBrokenReason] = useState(initialBrokenReason || "");
  const [verifiedCheckpoints, setVerifiedCheckpoints] = useState(initialVerifiedCheckpoints);

  const visibleLogs = initialLogs.filter((item) => {
    if (actionFilter !== "all" && item.action !== actionFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.actorEmail.toLowerCase().includes(q) ||
      (item.documentTitle || "").toLowerCase().includes(q) ||
      (item.targetEmail || "").toLowerCase().includes(q) ||
      item.action.toLowerCase().includes(q)
    );
  });

  async function reverifyChain() {
    setVerifying(true);
    try {
      const res = await fetch("/api/audit/verify", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setChainValid(Boolean(data.integrity?.valid));
        setBrokenReason(data.integrity?.reason || "");
        if (typeof data.integrity?.verifiedCheckpoints === "number") {
          setVerifiedCheckpoints(data.integrity.verifiedCheckpoints);
        }
      }
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-6">
      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 ${
          chainValid
            ? "border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]"
            : "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]"
        }`}
      >
        <div className="flex items-start gap-3">
          {chainValid ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <div className="text-sm">
            <p className="font-semibold">
              {chainValid
                ? "SHA-256 Hash Chain Verified Intact (Append-Only)"
                : "Audit Chain Verification Alert"}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {chainValid
                ? `Database triggers block UPDATE and DELETE on audit_logs and audit_checkpoints (${verifiedCheckpoints} HMAC checkpoints verified); no edits or gaps detected.`
                : brokenReason || "An unexpected discrepancy was detected in the audit chain."}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={verifying}
          onClick={reverifyChain}
          className="inline-flex items-center gap-2 rounded-xl border border-current/25 bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{verifying ? "Verifying..." : "Re-verify Chain"}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <search>
            <label htmlFor="audit-search" className="visually-hidden">
              Search audit logs
            </label>
            <input
              id="audit-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter actor, recipient, or document..."
              spellCheck={false}
              className="tv-input w-72"
            />
          </search>

          <div>
            <label htmlFor="audit-action-filter" className="visually-hidden">
              Filter by action type
            </label>
            <select
              id="audit-action-filter"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="tv-input w-48"
            >
              <option value="all">All actions</option>
              <option value="upload">Upload</option>
              <option value="share">Share</option>
              <option value="revoke">Revoke</option>
              <option value="view">View</option>
              <option value="download">Download</option>
              <option value="delete">Delete</option>
              <option value="access_denied">Access Denied</option>
              <option value="login">Login</option>
              <option value="register">Register</option>
              <option value="logout">Logout</option>
            </select>
          </div>
        </div>

        {filteredDocumentId && (
          <Link
            href="/audit"
            className="text-xs font-semibold text-[var(--brand)] hover:underline"
          >
            Clear document filter
          </Link>
        )}
      </div>

      {visibleLogs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-[var(--text-secondary)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            No matching audit entries
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Security events for your documents and sessions appear here automatically.
          </p>
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
          <table className="tv-table">
            <caption id={captionId} className="visually-hidden">
              Immutable append-only security audit log
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Action</th>
                <th scope="col">Actor</th>
                <th scope="col">Document</th>
                <th scope="col">Target / Level</th>
                <th scope="col">Timestamp</th>
                <th scope="col">Entry Hash</th>
              </tr>
            </thead>
            <tbody>
              {visibleLogs.map((log) => {
                const badge = formatActionBadge(log.action);
                return (
                  <tr key={log.id}>
                    <th scope="row" className="font-mono text-xs text-[var(--text-secondary)]">
                      #{log.seq}
                    </th>
                    <td data-label="Action">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.tone}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td data-label="Actor" className="text-xs text-[var(--text-primary)]">
                      {log.actorEmail}
                    </td>
                    <td data-label="Document" className="text-xs">
                      {log.documentTitle ? (
                        log.documentId ? (
                          <Link
                            href={`/documents/${log.documentId}`}
                            className="font-medium text-[var(--brand)] hover:underline"
                          >
                            {log.documentTitle}
                          </Link>
                        ) : (
                          <span>{log.documentTitle}</span>
                        )
                      ) : (
                        <span className="text-[var(--text-secondary)]">—</span>
                      )}
                    </td>
                    <td data-label="Target / Level" className="text-xs text-[var(--text-secondary)]">
                      {log.targetEmail ? (
                        <span>
                          {log.targetEmail}
                          {log.permissionLevel ? ` (${log.permissionLevel})` : ""}
                        </span>
                      ) : log.permissionLevel ? (
                        <span className="capitalize">{log.permissionLevel}</span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="Timestamp" className="whitespace-nowrap text-xs text-[var(--text-secondary)]">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td data-label="Entry Hash" className="font-mono text-xs text-[var(--text-secondary)]">
                      <span title={log.entryHash}>{log.entryHash.slice(0, 12)}…</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
