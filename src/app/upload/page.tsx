import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { UploadForm } from "@/components/UploadForm";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Upload Document" };

export default async function UploadPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">Upload Document</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Upload a file directly to TrustVault&apos;s private server-controlled storage.
          </p>
        </div>
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8">
          <UploadForm />
        </section>
      </div>
    </AppShell>
  );
}
