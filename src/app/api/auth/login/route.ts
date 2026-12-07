import { NextRequest, NextResponse } from "next/server";
import { loginUser } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
import { loginSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        parsed.error.issues[0]?.message || "Invalid login credentials.",
        "VALIDATION_ERROR"
      );
    }

    const cookieCarrier = NextResponse.json({ ok: true }, { status: 200 });
    const user = await loginUser(parsed.data, request, cookieCarrier);

    const finalResponse = NextResponse.json(
      { user },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, private" },
      }
    );
    for (const cookie of cookieCarrier.cookies.getAll()) {
      finalResponse.cookies.set(cookie);
    }
    return finalResponse;
  } catch (err) {
    return errorResponse(err);
  }
}
