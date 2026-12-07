import type { ReactNode } from "react";
import { AppNavbar, type NavbarUser } from "@/components/AppNavbar";

export function AppShell({
  user,
  children,
}: {
  user: NavbarUser | null;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppNavbar user={user} />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        {children}
      </main>
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 text-xs text-[var(--text-secondary)] sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <span>TrustVault — Server-enforced private document vault &amp; append-only audit trail</span>
          <span>Snovasys Fresher Hiring Challenge 2026</span>
        </div>
      </footer>
    </div>
  );
}
