import { NextRequest, NextResponse } from "next/server";
import { requireAuth, updateUserProfile } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
import { updateProfileSchema } from "@/lib/validation";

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

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const body = await request.json().catch(() => null);
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        parsed.error.issues[0]?.message || "Invalid profile update payload.",
        "VALIDATION_ERROR"
      );
    }
    const updated = await updateUserProfile(user, parsed.data);
    return NextResponse.json(
      { user: updated },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
