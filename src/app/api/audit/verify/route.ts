import { NextRequest, NextResponse } from "next/server";
import { verifyAuditIntegrity } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const db = await getDb();
    const fullIntegrity = await verifyAuditIntegrity(db);
    const integrity =
      user.role === "admin"
        ? fullIntegrity
        : {
            valid: fullIntegrity.valid,
            brokenAtSeq: fullIntegrity.brokenAtSeq,
            reason: fullIntegrity.reason,
            verifiedCheckpoints: fullIntegrity.verifiedCheckpoints,
          };
    return NextResponse.json(
      { integrity },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
