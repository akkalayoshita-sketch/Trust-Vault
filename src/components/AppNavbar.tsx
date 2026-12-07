"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Lock, LogOut, Menu, ShieldCheck } from "lucide-react";
import { HeaderThemeToggle } from "@/components/ThemeControls";

export interface NavbarUser {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
}

export function AppNavbar({ user }: { user: NavbarUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const authLinks = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/documents", label: "My Documents" },
    { href: "/shared", label: "Shared With Me" },
    { href: "/upload", label: "Upload" },
    { href: "/audit", label: "Audit Logs" },
    { href: "/settings", label: "Profile & Settings" },
  ];

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          href={user ? "/dashboard" : "/"}
          className="flex items-center gap-2.5 text-base font-bold tracking-tight text-[var(--text-primary)] no-underline"
        >
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--brand)] text-[var(--brand-ink)]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>TrustVault</span>
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {user ? (
            authLinks.map((item) => {
              const isCurrent =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isCurrent ? "page" : undefined}
                  className="nav-link rounded-lg px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)]"
                >
                  {item.label}
                </Link>
              );
            })
          ) : (
            <>
              <Link
                href="/"
                aria-current={pathname === "/" ? "page" : undefined}
                className="nav-link rounded-lg px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)]"
              >
                Overview
              </Link>
              <Link
                href="/login"
                aria-current={pathname === "/login" ? "page" : undefined}
                className="nav-link rounded-lg px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)]"
              >
                Log in
              </Link>
              <Link
                href="/register"
                aria-current={pathname === "/register" ? "page" : undefined}
                className="nav-link rounded-lg bg-[var(--brand)] px-3.5 py-2 text-sm font-semibold text-[var(--brand-ink)] hover:opacity-90"
              >
                Create account
              </Link>
            </>
          )}
        </nav>

        <div className="flex items-center gap-2">
          <HeaderThemeToggle />
          {user && (
            <>
              <span className="hidden items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] xl:inline-flex">
                <Lock className="h-3.5 w-3.5 text-[var(--brand)]" aria-hidden="true" />
                {user.email}
                {user.role === "admin" ? " (Admin)" : ""}
              </span>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="hidden items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)] disabled:opacity-50 lg:inline-flex"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{loggingOut ? "Signing out..." : "Sign out"}</span>
              </button>
            </>
          )}

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-primary-nav"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] lg:hidden"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
            <span>Menu</span>
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          id="mobile-primary-nav"
          aria-label="Mobile"
          className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 lg:hidden"
        >
          <ul className="space-y-1">
            {user ? (
              <>
                {authLinks.map((item) => {
                  const isCurrent =
                    pathname === item.href ||
                    (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={isCurrent ? "page" : undefined}
                        onClick={() => setMobileMenuOpen(false)}
                        className="nav-link block rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
                <li className="pt-2">
                  <button
                    type="button"
                    disabled={loggingOut}
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2.5 text-left text-sm font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{loggingOut ? "Signing out..." : "Sign out"}</span>
                  </button>
                </li>
              </>
            ) : (
              <>
                <li>
                  <Link
                    href="/"
                    aria-current={pathname === "/" ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className="nav-link block rounded-lg px-3 py-2.5 text-sm font-medium"
                  >
                    Overview
                  </Link>
                </li>
                <li>
                  <Link
                    href="/login"
                    aria-current={pathname === "/login" ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className="nav-link block rounded-lg px-3 py-2.5 text-sm font-medium"
                  >
                    Log in
                  </Link>
                </li>
                <li>
                  <Link
                    href="/register"
                    aria-current={pathname === "/register" ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className="nav-link block rounded-lg px-3 py-2.5 text-sm font-medium"
                  >
                    Create account
                  </Link>
                </li>
              </>
            )}
          </ul>
        </nav>
      )}
    </header>
  );
}
