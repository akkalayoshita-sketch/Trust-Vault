import { NextRequest, NextResponse } from "next/server";
import { listAuditLogsForActor } from "@/lib/audit";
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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const db = await getDb();
    const action = request.nextUrl.searchParams.get("action") ?? undefined;
    const logs = await listAuditLogsForActor(db, user, {
      documentId: id,
      action,
      limit: 200,
    });
    return NextResponse.json(
      { logs },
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
