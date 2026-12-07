"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Eye, FileText, ShieldAlert } from "lucide-react";

interface DocumentPreviewProps {
  documentId: string;
  title: string;
  mimeType: string;
  canDownload: boolean;
}

export function DocumentPreview({
  documentId,
  title,
  mimeType,
  canDownload,
}: DocumentPreviewProps) {
  const [viewKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [textContent, setTextContent] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  const isText =
    mimeType.startsWith("text/") || mimeType === "application/json";
  const isImage = mimeType.startsWith("image/");
  const isPdf = mimeType === "application/pdf";

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    async function loadPreview() {
      try {
        const res = await fetch(`/api/documents/${documentId}/view`, {
          method: "GET",
          cache: "no-store",
          headers: {
            "x-view-instance": viewKey,
          },
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          if (!cancelled) {
            setErrorMsg(
              payload?.error || "Access denied or document is no longer available."
            );
            setStatus("error");
          }
          return;
        }

        if (isText) {
          const txt = await res.text();
          if (!cancelled) {
            setTextContent(txt);
            setStatus("ready");
          }
        } else {
          const blob = await res.blob();
          createdUrl = URL.createObjectURL(blob);
          if (!cancelled) {
            setObjectUrl(createdUrl);
            setStatus("ready");
          } else {
            URL.revokeObjectURL(createdUrl);
          }
        }
      } catch {
        if (!cancelled) {
          setErrorMsg("Unable to load preview from server.");
          setStatus("error");
        }
      }
    }

    loadPreview();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [documentId, isText, viewKey]);

  return (
    <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-[var(--brand)]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Protected Document Preview
          </h2>
        </div>
        {!canDownload && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-3 py-1 text-xs font-semibold text-[var(--warning)]">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            View-Only (Download disabled on server)
          </span>
        )}
      </div>

      {status === "loading" && (
        <div className="flex h-48 items-center justify-center rounded-xl bg-[var(--bg-muted)] text-sm text-[var(--text-secondary)]">
          Authorizing &amp; streaming protected preview...
        </div>
      )}

      {status === "error" && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--danger)]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Unable to view document</p>
            <p className="mt-1">{errorMsg}</p>
          </div>
        </div>
      )}

      {status === "ready" && isText && textContent !== null && (
        <pre
          onContextMenu={!canDownload ? (e) => e.preventDefault() : undefined}
          className={`max-h-[32rem] overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)] ${
            !canDownload ? "select-none" : ""
          }`}
        >
          {textContent}
        </pre>
      )}

      {status === "ready" && isImage && objectUrl && (
        <div className="flex justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={objectUrl}
            alt={`Preview of ${title}`}
            onContextMenu={!canDownload ? (e) => e.preventDefault() : undefined}
            draggable={canDownload}
            className="max-h-[36rem] rounded-lg object-contain"
          />
        </div>
      )}

      {status === "ready" && isPdf && objectUrl && (
        <iframe
          title={`PDF preview for ${title}`}
          src={canDownload ? objectUrl : `${objectUrl}#toolbar=0&navpanes=0`}
          className="h-[38rem] w-full rounded-xl border border-[var(--border-subtle)] bg-white"
        />
      )}

      {status === "ready" && !isText && !isImage && !isPdf && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-8 text-center">
          <FileText className="h-10 w-10 text-[var(--brand)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            Inline browser rendering is not supported for <code>{mimeType}</code>.
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {canDownload
              ? "Use the Download button above to open this document locally."
              : "Your view-only access was verified and recorded; ask the owner for download permission to save Office files."}
          </p>
        </div>
      )}

      {!canDownload && (
        <p className="text-xs text-[var(--text-secondary)]">
          Security note: TrustVault blocks the application download API (HTTP 403) for view-only users. As with all web applications, browser pixels remain visible on screen, so screenshots or device photos cannot be technically prevented.
        </p>
      )}
    </section>
  );
}
