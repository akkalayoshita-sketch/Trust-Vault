import crypto from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  createSignedSessionToken,
  hashPassword,
  verifyPassword,
  verifySignedSessionToken,
} from "@/lib/auth";
import { writeAuditLog, verifyAuditIntegrity } from "@/lib/audit";
import { getDb, resetTestDb } from "@/lib/db";
import { resetTestStorage, putObject } from "@/lib/storage";
import { sanitizeFilename, validateUploadedFile } from "@/lib/validation";
import { uploadDocument, serveDocumentBytes } from "@/lib/documents";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { GET as auditGet } from "@/app/api/audit/route";

describe("Unit & Edge-Case Verification: Auth, File Validation, and Audit Tampering", () => {
  beforeEach(async () => {
    process.env.TRUSTVAULT_RUNTIME_MODE = "local-test";
    process.env.TRUSTVAULT_SERVER_SECRET =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    await resetTestDb();
    resetTestStorage();
  });

  it("hashes passwords with bcrypt (plus legacy scrypt compatibility) and detects tampered session tokens", () => {
    const hash = hashPassword("SecretPass123");
    expect(hash.startsWith("$2")).toBe(true);
    expect(verifyPassword("SecretPass123", hash)).toBe(true);
    expect(verifyPassword("WrongPass123", hash)).toBe(false);

    // Legacy scrypt$ verification remains supported
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync("LegacyPass123", salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
    const legacyHash = `scrypt$${salt}$${derived}`;
    expect(verifyPassword("LegacyPass123", legacyHash)).toBe(true);
    expect(verifyPassword("WrongPass123", legacyHash)).toBe(false);

    const token = createSignedSessionToken("user-123");
    const verified = verifySignedSessionToken(token);
    expect(verified?.sub).toBe("user-123");

    // Flip last character to simulate forged cookie
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verifySignedSessionToken(tampered)).toBeNull();
  });

  it("sanitizes path traversal filenames and enforces magic bytes across supported file formats", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("..")).toBe("document");

    // Valid PNG magic bytes
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const validPng = validateUploadedFile({
      filename: "diagram.png",
      claimedMimeType: "image/png",
      bytes: pngBytes,
    });
    expect(validPng.mimeType).toBe("image/png");
    expect(validPng.sha256Checksum).toHaveLength(64);

    // Valid UTF-8 text file
    const validTxt = validateUploadedFile({
      filename: "notes.txt",
      claimedMimeType: "text/plain",
      bytes: Buffer.from("Confidential notes\nLine 2"),
    });
    expect(validTxt.mimeType).toBe("text/plain");

    // Reject empty file
    expect(() =>
      validateUploadedFile({
        filename: "empty.txt",
        claimedMimeType: "text/plain",
        bytes: Buffer.alloc(0),
      })
    ).toThrow(/empty/i);

    // Reject spoofed PNG containing plain HTML text
    expect(() =>
      validateUploadedFile({
        filename: "fake.png",
        claimedMimeType: "image/png",
        bytes: Buffer.from("<html>evil</html>"),
      })
    ).toThrow(/does not match/i);
  });

  it("enforces idempotency on duplicate audit operations, HMAC checkpoints, and blocks unauthorized audit reads", async () => {
    // Register two separate users
    const resA = await registerPost(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Owner A",
          email: "ownera@example.com",
          password: "Password123!",
        }),
      })
    );
    const dataA = await resA.json();
    const cookieA = (resA.headers.get("set-cookie") || "").split(";")[0];

    const resB = await registerPost(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "User B",
          email: "userb@example.com",
          password: "Password123!",
        }),
      })
    );
    const cookieB = (resB.headers.get("set-cookie") || "").split(";")[0];

    // Write idempotent audit log twice using identical idempotencyKey
    const db = await getDb();
    await db.transaction(async (tx) => {
      const first = await writeAuditLog(tx, {
        actorId: dataA.user.id,
        actorEmail: dataA.user.email,
        action: "login",
        idempotencyKey: "dup-login-key",
      });
      const second = await writeAuditLog(tx, {
        actorId: dataA.user.id,
        actorEmail: dataA.user.email,
        action: "login",
        idempotencyKey: "dup-login-key",
      });
      expect(second.id).toBe(first.id);
    });

    // Unauthenticated request to /api/audit -> 401
    const unauthAudit = await auditGet(new NextRequest("http://localhost:3000/api/audit"));
    expect(unauthAudit.status).toBe(401);

    // User B cannot see Owner A's login events
    const bAuditRes = await auditGet(
      new NextRequest("http://localhost:3000/api/audit", {
        headers: { cookie: cookieB },
      })
    );
    expect(bAuditRes.status).toBe(200);
    const bAuditData = await bAuditRes.json();
    expect(
      (bAuditData.logs as { actorEmail: string }[]).some(
        (l) => l.actorEmail === "ownera@example.com"
      )
    ).toBe(false);

    // Owner A sees their own login events cleanly
    const aAuditRes = await auditGet(
      new NextRequest("http://localhost:3000/api/audit", {
        headers: { cookie: cookieA },
      })
    );
    expect(aAuditRes.status).toBe(200);
    const aIntegrity = await verifyAuditIntegrity(db);
    expect(aIntegrity.valid).toBe(true);
    expect(aIntegrity.verifiedCheckpoints).toBeGreaterThanOrEqual(2);
  });

  it("detects silent storage tampering via SHA-256 checksum mismatch", async () => {
    const db = await getDb();
    const resA = await registerPost(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Integrity Owner",
          email: "integrity@example.com",
          password: "Password123!",
        }),
      })
    );
    const { user } = await resA.json();
    const doc = await uploadDocument(user, {
      title: "Integrity Doc",
      description: "",
      filename: "integrity.txt",
      claimedMimeType: "text/plain",
      bytes: Buffer.from("Original untampered content"),
    });

    // Simulate out-of-band storage corruption by overwriting storage_key bytes directly
    const rowRes = await db.query<{ storage_key: string }>(
      "SELECT storage_key FROM public.documents WHERE id = $1",
      [doc.id]
    );
    await putObject(rowRes.rows[0].storage_key, Buffer.from("Corrupted bytes"), "text/plain");

    await expect(serveDocumentBytes(user, doc.id, "view")).rejects.toThrow(
      /checksum mismatch/i
    );
  });
});
