import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetTestDb, getDb } from "@/lib/db";
import { resetTestStorage } from "@/lib/storage";
import { verifyAuditIntegrity } from "@/lib/audit";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as meGet } from "@/app/api/auth/me/route";
import { PATCH as profilePatch } from "@/app/api/profile/route";
import { GET as documentsGet, POST as documentsPost } from "@/app/api/documents/route";
import { GET as documentGet, DELETE as documentDelete } from "@/app/api/documents/[id]/route";
import { GET as documentViewGet } from "@/app/api/documents/[id]/view/route";
import { GET as documentDownloadGet } from "@/app/api/documents/[id]/download/route";
import { GET as sharesGet, POST as sharesPost } from "@/app/api/documents/[id]/shares/route";
import { DELETE as shareDelete } from "@/app/api/documents/[id]/shares/[userId]/route";
import { POST as revokePost } from "@/app/api/documents/[id]/revoke/route";
import { GET as shareLinkGet } from "@/app/api/shares/[shareId]/route";
import {
  GET as auditGet,
  PATCH as auditPatch,
  DELETE as auditDelete,
  PUT as auditPut,
} from "@/app/api/audit/route";
import { GET as docAuditGet } from "@/app/api/documents/[id]/audit/route";

function extractCookieHeader(res: Response): string {
  const anyHeaders = res.headers as unknown as {
    getSetCookie?: () => string[];
  };
  const list =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : res.headers.get("set-cookie")
      ? [res.headers.get("set-cookie") as string]
      : [];
  return list
    .map((entry) => entry.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  cookie?: string,
  headers?: Record<string, string>
): NextRequest {
  const h = new Headers(headers);
  h.set("content-type", "application/json");
  if (cookie) h.set("cookie", cookie);
  return new NextRequest(url, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function getReq(url: string, cookie?: string, headers?: Record<string, string>): NextRequest {
  const h = new Headers(headers);
  if (cookie) h.set("cookie", cookie);
  return new NextRequest(url, { method: "GET", headers: h });
}

async function registerAndCookie(fullName: string, email: string, password = "Password123!") {
  const res = await registerPost(
    jsonReq("http://localhost:3000/api/auth/register", "POST", {
      fullName,
      email,
      password,
    })
  );
  const data = await res.json();
  return { res, data, cookie: extractCookieHeader(res) };
}

async function uploadSampleDoc(
  cookie: string,
  options?: { title?: string; filename?: string; mime?: string; content?: Buffer; idempotencyKey?: string }
) {
  const form = new FormData();
  const content = options?.content ?? Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
  const filename = options?.filename ?? "confidential.pdf";
  const mime = options?.mime ?? "application/pdf";
  form.set("title", options?.title ?? "Q4 Financial Plan");
  form.set("description", "Private board briefing");
  form.set("file", new File([new Uint8Array(content)], filename, { type: mime }));

  const headers = new Headers();
  headers.set("cookie", cookie);
  if (options?.idempotencyKey) {
    headers.set("idempotency-key", options.idempotencyKey);
  }
  const req = new NextRequest("http://localhost:3000/api/documents", {
    method: "POST",
    headers,
    body: form,
  });
  const res = await documentsPost(req);
  const data = await res.json();
  return { res, data };
}

describe("TrustVault Security Guarantees G1–G5 & Audit Integrity", () => {
  beforeEach(async () => {
    process.env.TRUSTVAULT_RUNTIME_MODE = "local-test";
    process.env.TRUSTVAULT_SERVER_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    await resetTestDb();
    resetTestStorage();
  });

  it("handles server-side registration, login, logout, and blocks role escalation", async () => {
    const alice = await registerAndCookie("Alice Owner", "Alice@Example.com");
    expect(alice.res.status).toBe(201);
    expect(alice.data.user.email).toBe("alice@example.com");
    expect(alice.data.user.role).toBe("user");
    expect(alice.cookie).toContain("tv_session=");

    // Duplicate email rejected
    const dup = await registerAndCookie("Alice Two", "alice@example.com");
    expect(dup.res.status).toBe(409);

    // Wrong password rejected and does NOT write a login audit event
    const badLogin = await loginPost(
      jsonReq("http://localhost:3000/api/auth/login", "POST", {
        email: "alice@example.com",
        password: "WrongPassword99",
      })
    );
    expect(badLogin.status).toBe(401);

    // Valid login succeeds and creates a login audit entry
    const goodLogin = await loginPost(
      jsonReq("http://localhost:3000/api/auth/login", "POST", {
        email: "alice@example.com",
        password: "Password123!",
      })
    );
    expect(goodLogin.status).toBe(200);
    const loginCookie = extractCookieHeader(goodLogin);
    expect(loginCookie).toContain("tv_session=");

    // Attempt privilege escalation via PATCH /api/profile
    const escalateRes = await profilePatch(
      jsonReq(
        "http://localhost:3000/api/profile",
        "PATCH",
        { fullName: "Alice Admin", role: "admin" },
        loginCookie
      )
    );
    expect(escalateRes.status).toBe(400);

    // Legitimate name update succeeds without altering role
    const patchRes = await profilePatch(
      jsonReq(
        "http://localhost:3000/api/profile",
        "PATCH",
        { fullName: "Alice Updated" },
        loginCookie
      )
    );
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.user.role).toBe("user");
    expect(patchData.user.fullName).toBe("Alice Updated");

    // Logout clears cookie
    const outRes = await logoutPost(
      jsonReq("http://localhost:3000/api/auth/logout", "POST", undefined, loginCookie)
    );
    expect(outRes.status).toBe(200);
    expect(outRes.headers.get("set-cookie")).toContain("tv_session=;");
  });

  it("G1: blocks unauthenticated access and cross-user ID guessing on private documents", async () => {
    const alice = await registerAndCookie("Alice Owner", "alice@example.com");
    const bob = await registerAndCookie("Bob Intruder", "bob@example.com");

    const { res: upRes, data: upData } = await uploadSampleDoc(alice.cookie);
    expect(upRes.status).toBe(201);
    expect(upData.document.isPrivate).toBe(true);
    const docId = upData.document.id as string;

    // Unauthenticated access checks
    expect((await documentsGet(getReq("http://localhost:3000/api/documents"))).status).toBe(401);
    expect((await meGet(getReq("http://localhost:3000/api/auth/me"))).status).toBe(401);
    expect(
      (await documentGet(getReq(`http://localhost:3000/api/documents/${docId}`), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(401);
    expect(
      (await documentViewGet(getReq(`http://localhost:3000/api/documents/${docId}/view`), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(401);
    expect(
      (await documentDownloadGet(getReq(`http://localhost:3000/api/documents/${docId}/download`), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(401);

    // Bob (authenticated, unshared) attempts direct ID access -> 403
    const bobList = await (await documentsGet(getReq("http://localhost:3000/api/documents", bob.cookie))).json();
    expect(bobList.owned).toHaveLength(0);
    expect(bobList.shared).toHaveLength(0);

    expect(
      (await documentGet(getReq(`http://localhost:3000/api/documents/${docId}`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);
    expect(
      (await documentViewGet(getReq(`http://localhost:3000/api/documents/${docId}/view`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);
    expect(
      (await documentDownloadGet(getReq(`http://localhost:3000/api/documents/${docId}/download`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);

    // Malformed & nonexistent IDs fail safely
    expect(
      (await documentGet(getReq("http://localhost:3000/api/documents/not-a-uuid", bob.cookie), {
        params: Promise.resolve({ id: "not-a-uuid" }),
      })).status
    ).toBe(400);
    const missingId = "11111111-1111-4111-8111-111111111111";
    expect(
      (await documentGet(getReq(`http://localhost:3000/api/documents/${missingId}`, bob.cookie), {
        params: Promise.resolve({ id: missingId }),
      })).status
    ).toBe(404);
  });

  it("G3 & G2: enforces view-only vs download server-side and revokes all access immediately", async () => {
    const alice = await registerAndCookie("Alice Owner", "alice@example.com");
    const bob = await registerAndCookie("Bob Viewer", "bob@example.com");
    const charlie = await registerAndCookie("Charlie Other", "charlie@example.com");

    const { data: upData } = await uploadSampleDoc(alice.cookie);
    const docId = upData.document.id as string;

    // Share with Bob as view-only
    const shareRes = await sharesPost(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "bob@example.com", permission: "view" },
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(shareRes.status).toBe(201);
    const shareData = await shareRes.json();
    const shareId = shareData.share.id as string;

    // Bob can view inline, with no-store headers
    const viewRes = await documentViewGet(
      getReq(`http://localhost:3000/api/documents/${docId}/view`, bob.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers.get("content-disposition")).toContain("inline");
    expect(viewRes.headers.get("cache-control")).toContain("no-store");

    // G3: Bob CANNOT hit download endpoint while permission is view-only
    const blockedDownload = await documentDownloadGet(
      getReq(`http://localhost:3000/api/documents/${docId}/download`, bob.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(blockedDownload.status).toBe(403);

    // Charlie cannot use Bob's share link
    const charlieShareLink = await shareLinkGet(
      getReq(`http://localhost:3000/api/shares/${shareId}`, charlie.cookie),
      { params: Promise.resolve({ shareId }) }
    );
    expect(charlieShareLink.status).toBe(403);

    // Bob CAN validate his own share link
    const bobShareLink = await shareLinkGet(
      getReq(`http://localhost:3000/api/shares/${shareId}`, bob.cookie),
      { params: Promise.resolve({ shareId }) }
    );
    expect(bobShareLink.status).toBe(200);

    // Upgrade Bob to download -> download now succeeds
    const upgradeRes = await sharesPost(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "bob@example.com", permission: "download" },
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(upgradeRes.status).toBe(201);

    const allowedDownload = await documentDownloadGet(
      getReq(`http://localhost:3000/api/documents/${docId}/download`, bob.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(allowedDownload.status).toBe(200);
    expect(allowedDownload.headers.get("content-disposition")).toContain("attachment");

    // G2: Revoke Bob's access -> EVERY previously working endpoint and share link fails immediately
    const revokeRes = await shareDelete(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares/${bob.data.user.id}`,
        "DELETE",
        undefined,
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId, userId: bob.data.user.id }) }
    );
    expect(revokeRes.status).toBe(200);

    expect(
      (await documentGet(getReq(`http://localhost:3000/api/documents/${docId}`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);
    expect(
      (await documentViewGet(getReq(`http://localhost:3000/api/documents/${docId}/view`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);
    expect(
      (await documentDownloadGet(getReq(`http://localhost:3000/api/documents/${docId}/download`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);
    expect(
      (await shareLinkGet(getReq(`http://localhost:3000/api/shares/${shareId}`, bob.cookie), {
        params: Promise.resolve({ shareId }),
      })).status
    ).toBe(403);
  });

  it("G4: restricts share, revoke, delete, and document audit viewing strictly to owners/admins", async () => {
    const alice = await registerAndCookie("Alice Owner", "alice@example.com");
    const bob = await registerAndCookie("Bob Downloader", "bob@example.com");
    await registerAndCookie("Charlie Target", "charlie@example.com");

    const { data: upData } = await uploadSampleDoc(alice.cookie);
    const docId = upData.document.id as string;

    await sharesPost(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "bob@example.com", permission: "download" },
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );

    // Even with 'download' permission, Bob CANNOT list shares, share, revoke, delete, or read doc audit
    expect(
      (await sharesGet(getReq(`http://localhost:3000/api/documents/${docId}/shares`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);

    expect(
      (await sharesPost(
        jsonReq(
          `http://localhost:3000/api/documents/${docId}/shares`,
          "POST",
          { recipientEmail: "charlie@example.com", permission: "view" },
          bob.cookie
        ),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(403);

    expect(
      (await revokePost(
        jsonReq(
          `http://localhost:3000/api/documents/${docId}/revoke`,
          "POST",
          { userId: bob.data.user.id },
          bob.cookie
        ),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(403);

    expect(
      (await documentDelete(
        jsonReq(`http://localhost:3000/api/documents/${docId}`, "DELETE", undefined, bob.cookie),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(403);

    expect(
      (await docAuditGet(getReq(`http://localhost:3000/api/documents/${docId}/audit`, bob.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);

    // Promote Charlie to admin via direct DB check and verify admin override works
    const db = await getDb();
    await db.query("UPDATE public.profiles SET role = 'admin' WHERE email = 'charlie@example.com'");
    const charlieLogin = await loginPost(
      jsonReq("http://localhost:3000/api/auth/login", "POST", {
        email: "charlie@example.com",
        password: "Password123!",
      })
    );
    const adminCookie = extractCookieHeader(charlieLogin);

    const adminAudit = await docAuditGet(
      getReq(`http://localhost:3000/api/documents/${docId}/audit`, adminCookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(adminAudit.status).toBe(200);
  });

  it("G5: guarantees tamper-evident hash chain, DB immutability triggers, and duplicate safety", async () => {
    const alice = await registerAndCookie("Alice Owner", "alice@example.com");
    const bob = await registerAndCookie("Bob User", "bob@example.com");

    const { data: upData } = await uploadSampleDoc(alice.cookie, { idempotencyKey: "up-1" });
    const docId = upData.document.id as string;

    // Share twice with same permission -> second call must be unchanged and NOT write duplicate audit
    const s1 = await sharesPost(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "bob@example.com", permission: "view" },
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(s1.status).toBe(201);

    const s2 = await sharesPost(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "bob@example.com", permission: "view" },
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(s2.status).toBe(200);
    expect((await s2.json()).unchanged).toBe(true);

    // Two view requests with SAME idempotency key -> only ONE 'view' audit record
    await documentViewGet(
      getReq(`http://localhost:3000/api/documents/${docId}/view`, bob.cookie, {
        "idempotency-key": "view-instance-1",
      }),
      { params: Promise.resolve({ id: docId }) }
    );
    await documentViewGet(
      getReq(`http://localhost:3000/api/documents/${docId}/view`, bob.cookie, {
        "idempotency-key": "view-instance-1",
      }),
      { params: Promise.resolve({ id: docId }) }
    );

    // Revoke twice -> second returns 404, no duplicate revoke entry
    const r1 = await shareDelete(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares/${bob.data.user.id}`,
        "DELETE",
        undefined,
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId, userId: bob.data.user.id }) }
    );
    expect(r1.status).toBe(200);

    const r2 = await shareDelete(
      jsonReq(
        `http://localhost:3000/api/documents/${docId}/shares/${bob.data.user.id}`,
        "DELETE",
        undefined,
        alice.cookie
      ),
      { params: Promise.resolve({ id: docId, userId: bob.data.user.id }) }
    );
    expect(r2.status).toBe(404);

    // Delete document -> preserves full audit history including 'delete'
    const delRes = await documentDelete(
      jsonReq(`http://localhost:3000/api/documents/${docId}`, "DELETE", undefined, alice.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(delRes.status).toBe(200);

    const auditRes = await auditGet(
      getReq(`http://localhost:3000/api/audit?documentId=${docId}`, alice.cookie)
    );
    expect(auditRes.status).toBe(200);
    const auditBody = await auditRes.json();
    const actions = (auditBody.logs as { action: string }[]).map((l) => l.action);
    expect(actions.filter((a) => a === "upload")).toHaveLength(1);
    expect(actions.filter((a) => a === "share")).toHaveLength(1);
    expect(actions.filter((a) => a === "view")).toHaveLength(1);
    expect(actions.filter((a) => a === "revoke")).toHaveLength(1);
    expect(actions.filter((a) => a === "delete")).toHaveLength(1);

    // HTTP tamper attempts rejected with 405 Method Not Allowed
    expect(
      (await auditPatch(jsonReq("http://localhost:3000/api/audit", "PATCH", {}, alice.cookie))).status
    ).toBe(405);
    expect(
      (await auditDelete(jsonReq("http://localhost:3000/api/audit", "DELETE", {}, alice.cookie))).status
    ).toBe(405);
    expect(
      (await auditPut(jsonReq("http://localhost:3000/api/audit", "PUT", {}, alice.cookie))).status
    ).toBe(405);

    // Database-level triggers block UPDATE and DELETE directly in PostgreSQL
    const db = await getDb();
    await expect(
      db.query("UPDATE public.audit_logs SET action = 'login'")
    ).rejects.toThrow(/append-only/i);
    await expect(db.query("DELETE FROM public.audit_logs")).rejects.toThrow(/append-only/i);

    // Verify full SHA-256 chain integrity
    const integrity = await verifyAuditIntegrity(db);
    expect(integrity.valid).toBe(true);
    expect(integrity.totalEntries).toBeGreaterThanOrEqual(7);
  });

  it("blocks dangerous uploaded HTML/SVG files and spoofed PDF signatures", async () => {
    const alice = await registerAndCookie("Alice Uploader", "alice@example.com");

    const xssHtml = await uploadSampleDoc(alice.cookie, {
      title: "Malicious HTML",
      filename: "payload.html",
      mime: "text/html",
      content: Buffer.from("<script>alert(1)</script>"),
    });
    expect(xssHtml.res.status).toBe(400);

    const xssSvg = await uploadSampleDoc(alice.cookie, {
      title: "Malicious SVG",
      filename: "diagram.svg",
      mime: "image/svg+xml",
      content: Buffer.from("<svg onload='alert(1)'/>"),
    });
    expect(xssSvg.res.status).toBe(400);

    const spoofedPdf = await uploadSampleDoc(alice.cookie, {
      title: "Spoofed PDF",
      filename: "fake.pdf",
      mime: "application/pdf",
      content: Buffer.from("<html>not really a pdf</html>"),
    });
    expect(spoofedPdf.res.status).toBe(400);
  });
});
