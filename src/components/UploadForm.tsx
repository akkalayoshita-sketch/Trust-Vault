"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Lock, UploadCloud } from "lucide-react";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export function UploadForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [uploadedDocId, setUploadedDocId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Please select a file to upload.");
      return;
    }
    if (file.size === 0) {
      setError("Uploaded file cannot be empty.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("File exceeds the 4 MB maximum upload size.");
      return;
    }

    setSubmitting(true);
    setProgress(0);
    setUploadedDocId(null);
    setError("");

    try {
      const form = new FormData();
      form.set("title", title.trim() || file.name.replace(/\.[^.]+$/, ""));
      form.set("description", description.trim());
      form.set("file", file);

      const data = await new Promise<{ document?: { id: string }; error?: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/documents");
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            setProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
          }
        };
        xhr.onload = () => {
          setProgress(100);
          let parsed: { document?: { id: string }; error?: string } | null = null;
          try {
            parsed = JSON.parse(xhr.responseText);
          } catch {
            parsed = null;
          }
          if (xhr.status >= 200 && xhr.status < 300 && parsed?.document?.id) {
            resolve(parsed);
          } else {
            reject(new Error(parsed?.error || "Failed to upload document."));
          }
        };
        xhr.onerror = () => reject(new Error("Network error while uploading document."));
        xhr.send(form);
      });

      const docId = data.document!.id;
      setUploadedDocId(docId);
      router.push(`/documents/${docId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error while uploading document.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form method="POST" onSubmit={onSubmit} className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-[var(--brand)]/30 bg-[var(--brand-soft)] px-4 py-3 text-xs text-[var(--brand)]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Private by default:</strong> Uploaded files are stored in private server-controlled storage with no public URL and are visible only to you until you grant explicit per-user access.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      {uploadedDocId && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--success)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success)]"
        >
          <span>Document uploaded privately.</span>
          <div className="flex gap-3 text-xs font-semibold">
            <Link href={`/documents/${uploadedDocId}`} className="underline">
              Open Document
            </Link>
            <Link href={`/documents/${uploadedDocId}/shares`} className="underline">
              Manage Shares
            </Link>
          </div>
        </div>
      )}

      <div>
        <label htmlFor="upload-title" className="block text-sm font-medium text-[var(--text-primary)]">
          Document title <span aria-hidden="true">*</span>
        </label>
        <input
          id="upload-title"
          name="title"
          type="text"
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Q4 Architecture Specification"
          className="tv-input mt-1.5"
        />
      </div>

      <div>
        <label htmlFor="upload-desc" className="block text-sm font-medium text-[var(--text-primary)]">
          Description (optional)
        </label>
        <textarea
          id="upload-desc"
          name="description"
          rows={3}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional context for recipients and audit clarity..."
          className="tv-input mt-1.5 min-h-24"
        />
      </div>

      <div>
        <label htmlFor="upload-file" className="block text-sm font-medium text-[var(--text-primary)]">
          Select file <span aria-hidden="true">*</span>
        </label>
        <span id="upload-file-hint" className="mt-0.5 block text-xs text-[var(--text-secondary)]">
          Max 4 MB. Allowed: PDF, PNG, JPEG, WebP, TXT, MD, CSV, JSON, DOC, DOCX, XLSX (HTML/SVG executable files are blocked).
        </span>
        <input
          id="upload-file"
          name="file"
          type="file"
          required
          aria-describedby="upload-file-hint"
          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.json,.doc,.docx,.xlsx"
          onChange={(e) => {
            const selected = e.target.files?.[0] ?? null;
            setFile(selected);
            if (selected && selected.size > MAX_UPLOAD_BYTES) {
              setError("File exceeds the 4 MB maximum upload size.");
            } else {
              setError("");
            }
            if (selected && !title.trim()) {
              setTitle(selected.name.replace(/\.[^.]+$/, ""));
            }
          }}
          className="tv-input mt-1.5 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--brand-soft)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--brand)]"
        />
      </div>

      {submitting && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Uploading privately...</span>
            <span>{progress}%</span>
          </div>
          <progress
            value={progress}
            max={100}
            aria-label="Document upload progress"
            className="h-2 w-full overflow-hidden rounded-full"
          />
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-5 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90 disabled:opacity-60"
      >
        <UploadCloud className="h-4 w-4" aria-hidden="true" />
        <span>{submitting ? "Uploading Privately..." : "Upload Privately"}</span>
      </button>
    </form>
  );
}
