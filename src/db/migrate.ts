import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { getRuntimeMode } from "@/lib/config";

function loadLocalEnvFiles() {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.join(process.cwd(), filename);
    if (fs.existsSync(filePath) && typeof process.loadEnvFile === "function") {
      try {
        process.loadEnvFile(filePath);
      } catch {
        // Ignore if already loaded or unreadable
      }
    }
  }
}

async function main() {
  loadLocalEnvFiles();
  const mode = getRuntimeMode();
  console.log(`[TrustVault] Verifying database migrations in "${mode}" mode...`);
  const db = await getDb();
  const rows = await db.query<{ name: string; applied_at: string }>(
    "SELECT name, applied_at::text FROM public.schema_migrations ORDER BY name ASC"
  );
  console.log(`[TrustVault] Applied migrations (${rows.rows.length}):`);
  for (const row of rows.rows) {
    console.log(`  - ${row.name} (applied_at: ${row.applied_at})`);
  }
  await db.close();
}

main().catch((err) => {
  console.error("[TrustVault] Migration failed:", err);
  process.exit(1);
});
