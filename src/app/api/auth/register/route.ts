import { NextRequest, NextResponse } from "next/server";
import { registerUser } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
import { registerSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        parsed.error.issues[0]?.message || "Invalid registration details.",
        "VALIDATION_ERROR"
      );
    }

    const response = NextResponse.json({ ok: true }, { status: 201 });
    const user = await registerUser(parsed.data, request, response);

    const finalResponse = NextResponse.json(
      { user },
      {
        status: 201,
        headers: { "Cache-Control": "no-store, private" },
      }
    );
    for (const cookie of response.cookies.getAll()) {
      finalResponse.cookies.set(cookie);
    }
    return finalResponse;
  } catch (err) {
    return errorResponse(err);
  }
}
