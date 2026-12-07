import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { serveDocumentBytes } from "@/lib/documents";
import { errorResponse } from "@/lib/errors";

function safeHeaderFilename(name: string): string {
  return name.replace(/["\r\n;\\]/g, "_");
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request);
    const { id } = await context.params;
    const idempotencyKey = request.headers.get("idempotency-key");

    const { doc, bytes } = await serveDocumentBytes(user, id, "download", idempotencyKey);
    const safeName = safeHeaderFilename(doc.original_filename);

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": doc.mime_type,
        "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
        "Content-Length": String(bytes.length),
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
