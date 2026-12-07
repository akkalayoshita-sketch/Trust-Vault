import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { listDocumentShares, shareDocument } from "@/lib/documents";
import { ApiError, errorResponse } from "@/lib/errors";
import { shareDocumentSchema } from "@/lib/validation";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const shares = await listDocumentShares(id, user);
    return NextResponse.json(
      { shares },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = shareDocumentSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        parsed.error.issues[0]?.message || "Invalid share parameters.",
        "VALIDATION_ERROR"
      );
    }

    const result = await shareDocument(user, id, {
      recipientEmail: parsed.data.recipientEmail,
      permission: parsed.data.permission,
      idempotencyKey: request.headers.get("idempotency-key"),
    });

    return NextResponse.json(result, {
      status: result.unchanged ? 200 : 201,
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
