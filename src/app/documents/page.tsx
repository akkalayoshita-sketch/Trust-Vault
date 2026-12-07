import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DocumentsTable } from "@/components/DocumentsTable";
import { getCurrentUser } from "@/lib/auth";
import { listMyDocuments } from "@/lib/documents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My Documents" };

export default async function MyDocumentsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const owned = await listMyDocuments(user);

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">My Documents</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Every uploaded document starts private and is accessible only to you until you explicitly share it.
          </p>
        </div>
        <DocumentsTable
          documents={owned}
          caption="Documents you own"
          emptyTitle="You have not uploaded any documents yet"
          emptyDescription="Upload a file to store it privately in TrustVault and manage sharing permissions."
          mode="owned"
        />
      </div>
    </AppShell>
  );
}
