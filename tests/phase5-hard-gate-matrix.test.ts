import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { verifyAuditIntegrity } from "@/lib/audit";
import { getDb, resetTestDb } from "@/lib/db";
import { resetTestStorage } from "@/lib/storage";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as meGet } from "@/app/api/auth/me/route";
import { GET as directoryGet } from "@/app/api/users/directory/route";
import { PATCH as profilePatch } from "@/app/api/profile/route";
import { POST as documentsPost } from "@/app/api/documents/route";
import { GET as documentGet, DELETE as documentDelete } from "@/app/api/documents/[id]/route";
import { GET as documentViewGet } from "@/app/api/documents/[id]/view/route";
import { GET as documentDownloadGet } from "@/app/api/documents/[id]/download/route";
import { POST as sharesPost } from "@/app/api/documents/[id]/shares/route";
import { DELETE as shareDelete } from "@/app/api/documents/[id]/shares/[userId]/route";
import { GET as docAuditGet } from "@/app/api/documents/[id]/audit/route";
import { GET as shareLinkGet } from "@/app/api/shares/[shareId]/route";
import { GET as auditGet, DELETE as auditDelete, PATCH as auditPatch } from "@/app/api/audit/route";

function extractCookie(res: Response): string {
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[] };
  const raw =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : res.headers.get("set-cookie")
      ? [res.headers.get("set-cookie") as string]
      : [];
  return raw.map((entry) => entry.split(";")[0]).filter(Boolean).join("; ");
}

function makeJsonReq(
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

function makeGetReq(url: string, cookie?: string, headers?: Record<string, string>): NextRequest {
  const h = new Headers(headers);
  if (cookie) h.set("cookie", cookie);
  return new NextRequest(url, { method: "GET", headers: h });
}

async function registerActor(fullName: string, email: string) {
  const res = await registerPost(
    makeJsonReq("http://localhost:3000/api/auth/register", "POST", {
      fullName,
      email,
      password: "Password123!",
    })
  );
  const data = await res.json();
  return { res, user: data.user as { id: string; email: string; role: string }, cookie: extractCookie(res) };
}

describe("Phase 5 Hard-Gate Security Matrix (5 Actors + G1-G5 + Rate Limiting + Checkpoints)", () => {
  beforeEach(async () => {
    process.env.TRUSTVAULT_RUNTIME_MODE = "local-test";
    process.env.TRUSTVAULT_SERVER_SECRET =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    await resetTestDb();
    resetTestStorage();
  });

  it("enforces G1-G5, session fixation revocation, checkpoints, directory, and PostgreSQL rate limits", async () => {
    // 1. Register 5 actors: User A (Owner), User B (view), User C (download), User D (unauthorized), Admin
    const userA = await registerActor("User A Owner", "usera@example.com");
    const userB = await registerActor("User B View", "userb@example.com");
    const userC = await registerActor("User C Download", "userc@example.com");
    const userD = await registerActor("User D Outsider", "userd@example.com");
    await registerActor("System Admin", "admin@example.com");

    // Promote admin@example.com via direct DB operation and verify session fixation protection on re-login
    const db = await getDb();
    await db.query("UPDATE public.profiles SET role = 'admin' WHERE email = 'admin@example.com'");

    const adminPreLogin = await loginPost(
      makeJsonReq("http://localhost:3000/api/auth/login", "POST", {
        email: "admin@example.com",
        password: "Password123!",
      })
    );
    const staleAdminCookie = extractCookie(adminPreLogin);

    const adminReLogin = await loginPost(
      makeJsonReq(
        "http://localhost:3000/api/auth/login",
        "POST",
        { email: "admin@example.com", password: "Password123!" },
        staleAdminCookie
      )
    );
    expect(adminReLogin.status).toBe(200);
    const adminCookie = extractCookie(adminReLogin);
    expect((await meGet(makeGetReq("http://localhost:3000/api/auth/me", staleAdminCookie))).status).toBe(401);

    // Directory lists registered recipients excluding actor
    const dirRes = await directoryGet(makeGetReq("http://localhost:3000/api/users/directory", userA.cookie));
    expect(dirRes.status).toBe(200);
    const dirBody = await dirRes.json();
    expect((dirBody.users as { email: string }[]).some((u) => u.email === "userb@example.com")).toBe(true);
    expect((dirBody.users as { email: string }[]).some((u) => u.email === "usera@example.com")).toBe(false);

    // 2. Upload private PDF as User A; verify >4 MB upload fails cleanly (413)
    const oversizedForm = new FormData();
    oversizedForm.set("title", "Too Big");
    oversizedForm.set(
      "file",
      new File([new Uint8Array(4 * 1024 * 1024 + 10)], "big.pdf", { type: "application/pdf" })
    );
    const oversizedRes = await documentsPost(
      new NextRequest("http://localhost:3000/api/documents", {
        method: "POST",
        headers: { cookie: userA.cookie },
        body: oversizedForm,
      })
    );
    expect(oversizedRes.status).toBe(413);

    const validForm = new FormData();
    validForm.set("title", "Board M&A Strategy");
    validForm.set("description", "Strictly confidential");
    validForm.set(
      "file",
      new File(
        [new Uint8Array(Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"))],
        "strategy.pdf",
        { type: "application/pdf" }
      )
    );
    const uploadRes = await documentsPost(
      new NextRequest("http://localhost:3000/api/documents", {
        method: "POST",
        headers: { cookie: userA.cookie },
        body: validForm,
      })
    );
    expect(uploadRes.status).toBe(201);
    const docId = (await uploadRes.json()).document.id as string;

    // 3. G1: Before sharing, User B, C, and D are blocked (403) across metadata, view, download
    for (const actor of [userB, userC, userD]) {
      expect(
        (await documentGet(makeGetReq(`http://localhost:3000/api/documents/${docId}`, actor.cookie), {
          params: Promise.resolve({ id: docId }),
        })).status
      ).toBe(403);
      expect(
        (await documentViewGet(makeGetReq(`http://localhost:3000/api/documents/${docId}/view`, actor.cookie), {
          params: Promise.resolve({ id: docId }),
        })).status
      ).toBe(403);
      expect(
        (await documentDownloadGet(
          makeGetReq(`http://localhost:3000/api/documents/${docId}/download`, actor.cookie),
          { params: Promise.resolve({ id: docId }) }
        )).status
      ).toBe(403);
    }

    // 4. Grant User B 'view' and User C 'download'
    const shareBRes = await sharesPost(
      makeJsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "userb@example.com", permission: "view" },
        userA.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(shareBRes.status).toBe(201);
    const shareBId = (await shareBRes.json()).share.id as string;

    const shareCRes = await sharesPost(
      makeJsonReq(
        `http://localhost:3000/api/documents/${docId}/shares`,
        "POST",
        { recipientEmail: "userc@example.com", permission: "download" },
        userA.cookie
      ),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(shareCRes.status).toBe(201);

    // 5. G3: User B can view, blocked on /download and parameter-tampered /download?permission=download
    const bView = await documentViewGet(
      makeGetReq(`http://localhost:3000/api/documents/${docId}/view`, userB.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(bView.status).toBe(200);
    expect(bView.headers.get("content-disposition")).toContain("inline");

    expect(
      (await documentDownloadGet(
        makeGetReq(`http://localhost:3000/api/documents/${docId}/download`, userB.cookie),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(403);

    expect(
      (await documentDownloadGet(
        makeGetReq(`http://localhost:3000/api/documents/${docId}/download?permission=download`, userB.cookie),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(403);

    // User C can view and download
    expect(
      (await documentViewGet(
        makeGetReq(`http://localhost:3000/api/documents/${docId}/view`, userC.cookie),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(200);
    const cDl = await documentDownloadGet(
      makeGetReq(`http://localhost:3000/api/documents/${docId}/download`, userC.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(cDl.status).toBe(200);
    expect(cDl.headers.get("content-disposition")).toContain("attachment");

    // 6. G4: Non-owners (B, C, D) cannot share, revoke, delete, or read doc audit; admin can
    for (const actor of [userB, userC, userD]) {
      expect(
        (await sharesPost(
          makeJsonReq(
            `http://localhost:3000/api/documents/${docId}/shares`,
            "POST",
            { recipientEmail: "userd@example.com", permission: "view" },
            actor.cookie
          ),
          { params: Promise.resolve({ id: docId }) }
        )).status
      ).toBe(403);
      expect(
        (await shareDelete(
          makeJsonReq(
            `http://localhost:3000/api/documents/${docId}/shares/${userB.user.id}`,
            "DELETE",
            undefined,
            actor.cookie
          ),
          { params: Promise.resolve({ id: docId, userId: userB.user.id }) }
        )).status
      ).toBe(403);
      expect(
        (await documentDelete(
          makeJsonReq(`http://localhost:3000/api/documents/${docId}`, "DELETE", undefined, actor.cookie),
          { params: Promise.resolve({ id: docId }) }
        )).status
      ).toBe(403);
      expect(
        (await docAuditGet(makeGetReq(`http://localhost:3000/api/documents/${docId}/audit`, actor.cookie), {
          params: Promise.resolve({ id: docId }),
        })).status
      ).toBe(403);
    }

    // Role escalation via PATCH /api/profile rejected (400)
    expect(
      (await profilePatch(
        makeJsonReq("http://localhost:3000/api/profile", "PATCH", { fullName: "Hack", role: "admin" }, userB.cookie)
      )).status
    ).toBe(400);

    // Admin can inspect document audit & global audit
    expect(
      (await docAuditGet(makeGetReq(`http://localhost:3000/api/documents/${docId}/audit`, adminCookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(200);
    expect((await auditGet(makeGetReq("http://localhost:3000/api/audit", adminCookie))).status).toBe(200);

    // 7. G2: Revoke User B immediately -> metadata, view, download, share link all 403
    expect(
      (await shareDelete(
        makeJsonReq(
          `http://localhost:3000/api/documents/${docId}/shares/${userB.user.id}`,
          "DELETE",
          undefined,
          userA.cookie
        ),
        { params: Promise.resolve({ id: docId, userId: userB.user.id }) }
      )).status
    ).toBe(200);

    expect(
      (await documentGet(makeGetReq(`http://localhost:3000/api/documents/${docId}`, userB.cookie), {
        params: Promise.resolve({ id: docId }),
      })).status
    ).toBe(403);
    const revokedView = await documentViewGet(
      makeGetReq(`http://localhost:3000/api/documents/${docId}/view`, userB.cookie),
      { params: Promise.resolve({ id: docId }) }
    );
    expect(revokedView.status).toBe(403);
    expect(revokedView.headers.get("cache-control")).toContain("no-store");
    expect(
      (await documentDownloadGet(
        makeGetReq(`http://localhost:3000/api/documents/${docId}/download`, userB.cookie),
        { params: Promise.resolve({ id: docId }) }
      )).status
    ).toBe(403);
    expect(
      (await shareLinkGet(makeGetReq(`http://localhost:3000/api/shares/${shareBId}`, userB.cookie), {
        params: Promise.resolve({ shareId: shareBId }),
      })).status
    ).toBe(403);

    // 8. G5: Audit chain + HMAC checkpoints intact and triggers enforce immutability
    const integrity = await verifyAuditIntegrity(db);
    expect(integrity.valid).toBe(true);
    expect(integrity.verifiedCheckpoints).toBeGreaterThanOrEqual(2);

    expect((await auditPatch()).status).toBe(405);
    expect((await auditDelete()).status).toBe(405);
    await expect(db.query("UPDATE public.audit_logs SET action = 'login'")).rejects.toThrow(/append-only/i);
    await expect(db.query("DELETE FROM public.audit_logs")).rejects.toThrow(/append-only/i);
    await expect(db.query("UPDATE public.audit_checkpoints SET seq_end = 999")).rejects.toThrow(/append-only/i);
    await expect(db.query("DELETE FROM public.audit_checkpoints")).rejects.toThrow(/append-only/i);

    // 9. SEC-01: 8 failed logins -> 401, 9th -> 429 with Retry-After
    for (let i = 0; i < 8; i++) {
      const failRes = await loginPost(
        makeJsonReq(
          "http://localhost:3000/api/auth/login",
          "POST",
          { email: "usera@example.com", password: "WrongPassword99" },
          undefined,
          { "x-forwarded-for": "203.0.113.55" }
        )
      );
      expect(failRes.status).toBe(401);
    }

    const rateLimitedRes = await loginPost(
      makeJsonReq(
        "http://localhost:3000/api/auth/login",
        "POST",
        { email: "usera@example.com", password: "WrongPassword99" },
        undefined,
        { "x-forwarded-for": "203.0.113.55" }
      )
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(Number(rateLimitedRes.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
