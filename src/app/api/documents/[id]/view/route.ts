import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { serveDocumentBytes } from "@/lib/documents";
import { errorResponse } from "@/lib/errors";

function safeHeaderFilename(name: string): string {
  return name.replace(/["\r\n;\\]/g, "_");
}

function safeInlineMime(mime: string): string {
  if (
    mime === "text/markdown" ||
    mime === "text/csv" ||
    mime === "application/json" ||
    mime === "text/plain"
  ) {
    return "text/plain; charset=utf-8";
  }
  return mime;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const idempotencyKey =
      request.headers.get("idempotency-key") || request.headers.get("x-view-instance");

    const { doc, bytes } = await serveDocumentBytes(user, id, "view", idempotencyKey);
    const safeName = safeHeaderFilename(doc.original_filename);

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": safeInlineMime(doc.mime_type),
        "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
        "Content-Length": String(bytes.length),
        "Accept-Ranges": "none",
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'none'; object-src 'self'; img-src 'self'; frame-ancestors 'self';",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
