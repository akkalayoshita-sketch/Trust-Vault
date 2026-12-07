import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { revokeShare } from "@/lib/documents";
import { errorResponse } from "@/lib/errors";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id, userId } = await context.params;
    const revoked = await revokeShare(
      user,
      id,
      userId,
      request.headers.get("idempotency-key")
    );
    return NextResponse.json(
      { share: revoked },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
