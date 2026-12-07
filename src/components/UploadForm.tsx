"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Lock, UploadCloud } from "lucide-react";

export function UploadForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Please select a file to upload.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const form = new FormData();
      form.set("title", title.trim() || file.name.replace(/\.[^.]+$/, ""));
      form.set("description", description.trim());
      form.set("file", file);

      const res = await fetch("/api/documents", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Failed to upload document.");
        return;
      }

      router.push(`/documents/${data.document.id}`);
      router.refresh();
    } catch {
      setError("Network error while uploading document.");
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
          Max 25 MB. Allowed: PDF, PNG, JPEG, WebP, TXT, MD, CSV, JSON, DOC, DOCX, XLSX (HTML/SVG executable files are blocked).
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
            if (selected && !title.trim()) {
              setTitle(selected.name.replace(/\.[^.]+$/, ""));
            }
          }}
          className="tv-input mt-1.5 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--brand-soft)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--brand)]"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-5 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90 disabled:opacity-60"
      >
        <UploadCloud className="h-4 w-4" aria-hidden="true" />
        <span>{submitting ? "Encrypting & Uploading..." : "Upload Privately"}</span>
      </button>
    </form>
  );
}
