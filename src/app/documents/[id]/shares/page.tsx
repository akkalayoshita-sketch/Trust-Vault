import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ShareManagerClient } from "@/components/ShareManagerClient";
import { getCurrentUser, listRegisteredRecipients, type DirectoryUser } from "@/lib/auth";
import { authorizeDocumentAccess, listDocumentShares } from "@/lib/documents";
import { ApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Share Management" };

export default async function ShareManagementPage(props: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { id } = await props.params;

  let docTitle = "";
  let shares: Awaited<ReturnType<typeof listDocumentShares>> = [];
  let directoryUsers: DirectoryUser[] = [];
  let errorMsg = "";

  try {
    const authz = await authorizeDocumentAccess(id, user, "share");
    docTitle = authz.doc.title;
    [shares, directoryUsers] = await Promise.all([
      listDocumentShares(id, user),
      listRegisteredRecipients(user),
    ]);
  } catch (err) {
    errorMsg =
      err instanceof ApiError
        ? err.message
        : "Only the document owner or an administrator can manage sharing.";
  }

  if (errorMsg) {
    return (
      <AppShell user={user}>
        <div className="mx-auto max-w-xl py-10">
          <section className="space-y-4 rounded-2xl border border-[var(--danger)] bg-[var(--danger-soft)] p-6 text-[var(--danger)]">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-bold">Owner-Only Control (403)</h1>
            </div>
            <p className="text-sm">{errorMsg}</p>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Return to Dashboard</span>
            </Link>
          </section>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div>
          <Link
            href={`/documents/${id}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--brand)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to {docTitle}</span>
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            Share Management: {docTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Assign view-only or download access to specific users and revoke permissions anytime.
          </p>
        </div>

        <ShareManagerClient
          documentId={id}
          initialShares={shares}
          initialDirectoryUsers={directoryUsers}
        />
      </div>
    </AppShell>
  );
}
