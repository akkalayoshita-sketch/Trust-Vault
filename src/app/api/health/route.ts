import { NextResponse } from "next/server";
import { getRuntimeMode } from "@/lib/config";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/errors";

export async function GET() {
  try {
    const db = await getDb();
    await db.query("SELECT 1 AS ok");
    return NextResponse.json(
      {
        ok: true,
        service: "TrustVault",
        mode: getRuntimeMode(),
        timestamp: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
