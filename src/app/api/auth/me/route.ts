import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    return NextResponse.json(
      { user },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
