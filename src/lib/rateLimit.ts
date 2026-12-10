import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { ApiError } from "@/lib/errors";

interface RateLimitRow extends Record<string, unknown> {
  bucket_key: string;
  attempts: number;
  window_started_at: string | Date;
  blocked_until: string | Date | null;
}

export function getClientIp(request: Request | NextRequest): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

export async function enforceAuthRateLimit(
  bucketKey: string,
  options: { maxAttempts: number; windowMs: number; blockMs: number }
): Promise<void> {
  const db = await getDb();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const result = await db.transaction(async (tx) => {
    const existingRes = await tx.query<RateLimitRow>(
      "SELECT * FROM public.auth_rate_limits WHERE bucket_key = $1 LIMIT 1",
      [bucketKey]
    );

    if (existingRes.rows.length === 0) {
      await tx.query(
        `INSERT INTO public.auth_rate_limits (bucket_key, attempts, window_started_at, blocked_until)
         VALUES ($1, 1, $2::timestamptz, NULL)`,
        [bucketKey, nowIso]
      );
      return { blocked: false as const, retryAfter: 0 };
    }

    const row = existingRes.rows[0];
    if (row.blocked_until) {
      const blockedUntilMs = new Date(row.blocked_until).getTime();
      if (blockedUntilMs > nowMs) {
        return {
          blocked: true as const,
          retryAfter: Math.max(1, Math.ceil((blockedUntilMs - nowMs) / 1000)),
        };
      }
    }

    const windowStartMs = new Date(row.window_started_at).getTime();
    const expiredBlock = row.blocked_until !== null && new Date(row.blocked_until).getTime() <= nowMs;
    if (nowMs - windowStartMs >= options.windowMs || expiredBlock) {
      await tx.query(
        `UPDATE public.auth_rate_limits
         SET attempts = 1, window_started_at = $2::timestamptz, blocked_until = NULL
         WHERE bucket_key = $1`,
        [bucketKey, nowIso]
      );
      return { blocked: false as const, retryAfter: 0 };
    }

    const nextAttempts = Number(row.attempts) + 1;
    if (nextAttempts > options.maxAttempts) {
      const blockedUntilMs = nowMs + options.blockMs;
      await tx.query(
        `UPDATE public.auth_rate_limits
         SET attempts = $2, blocked_until = $3::timestamptz
         WHERE bucket_key = $1`,
        [bucketKey, nextAttempts, new Date(blockedUntilMs).toISOString()]
      );
      return {
        blocked: true as const,
        retryAfter: Math.max(1, Math.ceil(options.blockMs / 1000)),
      };
    }

    await tx.query(
      `UPDATE public.auth_rate_limits
       SET attempts = $2
       WHERE bucket_key = $1`,
      [bucketKey, nextAttempts]
    );
    return { blocked: false as const, retryAfter: 0 };
  });

  if (result.blocked) {
    throw new ApiError(
      429,
      "Too many authentication attempts. Please wait before trying again.",
      "RATE_LIMITED",
      { "Retry-After": String(result.retryAfter) }
    );
  }
}

export async function resetAuthRateLimit(bucketKey: string): Promise<void> {
  const db = await getDb();
  await db.query("DELETE FROM public.auth_rate_limits WHERE bucket_key = $1", [bucketKey]);
}
