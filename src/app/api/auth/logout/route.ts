import { NextRequest, NextResponse } from "next/server";
import { logoutUser } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";

export async function POST(request: NextRequest) {
  try {
    const response = NextResponse.json(
      { ok: true },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, private" },
      }
    );
    await logoutUser(request, response);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
