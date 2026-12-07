import crypto from "node:crypto";
import path from "node:path";

export type RuntimeMode = "supabase" | "local" | "local-test";

const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

export function getRuntimeMode(): RuntimeMode {
  const explicit = process.env.TRUSTVAULT_RUNTIME_MODE?.trim();
  if (explicit === "local-test" || process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
    return "local-test";
  }
  if (
    explicit === "supabase" &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY) &&
    Boolean(process.env.DATABASE_URL)
  ) {
    return "supabase";
  }
  if (
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY) &&
    Boolean(process.env.DATABASE_URL)
  ) {
    return "supabase";
  }
  return "local";
}

export function getSupabaseConfig() {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "",
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "",
    storageBucket: process.env.SUPABASE_STORAGE_BUCKET?.trim() || "trustvault-documents",
    databaseUrl: process.env.DATABASE_URL?.trim() || "",
  };
}

const globalForSecret = globalThis as unknown as { __trustvaultEphemeralSecret?: string };

export function getServerSecret(): string {
  const configured = process.env.TRUSTVAULT_SERVER_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (process.env.NODE_ENV === "production" && getRuntimeMode() === "supabase") {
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
  maxBytesLabel: "25 MB",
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
