"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";

export function RegisterForm() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Registration failed. Please check your details.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while creating account.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form method="POST" onSubmit={onSubmit} className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      <div>
        <label htmlFor="reg-name" className="block text-sm font-medium text-[var(--text-primary)]">
          Full name <span aria-hidden="true">*</span>
        </label>
        <input
          id="reg-name"
          name="fullName"
          type="text"
          required
          minLength={2}
          maxLength={120}
          autoComplete="name"
          enterKeyHint="next"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className="tv-input mt-1.5"
        />
      </div>

      <div>
        <label htmlFor="reg-email" className="block text-sm font-medium text-[var(--text-primary)]">
          Email address <span aria-hidden="true">*</span>
        </label>
        <span id="reg-email-hint" className="mt-0.5 block text-xs text-[var(--text-secondary)]">
          Format: you@example.com
        </span>
        <input
          id="reg-email"
          name="email"
          type="email"
          required
          autoComplete="username"
          spellCheck={false}
          enterKeyHint="next"
          aria-describedby="reg-email-hint"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="tv-input mt-1.5"
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="reg-password"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Password <span aria-hidden="true">*</span>
          </label>
          <button
            type="button"
            aria-pressed={showPassword}
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--brand)] hover:bg-[var(--brand-soft)]"
          >
            {showPassword ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{showPassword ? "Hide" : "Show"}</span>
          </button>
        </div>
        <span id="reg-pw-rules" className="mt-0.5 block text-xs text-[var(--text-secondary)]">
          Minimum 8 characters with at least one letter and one number.
        </span>
        <input
          id="reg-password"
          name="password"
          type={showPassword ? "text" : "password"}
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          enterKeyHint="done"
          aria-describedby="reg-pw-rules"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="tv-input mt-1.5"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-[var(--brand)] px-4 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? "Creating account..." : "Create TrustVault account"}
      </button>

      <p className="text-center text-sm text-[var(--text-secondary)]">
        Already registered?{" "}
        <Link href="/login" className="font-semibold text-[var(--brand)] hover:underline">
          Log in
        </Link>
      </p>
    </form>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Invalid email or password.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form method="POST" onSubmit={onSubmit} className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
        >
          {error}
        </div>
      )}

      <div>
        <label htmlFor="login-email" className="block text-sm font-medium text-[var(--text-primary)]">
          Email address <span aria-hidden="true">*</span>
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          required
          autoComplete="username"
          spellCheck={false}
          enterKeyHint="next"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="tv-input mt-1.5"
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Password <span aria-hidden="true">*</span>
          </label>
          <button
            type="button"
            aria-pressed={showPassword}
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--brand)] hover:bg-[var(--brand-soft)]"
          >
            {showPassword ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{showPassword ? "Hide" : "Show"}</span>
          </button>
        </div>
        <input
          id="login-password"
          name="password"
          type={showPassword ? "text" : "password"}
          required
          autoComplete="current-password"
          enterKeyHint="done"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="tv-input mt-1.5"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-[var(--brand)] px-4 py-3 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? "Signing in..." : "Sign in to TrustVault"}
      </button>

      <p className="text-center text-sm text-[var(--text-secondary)]">
        New to TrustVault?{" "}
        <Link href="/register" className="font-semibold text-[var(--brand)] hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
