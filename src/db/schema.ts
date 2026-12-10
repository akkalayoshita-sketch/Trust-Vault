import fs from "node:fs";
import path from "node:path";

export interface DbQueryResult<T extends Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<DbQueryResult<T>>;
}

export interface DbAdapter extends DbClient {
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const MIGRATION_LOCK_KEY = 884422;

export function getMigrationFiles(): { name: string; sql: string }[] {
  const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found at ${migrationsDir}`);
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  return files.map((name) => ({
    name,
    sql: fs.readFileSync(path.join(migrationsDir, name), "utf8"),
  }));
}

export async function runMigrations(db: DbAdapter): Promise<string[]> {
  const migrations = getMigrationFiles();

  // Fast path if schema_migrations already contains every migration
  try {
    const existingRes = await db.query<{ name: string }>(
      "SELECT name FROM public.schema_migrations ORDER BY name ASC"
    );
    const existing = new Set(existingRes.rows.map((r) => r.name));
    if (migrations.every((m) => existing.has(m.name))) {
      return [];
    }
  } catch {
    // Table does not exist yet; proceed with locked migration bootstrap
  }

  await db.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
  try {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await db.query<{ name: string }>(
      "SELECT name FROM public.schema_migrations ORDER BY name ASC"
    );
    const applied = new Set(appliedRes.rows.map((r) => r.name));
    const newlyApplied: string[] = [];

    for (const migration of migrations) {
      if (applied.has(migration.name)) continue;
      await db.exec(migration.sql);
      await db.query(
        "INSERT INTO public.schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING",
        [migration.name]
      );
      newlyApplied.push(migration.name);
    }

    return newlyApplied;
  } finally {
    await db.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => undefined);
  }
}
