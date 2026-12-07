import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { LoginForm } from "@/components/AuthForms";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Log In" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/dashboard");
  }

  return (
    <AppShell user={null}>
      <div className="mx-auto max-w-md py-6">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8">
          <div className="mb-6 space-y-2">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="text-2xl font-bold text-[var(--text-primary)]">Sign in</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Your session is verified server-side and every login is recorded in the audit log.
            </p>
          </div>
          <LoginForm />
        </section>
      </div>
    </AppShell>
  );
}
