import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { revokeShare } from "@/lib/documents";
import { ApiError, errorResponse } from "@/lib/errors";
import { parseUuid } from "@/lib/validation";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body.userId !== "string") {
      throw new ApiError(400, "Recipient userId is required.", "VALIDATION_ERROR");
    }
    const targetUserId = parseUuid(body.userId, "recipient user ID");
    const revoked = await revokeShare(
      user,
      id,
      targetUserId,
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
