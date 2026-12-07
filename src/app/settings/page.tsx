import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ProfileSettingsForm } from "@/components/SettingsClient";
import { SettingsThemeSelector } from "@/components/ThemeControls";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profile & Settings" };

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-3xl space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">Profile &amp; Settings</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage your account details, visual theme preference, and review TrustVault security controls.
          </p>
        </div>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h2 className="mb-4 text-lg font-semibold text-[var(--text-primary)]">Account Profile</h2>
          <ProfileSettingsForm
            initialFullName={user.fullName}
            email={user.email}
            role={user.role}
          />
          <p className="mt-4 text-xs text-[var(--text-secondary)]">
            Account ID: <code className="font-mono">{user.id}</code>
          </p>
        </section>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h2 className="mb-4 text-lg font-semibold text-[var(--text-primary)]">Display Preferences</h2>
          <SettingsThemeSelector />
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--brand)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              Security &amp; View-Only Boundary
            </h2>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--text-secondary)]">
            <li>
              <strong>Server-side verification:</strong> Every document preview, download, share, revoke, and audit query checks your active session and PostgreSQL permissions on the server.
            </li>
            <li>
              <strong>Immediate revocation:</strong> Revoking a colleague&apos;s share takes effect instantly inside PostgreSQL; all document endpoints return HTTP 403 and set <code>Cache-Control: no-store</code>.
            </li>
            <li>
              <strong>View-only vs. screenshots:</strong> View-only recipients are strictly blocked from the server download endpoint (HTTP 403). However, any web browser must render pixels to display a file, so screenshots or external camera photos cannot be prevented by an ordinary web app.
            </li>
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
