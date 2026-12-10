import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import { getLocalDataRoot, getRuntimeMode, getSupabaseConfig } from "@/lib/config";
import { runMigrations, type DbAdapter, type DbClient, type DbQueryResult } from "@/db/schema";

type GlobalDbCache = {
  __trustvaultDbPromise?: Promise<DbAdapter>;
  __trustvaultDbInstance?: DbAdapter;
};

const globalForDb = globalThis as unknown as GlobalDbCache;

function sanitizePgConnectionString(databaseUrl: string, useSsl: boolean): string {
  if (!useSsl) return databaseUrl;
  try {
    const parsed = new URL(databaseUrl);
    // Strip sslmode/uselibpqcompat so pg uses explicit ssl: { rejectUnauthorized: false } for Supavisor TLS
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("uselibpqcompat");
    return parsed.toString();
  } catch {
    return databaseUrl;
  }
}

function createPgPoolAdapter(databaseUrl: string): DbAdapter {
  const useSsl =
    !databaseUrl.includes("localhost") &&
    !databaseUrl.includes("127.0.0.1") &&
    !databaseUrl.includes("sslmode=disable");

  const pool = new Pool({
    connectionString: sanitizePgConnectionString(databaseUrl, useSsl),
    max: process.env.VERCEL === "1" ? 5 : 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  const wrapClient = (client: PoolClient): DbClient => ({
    async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await client.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
  });

  return {
    async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pool.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrapClient(client));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

async function createPGliteAdapter(dataDir?: string): Promise<DbAdapter> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();
  await pglite.waitReady;

  const adapter: DbAdapter = {
    async query<T extends Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<DbQueryResult<T>> {
      const res = await pglite.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
    async exec(sql: string) {
      await pglite.exec(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      return pglite.transaction(async (tx) => {
        const txClient: DbClient = {
          async query<R extends Record<string, unknown>>(sql: string, params?: unknown[]) {
            const res = await tx.query<R>(sql, params);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
        };
        return fn(txClient);
      });
    },
    async close() {
      await pglite.close();
    },
  };

  await runMigrations(adapter);
  return adapter;
}

export async function getDb(): Promise<DbAdapter> {
  if (globalForDb.__trustvaultDbInstance) {
    return globalForDb.__trustvaultDbInstance;
  }
  if (!globalForDb.__trustvaultDbPromise) {
    globalForDb.__trustvaultDbPromise = (async () => {
      try {
        const mode = getRuntimeMode();
        let adapter: DbAdapter;
        if (mode === "supabase") {
          const { databaseUrl } = getSupabaseConfig();
          adapter = createPgPoolAdapter(databaseUrl);
          await runMigrations(adapter);
        } else if (mode === "local-test") {
          adapter = await createPGliteAdapter();
        } else {
          const pgDir = path.join(getLocalDataRoot(), "pg");
          adapter = await createPGliteAdapter(pgDir);
        }
        globalForDb.__trustvaultDbInstance = adapter;
        return adapter;
      } catch (err) {
        globalForDb.__trustvaultDbPromise = undefined;
        throw err;
      }
    })();
  }
  return globalForDb.__trustvaultDbPromise;
}

/**
 * Resets the embedded database during automated tests.
 * Refuses to run outside local-test mode.
 */
export async function resetTestDb(): Promise<DbAdapter> {
  if (getRuntimeMode() !== "local-test") {
    throw new Error("resetTestDb() is strictly restricted to local-test mode.");
  }
  if (globalForDb.__trustvaultDbInstance) {
    await globalForDb.__trustvaultDbInstance.close();
  }
  globalForDb.__trustvaultDbInstance = undefined;
  globalForDb.__trustvaultDbPromise = undefined;
  return getDb();
}
