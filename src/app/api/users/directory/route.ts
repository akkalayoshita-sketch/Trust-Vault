import { NextRequest, NextResponse } from "next/server";
import { listRegisteredRecipients, requireAuth } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const users = await listRegisteredRecipients(user);
    return NextResponse.json(
      { users },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
