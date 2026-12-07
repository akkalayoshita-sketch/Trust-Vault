"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Save } from "lucide-react";

export function ProfileSettingsForm({
  initialFullName,
  email,
  role,
}: {
  initialFullName: string;
  email: string;
  role: string;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(initialFullName);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Unable to update profile.");
        return;
      }
      setMessage("Profile name updated.");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form method="POST" onSubmit={onSubmit} className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-[var(--success)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success)]"
        >
          {message}
        </div>
      )}

      <div>
        <label htmlFor="profile-name" className="block text-sm font-medium text-[var(--text-primary)]">
          Full name <span aria-hidden="true">*</span>
        </label>
        <input
          id="profile-name"
          name="fullName"
          type="text"
          required
          minLength={2}
          maxLength={120}
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className="tv-input mt-1.5"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="profile-email" className="block text-sm font-medium text-[var(--text-primary)]">
            Registered email
          </label>
          <input
            id="profile-email"
            type="email"
            disabled
            value={email}
            className="tv-input mt-1.5 opacity-75"
          />
        </div>
        <div>
          <label htmlFor="profile-role" className="block text-sm font-medium text-[var(--text-primary)]">
            Account role
          </label>
          <input
            id="profile-role"
            type="text"
            disabled
            value={role}
            className="tv-input mt-1.5 capitalize opacity-75"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90 disabled:opacity-60"
      >
        <Save className="h-4 w-4" aria-hidden="true" />
        <span>{saving ? "Saving..." : "Save Profile"}</span>
      </button>
    </form>
  );
}
