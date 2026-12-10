import { NextRequest, NextResponse } from "next/server";
import { listAuditLogsForActor, verifyAuditIntegrity } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/errors";

function methodNotAllowed() {
  return NextResponse.json(
    {
      error: "Audit logs are strictly append-only and cannot be modified or deleted.",
      code: "AUDIT_IMMUTABLE",
    },
    {
      status: 405,
      headers: { Allow: "GET", "Cache-Control": "no-store, private" },
    }
  );
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const db = await getDb();
    const documentId = request.nextUrl.searchParams.get("documentId") ?? undefined;
    const action = request.nextUrl.searchParams.get("action") ?? undefined;
    const rawLimit = Number(request.nextUrl.searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(rawLimit) ? rawLimit : 100;

    const [logs, fullIntegrity] = await Promise.all([
      listAuditLogsForActor(db, user, { documentId, action, limit }),
      verifyAuditIntegrity(db),
    ]);

    const integrity =
      user.role === "admin"
        ? fullIntegrity
        : {
            valid: fullIntegrity.valid,
            totalEntries: logs.length,
            brokenAtSeq: fullIntegrity.brokenAtSeq,
            reason: fullIntegrity.reason,
            verifiedCheckpoints: fullIntegrity.verifiedCheckpoints,
          };

    return NextResponse.json(
      { logs, integrity },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
