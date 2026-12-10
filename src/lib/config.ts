import crypto from "node:crypto";
import path from "node:path";

export type RuntimeMode = "supabase" | "local" | "local-test";

// 4 MB cap keeps direct server uploads safely beneath Vercel's 4.5 MB serverless payload limit.
const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;

function isConfiguredValue(val: string | undefined): boolean {
  const trimmed = val?.trim() || "";
  if (!trimmed) return false;
  if (
    trimmed.includes("your-project-ref") ||
    trimmed.includes("your-supabase-") ||
    trimmed.includes("your-db-password") ||
    trimmed.includes("replace-with-")
  ) {
    return false;
  }
  return true;
}

function getFirstConfigured(...values: (string | undefined)[]): string {
  for (const val of values) {
    if (isConfiguredValue(val)) {
      return val!.trim();
    }
  }
  return "";
}

export function getSupabaseConfig() {
  return {
    url: getFirstConfigured(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_URL),
    anonKey: getFirstConfigured(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      process.env.SUPABASE_ANON_KEY,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      process.env.SUPABASE_PUBLISHABLE_KEY
    ),
    serviceRoleKey: getFirstConfigured(
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      process.env.SUPABASE_SECRET_KEY
    ),
    storageBucket:
      getFirstConfigured(process.env.SUPABASE_STORAGE_BUCKET) || "trustvault-documents",
    databaseUrl: getFirstConfigured(
      process.env.DATABASE_URL,
      process.env.POSTGRES_URL,
      process.env.POSTGRES_PRISMA_URL,
      process.env.POSTGRES_URL_NON_POOLING
    ),
  };
}

export function hasCompleteSupabaseEnv(): boolean {
  const cfg = getSupabaseConfig();
  return Boolean(cfg.url && cfg.anonKey && cfg.serviceRoleKey && cfg.databaseUrl);
}

export function getRuntimeMode(): RuntimeMode {
  const explicit = process.env.TRUSTVAULT_RUNTIME_MODE?.trim();
  if (explicit === "local-test" || process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
    return "local-test";
  }

  const completeSupabase = hasCompleteSupabaseEnv();

  if (explicit === "supabase" || process.env.VERCEL === "1") {
    if (!completeSupabase) {
      const cfg = getSupabaseConfig();
      const missing: string[] = [];
      if (!cfg.url) missing.push("NEXT_PUBLIC_SUPABASE_URL/SUPABASE_URL");
      if (!cfg.anonKey) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY/SUPABASE_ANON_KEY");
      if (!cfg.serviceRoleKey) missing.push("SUPABASE_SERVICE_ROLE_KEY/SUPABASE_SECRET_KEY");
      if (!cfg.databaseUrl) missing.push("DATABASE_URL/POSTGRES_URL");
      throw new Error(
        `Supabase production mode is active (TRUSTVAULT_RUNTIME_MODE=supabase or Vercel), but required environment variables are missing: ${missing.join(", ")}`
      );
    }
    return "supabase";
  }

  if (explicit === "local") {
    return "local";
  }

  if (completeSupabase) {
    return "supabase";
  }

  return "local";
}

const globalForSecret = globalThis as unknown as { __trustvaultEphemeralSecret?: string };

export function getServerSecret(): string {
  const configured = process.env.TRUSTVAULT_SERVER_SECRET?.trim();
  if (isConfiguredValue(configured) && configured!.length >= 32) {
    return configured!;
  }
  if (
    process.env.NODE_ENV === "production" &&
    (getRuntimeMode() === "supabase" || process.env.VERCEL === "1")
  ) {
    throw new Error(
      "TRUSTVAULT_SERVER_SECRET must be set to at least 32 characters in production."
    );
  }
  // Ephemeral fallback for local dev/test only, persisted within process lifetime
  if (!globalForSecret.__trustvaultEphemeralSecret) {
    // Derive deterministic dev secret per local workspace if running next dev across workers
    if (getRuntimeMode() === "local") {
      globalForSecret.__trustvaultEphemeralSecret = crypto
        .createHash("sha256")
        .update(`trustvault-local-dev-${process.cwd()}`)
        .digest("hex");
    } else {
      globalForSecret.__trustvaultEphemeralSecret = crypto.randomBytes(32).toString("hex");
    }
  }
  return globalForSecret.__trustvaultEphemeralSecret;
}

export function getLocalDataRoot(): string {
  return path.join(process.cwd(), ".trustvault-local-data");
}

export const UPLOAD_CONSTRAINTS = {
  maxBytes: DEFAULT_MAX_FILE_BYTES,
  maxBytesLabel: "4 MB",
  allowedMimeTypes: [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "text/plain",
    "text/markdown",
    "text/csv",
    "application/json",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ] as const,
};

export const SESSION_COOKIE_NAME = "tv_session";
