import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import {
  getRuntimeMode,
  getServerSecret,
  getSupabaseConfig,
  SESSION_COOKIE_NAME,
} from "@/lib/config";
import { getDb } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { enforceAuthRateLimit, getClientIp, resetAuthRateLimit } from "@/lib/rateLimit";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { writeAuditLog } from "@/lib/audit";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
  createdAt: string;
}

export interface DirectoryUser {
  id: string;
  email: string;
  fullName: string;
}

interface ProfileRow extends Record<string, unknown> {
  id: string;
  email: string;
  full_name: string;
  role: "user" | "admin";
  password_hash: string | null;
  created_at: string | Date;
}

interface SessionCookiePayload {
  sub: string;
  jti: string;
  exp: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const BCRYPT_COST = 12;

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_COST);
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (storedHash.startsWith("$2")) {
    return bcrypt.compareSync(password, storedHash);
  }
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function createSignedSessionToken(userId: string): string {
  const payload: SessionCookiePayload = {
    sub: userId,
    jti: crypto.randomUUID(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getServerSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedSessionToken(token: string): SessionCookiePayload | null {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getServerSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionCookiePayload;
    if (
      !parsed.sub ||
      !parsed.jti ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    try {
      map.set(key, decodeURIComponent(rawVal));
    } catch {
      map.set(key, rawVal);
    }
  }
  return map;
}

async function readAllCookies(
  request?: Request | NextRequest
): Promise<{ name: string; value: string }[]> {
  if (request) {
    const parsed = parseCookieHeader(request.headers.get("cookie"));
    return [...parsed.entries()].map(([name, value]) => ({ name, value }));
  }
  const cookieStore = await cookies();
  return cookieStore.getAll().map((c) => ({ name: c.name, value: c.value }));
}

function mapProfile(row: ProfileRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function createSupabaseRouteClient(
  requestCookies: { name: string; value: string }[],
  response?: NextResponse
) {
  const { url, anonKey } = getSupabaseConfig();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return requestCookies;
      },
      setAll(cookiesToSet) {
        if (!response) return;
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });
}

function shouldUseSecureCookie(request?: Request | NextRequest): boolean {
  const proto = request?.headers.get("x-forwarded-proto");
  if (proto) {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  if (request?.url) {
    return request.url.startsWith("https://");
  }
  return (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https://");
}

export function attachSessionCookie(
  response: NextResponse,
  token: string,
  request?: Request | NextRequest
): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: shouldUseSecureCookie(request),
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(
  response: NextResponse,
  request?: Request | NextRequest
): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: shouldUseSecureCookie(request),
    maxAge: 0,
  });
}

async function revokePriorCookieIfPresent(request: Request | NextRequest): Promise<void> {
  const mode = getRuntimeMode();
  if (mode === "supabase") return;

  const reqCookies = await readAllCookies(request);
  const token = reqCookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value;
  if (!token) return;

  const payload = verifySignedSessionToken(token);
  if (!payload) return;

  const db = await getDb();
  await db.query(
    `INSERT INTO public.revoked_sessions (jti, user_id)
     SELECT $1, id FROM public.profiles WHERE id = $2
     ON CONFLICT (jti) DO NOTHING`,
    [payload.jti, payload.sub]
  );
}

async function recordFailedLoginAudit(normalizedEmail: string): Promise<void> {
  const db = await getDb();
  const existing = await db.query<{ id: string; email: string }>(
    "SELECT id, email FROM public.profiles WHERE email = $1 LIMIT 1",
    [normalizedEmail]
  );
  if (existing.rows.length === 0) return;

  const target = existing.rows[0];
  await db.transaction(async (tx) => {
    await writeAuditLog(tx, {
      actorId: target.id,
      actorEmail: target.email,
      action: "access_denied",
      metadata: { reason: "invalid_credentials" },
    });
  });
}

export async function getCurrentUser(request?: Request | NextRequest): Promise<AuthUser | null> {
  const mode = getRuntimeMode();
  const db = await getDb();
  const reqCookies = await readAllCookies(request);

  if (mode === "supabase") {
    const supabase = createSupabaseRouteClient(reqCookies);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return null;
    }
    const res = await db.query<ProfileRow>(
      "SELECT id, email, full_name, role, NULL AS password_hash, created_at FROM public.profiles WHERE id = $1 LIMIT 1",
      [user.id]
    );
    if (res.rows.length > 0) {
      return mapProfile(res.rows[0]);
    }
    return null;
  }

  const token = reqCookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = verifySignedSessionToken(token);
  if (!payload) return null;

  const revokedRes = await db.query<{ jti: string }>(
    "SELECT jti FROM public.revoked_sessions WHERE jti = $1 LIMIT 1",
    [payload.jti]
  );
  if (revokedRes.rows.length > 0) return null;

  const res = await db.query<ProfileRow>(
    "SELECT id, email, full_name, role, NULL AS password_hash, created_at FROM public.profiles WHERE id = $1 LIMIT 1",
    [payload.sub]
  );
  if (res.rows.length === 0) return null;
  return mapProfile(res.rows[0]);
}

export async function requireAuth(request?: Request | NextRequest): Promise<AuthUser> {
  const user = await getCurrentUser(request);
  if (!user) {
    throw new ApiError(401, "Authentication required. Please log in.", "UNAUTHORIZED");
  }
  return user;
}

export async function registerUser(
  input: { fullName: string; email: string; password: string },
  request: Request | NextRequest,
  response: NextResponse
): Promise<AuthUser> {
  const clientIp = getClientIp(request);
  await enforceAuthRateLimit(`register:${clientIp}`, {
    maxAttempts: 20,
    windowMs: 15 * 60 * 1000,
    blockMs: 15 * 60 * 1000,
  });

  await revokePriorCookieIfPresent(request);

  const db = await getDb();
  const mode = getRuntimeMode();
  const normalizedEmail = input.email.trim().toLowerCase();
  const cleanName = input.fullName.trim();

  const existing = await db.query<{ id: string }>(
    "SELECT id FROM public.profiles WHERE email = $1 LIMIT 1",
    [normalizedEmail]
  );
  if (existing.rows.length > 0) {
    throw new ApiError(409, "An account with this email already exists.", "EMAIL_IN_USE");
  }

  let userId: string;
  let passwordHash: string | null = null;

  if (mode === "supabase") {
    const admin = getSupabaseAdminClient();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: normalizedEmail,
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: cleanName },
    });
    if (createError || !created.user) {
      const msg = createError?.message || "Unable to register user.";
      if (msg.toLowerCase().includes("already")) {
        throw new ApiError(409, "An account with this email already exists.", "EMAIL_IN_USE");
      }
      throw new ApiError(400, msg, "AUTH_REGISTER_FAILED");
    }
    userId = created.user.id;
  } else {
    userId = crypto.randomUUID();
    passwordHash = hashPassword(input.password);
  }

  const user = await db.transaction(async (tx) => {
    const inserted = await tx.query<ProfileRow>(
      `INSERT INTO public.profiles (id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'user', $4)
       RETURNING id, email, full_name, role, NULL AS password_hash, created_at`,
      [userId, normalizedEmail, cleanName, passwordHash]
    );
    const createdProfile = mapProfile(inserted.rows[0]);

    await writeAuditLog(tx, {
      actorId: createdProfile.id,
      actorEmail: createdProfile.email,
      action: "register",
      metadata: { role: createdProfile.role },
    });

    await writeAuditLog(tx, {
      actorId: createdProfile.id,
      actorEmail: createdProfile.email,
      action: "login",
      metadata: { method: "auto_after_register" },
    });

    return createdProfile;
  });

  if (mode === "supabase") {
    const reqCookies = await readAllCookies(request);
    const supabase = createSupabaseRouteClient(reqCookies, response);
    const { error: signInErr } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: input.password,
    });
    if (signInErr) {
      throw new ApiError(500, "Account created, but session initialization failed.", "SESSION_ERROR");
    }
  } else {
    attachSessionCookie(response, createSignedSessionToken(user.id), request);
  }

  return user;
}

export async function loginUser(
  input: { email: string; password: string },
  request: Request | NextRequest,
  response: NextResponse
): Promise<AuthUser> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const clientIp = getClientIp(request);
  const rateKey = `login:${clientIp}:${normalizedEmail}`;

  await enforceAuthRateLimit(rateKey, {
    maxAttempts: 8,
    windowMs: 15 * 60 * 1000,
    blockMs: 15 * 60 * 1000,
  });

  await revokePriorCookieIfPresent(request);

  const db = await getDb();
  const mode = getRuntimeMode();

  if (mode === "supabase") {
    const reqCookies = await readAllCookies(request);
    const supabase = createSupabaseRouteClient(reqCookies, response);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: input.password,
    });
    if (error || !data.user) {
      await recordFailedLoginAudit(normalizedEmail);
      throw new ApiError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
    }
    const authUser = data.user;
    const fallbackName =
      typeof authUser.user_metadata?.full_name === "string" && authUser.user_metadata.full_name.trim()
        ? authUser.user_metadata.full_name.trim()
        : normalizedEmail.split("@")[0];

    const profile = await db.transaction(async (tx) => {
      const existing = await tx.query<ProfileRow>(
        "SELECT id, email, full_name, role, NULL AS password_hash, created_at FROM public.profiles WHERE id = $1 LIMIT 1",
        [authUser.id]
      );
      let resolved: AuthUser;
      if (existing.rows.length > 0) {
        resolved = mapProfile(existing.rows[0]);
      } else {
        const created = await tx.query<ProfileRow>(
          `INSERT INTO public.profiles (id, email, full_name, role, password_hash)
           VALUES ($1, $2, $3, 'user', NULL)
           RETURNING id, email, full_name, role, NULL AS password_hash, created_at`,
          [authUser.id, normalizedEmail, fallbackName]
        );
        resolved = mapProfile(created.rows[0]);
      }

      await writeAuditLog(tx, {
        actorId: resolved.id,
        actorEmail: resolved.email,
        action: "login",
        metadata: { method: "password" },
      });

      return resolved;
    });

    await resetAuthRateLimit(rateKey);
    return profile;
  }

  const profileRes = await db.query<ProfileRow>(
    "SELECT id, email, full_name, role, password_hash, created_at FROM public.profiles WHERE email = $1 LIMIT 1",
    [normalizedEmail]
  );

  const row = profileRes.rows[0];
  if (!row || !row.password_hash) {
    throw new ApiError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
  }
  if (!verifyPassword(input.password, row.password_hash)) {
    await recordFailedLoginAudit(normalizedEmail);
    throw new ApiError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
  }

  const profile = await db.transaction(async (tx) => {
    await writeAuditLog(tx, {
      actorId: row.id,
      actorEmail: row.email,
      action: "login",
      metadata: { method: "password" },
    });
    return mapProfile(row);
  });

  await resetAuthRateLimit(rateKey);
  attachSessionCookie(response, createSignedSessionToken(profile.id), request);
  return profile;
}

export async function logoutUser(
  request: Request | NextRequest,
  response: NextResponse
): Promise<void> {
  const mode = getRuntimeMode();
  const user = await getCurrentUser(request);

  if (user) {
    const db = await getDb();
    const reqCookies = await readAllCookies(request);
    const token = reqCookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value;
    const payload = token ? verifySignedSessionToken(token) : null;

    await db.transaction(async (tx) => {
      if (payload?.jti && mode !== "supabase") {
        await tx.query(
          `INSERT INTO public.revoked_sessions (jti, user_id)
           VALUES ($1, $2)
           ON CONFLICT (jti) DO NOTHING`,
          [payload.jti, user.id]
        );
      }
      await writeAuditLog(tx, {
        actorId: user.id,
        actorEmail: user.email,
        action: "logout",
      });
    });
  }

  if (mode === "supabase") {
    const reqCookies = await readAllCookies(request);
    const supabase = createSupabaseRouteClient(reqCookies, response);
    await supabase.auth.signOut();
  }
  clearSessionCookie(response, request);
}

export async function updateUserProfile(
  user: AuthUser,
  input: { fullName: string }
): Promise<AuthUser> {
  const db = await getDb();
  const cleanName = input.fullName.trim();

  const updated = await db.query<ProfileRow>(
    `UPDATE public.profiles
     SET full_name = $1
     WHERE id = $2
     RETURNING id, email, full_name, role, NULL AS password_hash, created_at`,
    [cleanName, user.id]
  );
  if (updated.rows.length === 0) {
    throw new ApiError(404, "User profile not found.", "NOT_FOUND");
  }

  if (getRuntimeMode() === "supabase") {
    const admin = getSupabaseAdminClient();
    await admin.auth.admin.updateUserById(user.id, {
      user_metadata: { full_name: cleanName },
    });
  }

  return mapProfile(updated.rows[0]);
}

export async function listRegisteredRecipients(actor: AuthUser): Promise<DirectoryUser[]> {
  const db = await getDb();
  const res = await db.query<{ id: string; email: string; full_name: string }>(
    `SELECT id, email, full_name
     FROM public.profiles
     WHERE id <> $1
     ORDER BY full_name ASC, email ASC
     LIMIT 100`,
    [actor.id]
  );
  return res.rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
  }));
}
