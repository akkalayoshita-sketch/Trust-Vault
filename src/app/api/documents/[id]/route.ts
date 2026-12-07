import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { deleteDocument, getDocumentDetails } from "@/lib/documents";
import { errorResponse } from "@/lib/errors";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const details = await getDocumentDetails(id, user);
    return NextResponse.json(details, {
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    await deleteDocument(user, id, request.headers.get("idempotency-key"));
    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
