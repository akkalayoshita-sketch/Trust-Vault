import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { listMyDocuments, listSharedWithMe, uploadDocument } from "@/lib/documents";
import { ApiError, errorResponse } from "@/lib/errors";
import { uploadMetadataSchema } from "@/lib/validation";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const [owned, shared] = await Promise.all([
      listMyDocuments(user),
      listSharedWithMe(user),
    ]);
    return NextResponse.json(
      { owned, shared },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const formData = await request.formData().catch(() => null);
    if (!formData) {
      throw new ApiError(400, "Expected multipart/form-data upload.", "INVALID_FORM");
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      throw new ApiError(400, "A document file is required.", "FILE_REQUIRED");
    }

    const rawTitle = formData.get("title");
    const rawDescription = formData.get("description");
    const fallbackTitle = fileEntry.name ? fileEntry.name.replace(/\.[^.]+$/, "") : "Untitled";

    const parsedMeta = uploadMetadataSchema.safeParse({
      title: typeof rawTitle === "string" && rawTitle.trim() ? rawTitle : fallbackTitle,
      description: typeof rawDescription === "string" ? rawDescription : "",
    });
    if (!parsedMeta.success) {
      throw new ApiError(
        400,
        parsedMeta.error.issues[0]?.message || "Invalid document metadata.",
        "VALIDATION_ERROR"
      );
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const doc = await uploadDocument(user, {
      title: parsedMeta.data.title,
      description: parsedMeta.data.description,
      filename: fileEntry.name || "document",
      claimedMimeType: fileEntry.type || "application/octet-stream",
      bytes: Buffer.from(arrayBuffer),
      idempotencyKey: request.headers.get("idempotency-key"),
    });

    return NextResponse.json(
      { document: doc },
      {
        status: 201,
        headers: { "Cache-Control": "no-store, private" },
      }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
