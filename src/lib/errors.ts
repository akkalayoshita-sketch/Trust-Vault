import { NextResponse } from "next/server";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code = "ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      {
        status: err.status,
        headers: { "Cache-Control": "no-store, private" },
      }
    );
  }
  console.error("[TrustVault] Unhandled server error:", err);
  return NextResponse.json(
    { error: "An internal server error occurred.", code: "INTERNAL_ERROR" },
    {
      status: 500,
      headers: { "Cache-Control": "no-store, private" },
    }
  );
}
