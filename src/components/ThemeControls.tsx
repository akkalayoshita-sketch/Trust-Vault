"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type StoredScheme = "system" | "light" | "dark";

function readStoredScheme(): StoredScheme {
  if (typeof window === "undefined") return "system";
  try {
    const val = localStorage.getItem("color-scheme");
    if (val === "light" || val === "dark") return val;
  } catch {
    // ignore storage restrictions
  }
  return "system";
}

function readSystemDark(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function subscribeThemeStore(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => callback();
  mq.addEventListener("change", handler);
  window.addEventListener("storage", handler);
  window.addEventListener("tv-theme-change", handler);
  return () => {
    mq.removeEventListener("change", handler);
    window.removeEventListener("storage", handler);
    window.removeEventListener("tv-theme-change", handler);
  };
}

function applyScheme(scheme: StoredScheme) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", scheme === "system" ? "light dark" : scheme);
  }
  try {
    if (scheme === "system") {
      localStorage.removeItem("color-scheme");
    } else {
      localStorage.setItem("color-scheme", scheme);
    }
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new Event("tv-theme-change"));
}

export function HeaderThemeToggle() {
  const stored = useSyncExternalStore(
    subscribeThemeStore,
    readStoredScheme,
    () => "system" as StoredScheme
  );
  const systemDark = useSyncExternalStore(subscribeThemeStore, readSystemDark, () => false);
  const renderedIsDark = stored === "dark" || (stored === "system" && systemDark);

  function handleToggle() {
    const target: "light" | "dark" = renderedIsDark ? "light" : "dark";
    const systemPref: "light" | "dark" = systemDark ? "dark" : "light";
    const next: StoredScheme = target === systemPref ? "system" : target;
    applyScheme(next);
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
      aria-label={renderedIsDark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {renderedIsDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">{renderedIsDark ? "Light" : "Dark"}</span>
    </button>
  );
}

export function SettingsThemeSelector() {
  const stored = useSyncExternalStore(
    subscribeThemeStore,
    readStoredScheme,
    () => "system" as StoredScheme
  );
  const systemDark = useSyncExternalStore(subscribeThemeStore, readSystemDark, () => false);

  const options: { value: StoredScheme; label: string; icon: typeof Sun }[] = [
    {
      value: "system",
      label: `System (Currently ${systemDark ? "dark" : "light"})`,
      icon: Monitor,
    },
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
  ];

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-[var(--text-primary)]">
        Appearance theme
      </legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {options.map((opt) => {
          const Icon = opt.icon;
          const active = stored === opt.value;
          return (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3.5 text-sm font-medium transition ${
                active
                  ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              }`}
            >
              <input
                type="radio"
                name="theme-preference"
                value={opt.value}
                checked={active}
                onChange={() => applyScheme(opt.value)}
                className="h-4 w-4"
              />
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{opt.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
