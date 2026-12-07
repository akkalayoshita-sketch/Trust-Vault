import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { accessShareLink } from "@/lib/documents";
import { errorResponse } from "@/lib/errors";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ shareId: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { shareId } = await context.params;
    const document = await accessShareLink(user, shareId);
    return NextResponse.json(
      { document },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
