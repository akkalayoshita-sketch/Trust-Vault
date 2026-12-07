import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DocumentsTable } from "@/components/DocumentsTable";
import { getCurrentUser } from "@/lib/auth";
import { listSharedWithMe } from "@/lib/documents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shared With Me" };

export default async function SharedWithMePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const shared = await listSharedWithMe(user);

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">Shared With Me</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Documents actively shared with your account. View-only files cannot be downloaded from the server.
          </p>
        </div>
        <DocumentsTable
          documents={shared}
          caption="Documents shared with you"
          emptyTitle="No active documents shared with you"
          emptyDescription="When another TrustVault user shares a document with your email, it will appear here immediately."
          mode="shared"
        />
      </div>
    </AppShell>
  );
}
