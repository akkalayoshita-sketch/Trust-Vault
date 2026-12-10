import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 3107;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function getCookie(res: Response): string {
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[] };
  const raw =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : res.headers.get("set-cookie")
      ? [res.headers.get("set-cookie") as string]
      : [];
  return raw.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
}

async function waitForHealth() {
  let lastErr: unknown;
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return await res.json();
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for production Next.js server /api/health: ${String(lastErr)}`);
}

async function run() {
  const localDataDir = path.join(process.cwd(), ".trustvault-local-data");
  const backupDir = path.join(process.cwd(), ".trustvault-local-data-backup-e2e");
  const hadExistingData = fs.existsSync(localDataDir);
  if (hadExistingData) {
    fs.rmSync(backupDir, { recursive: true, force: true });
    fs.renameSync(localDataDir, backupDir);
  }

  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const server = spawn(
    process.execPath,
    [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        TRUSTVAULT_RUNTIME_MODE: "local",
        TRUSTVAULT_SERVER_SECRET:
          "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let serverLogs = "";
  server.stdout.on("data", (d) => {
    serverLogs += d.toString();
  });
  server.stderr.on("data", (d) => {
    serverLogs += d.toString();
  });

  try {
    const health = await waitForHealth();
    assert(health.ok === true, "Health endpoint returned ok=true");
    console.log("✓ Production server healthy:", health);

    // 1. Public & unauthenticated page checks
    const homeRes = await fetch(`${BASE_URL}/`);
    assert(homeRes.status === 200, "Landing page returns 200");
    const homeHtml = await homeRes.text();
    assert(homeHtml.includes('name="color-scheme"'), "Landing page includes color-scheme meta");

    const dashUnauth = await fetch(`${BASE_URL}/dashboard`, { redirect: "manual" });
    assert(dashUnauth.status === 307, "Unauthenticated /dashboard redirects to /login");

    // 2. Register Owner Alice & Colleague Bob over real HTTP
    const regA = await fetch(`${BASE_URL}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Alice E2E",
        email: "alice-e2e@example.com",
        password: "Password123!",
      }),
    });
    assert(regA.status === 201, "Alice registered (201)");
    const aliceCookie = getCookie(regA);
    assert(aliceCookie.includes("tv_session="), "Alice received HTTP-only session cookie");

    const regB = await fetch(`${BASE_URL}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Bob E2E",
        email: "bob-e2e@example.com",
        password: "Password123!",
      }),
    });
    assert(regB.status === 201, "Bob registered (201)");
    const bobData = await regB.json();
    const bobCookie = getCookie(regB);

    // 3. Authenticated pages and /api/users/directory return 200
    for (const p of ["/dashboard", "/documents", "/shared", "/upload", "/audit", "/settings"]) {
      const pageRes = await fetch(`${BASE_URL}${p}`, { headers: { cookie: aliceCookie } });
      assert(pageRes.status === 200, `Authenticated page ${p} returned 200 (got ${pageRes.status})`);
    }
    const dirRes = await fetch(`${BASE_URL}/api/users/directory`, { headers: { cookie: aliceCookie } });
    assert(dirRes.status === 200, "/api/users/directory returns 200");
    const dirBody = await dirRes.json();
    assert(
      Array.isArray(dirBody.users) &&
        dirBody.users.some((u: { email: string }) => u.email === "bob-e2e@example.com"),
      "/api/users/directory lists registered recipients"
    );
    console.log("✓ All authenticated UI routes and recipient directory return HTTP 200");

    // 4. Upload private PDF as Alice
    const form = new FormData();
    form.set("title", "Live E2E Secret Spec");
    form.set("description", "Confidential test");
    form.set(
      "file",
      new File(
        [new Uint8Array(Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"))],
        "spec.pdf",
        { type: "application/pdf" }
      )
    );
    const upRes = await fetch(`${BASE_URL}/api/documents`, {
      method: "POST",
      headers: { cookie: aliceCookie },
      body: form,
    });
    assert(upRes.status === 201, "Upload succeeded (201)");
    const docId = (await upRes.json()).document.id as string;

    // 5. G1: Bob cannot reach unshared private document
    assert(
      (await fetch(`${BASE_URL}/api/documents/${docId}`, { headers: { cookie: bobCookie } })).status === 403,
      "G1: Bob blocked on metadata (403)"
    );
    assert(
      (await fetch(`${BASE_URL}/api/documents/${docId}/view`, { headers: { cookie: bobCookie } })).status === 403,
      "G1: Bob blocked on view (403)"
    );

    // 6. G3: Share view-only -> view succeeds, download blocked (403)
    const shareRes = await fetch(`${BASE_URL}/api/documents/${docId}/shares`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: aliceCookie },
      body: JSON.stringify({ recipientEmail: "bob-e2e@example.com", permission: "view" }),
    });
    assert(shareRes.status === 201, "Share created (201)");
    const shareId = (await shareRes.json()).share.id as string;

    const bobView = await fetch(`${BASE_URL}/api/documents/${docId}/view`, {
      headers: { cookie: bobCookie },
    });
    assert(bobView.status === 200, "Bob can view shared file (200)");
    assert(bobView.headers.get("cache-control")?.includes("no-store"), "View sets Cache-Control: no-store");

    const bobDlBlocked = await fetch(`${BASE_URL}/api/documents/${docId}/download`, {
      headers: { cookie: bobCookie },
    });
    assert(bobDlBlocked.status === 403, "G3: View-only Bob blocked on /download (403)");

    const bobSharePage = await fetch(`${BASE_URL}/share/${shareId}`, {
      headers: { cookie: bobCookie },
      redirect: "manual",
    });
    assert(bobSharePage.status === 307, "Active share link redirects Bob to document");

    // 7. G4: Bob cannot share or delete Alice's document
    assert(
      (await fetch(`${BASE_URL}/api/documents/${docId}`, {
        method: "DELETE",
        headers: { cookie: bobCookie },
      })).status === 403,
      "G4: Non-owner Bob blocked from deleting (403)"
    );

    // 8. G2: Alice revokes Bob -> immediate refusal across view, download, share link
    const revokeRes = await fetch(`${BASE_URL}/api/documents/${docId}/shares/${bobData.user.id}`, {
      method: "DELETE",
      headers: { cookie: aliceCookie },
    });
    assert(revokeRes.status === 200, "Alice revoked Bob (200)");

    assert(
      (await fetch(`${BASE_URL}/api/documents/${docId}/view`, { headers: { cookie: bobCookie } })).status === 403,
      "G2: Revoked Bob immediately blocked on /view (403)"
    );
    const revokedShareApi = await fetch(`${BASE_URL}/api/shares/${shareId}`, {
      headers: { cookie: bobCookie },
    });
    assert(revokedShareApi.status === 403, "G2: Old share API link returns 403 immediately");

    // 9. G5: Audit trail & HMAC checkpoints intact and immutable
    const auditRes = await fetch(`${BASE_URL}/api/audit?documentId=${docId}`, {
      headers: { cookie: aliceCookie },
    });
    assert(auditRes.status === 200, "Owner can read audit trail");
    const auditBody = await auditRes.json();
    assert(auditBody.integrity.valid === true, "G5: Audit hash chain verified intact");
    assert(
      typeof auditBody.integrity.verifiedCheckpoints === "number" &&
        auditBody.integrity.verifiedCheckpoints >= 1,
      "G5: Audit HMAC checkpoints verified"
    );
    assert(
      (await fetch(`${BASE_URL}/api/audit`, {
        method: "DELETE",
        headers: { cookie: aliceCookie },
      })).status === 405,
      "G5: DELETE /api/audit rejected with 405"
    );

    // 10. Logout invalidates cookie on server against replay
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: aliceCookie },
    });
    assert(logoutRes.status === 200, "Alice logged out (200)");
    const replayRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { cookie: aliceCookie },
    });
    assert(replayRes.status === 401, "Captured cookie rejected after logout (401)");

    // 11. SEC-01: Login rate limiting enforces 429 on 9th attempt
    for (let i = 0; i < 8; i++) {
      const failRes = await fetch(`${BASE_URL}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.77" },
        body: JSON.stringify({ email: "alice-e2e@example.com", password: "WrongPassword99" }),
      });
      assert(failRes.status === 401, `Attempt ${i + 1} rejected with 401`);
    }
    const rateRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify({ email: "alice-e2e@example.com", password: "WrongPassword99" }),
    });
    assert(rateRes.status === 429, "9th login attempt rate-limited with 429");

    console.log("✓ ALL live HTTP E2E checks (G1–G5 + checkpoints + 429 rate limit + logout replay + routes) PASSED!");
  } catch (err) {
    console.error("Server logs:\n", serverLogs);
    throw err;
  } finally {
    server.kill();
    await new Promise((r) => setTimeout(r, 800));
    fs.rmSync(localDataDir, { recursive: true, force: true });
    if (hadExistingData && fs.existsSync(backupDir)) {
      fs.renameSync(backupDir, localDataDir);
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
