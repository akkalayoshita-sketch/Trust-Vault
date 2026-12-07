import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldX } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { getCurrentUser } from "@/lib/auth";
import { accessShareLink } from "@/lib/documents";
import { ApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shared Document Link" };

export default async function ShareLinkPage(props: {
  params: Promise<{ shareId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { shareId } = await props.params;
  let targetDocId: string | null = null;
  let errorMsg = "";

  try {
    const doc = await accessShareLink(user, shareId);
    targetDocId = doc.id;
  } catch (err) {
    errorMsg =
      err instanceof ApiError
        ? err.message
        : "This share link is invalid, revoked, or belongs to another account.";
  }

  if (targetDocId) {
    redirect(`/documents/${targetDocId}`);
  }

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-xl py-10">
        <section className="space-y-4 rounded-2xl border border-[var(--danger)] bg-[var(--danger-soft)] p-6 text-[var(--danger)]">
          <div className="flex items-center gap-2">
            <ShieldX className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-bold">Share Link Refused (403)</h1>
          </div>
          <p className="text-sm">{errorMsg}</p>
          <Link
            href="/shared"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>View Active Shared Documents</span>
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
