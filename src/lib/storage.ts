import fs from "node:fs";
import path from "node:path";
import { getLocalDataRoot, getRuntimeMode, getSupabaseConfig, UPLOAD_CONSTRAINTS } from "@/lib/config";
import { getSupabaseAdminClient } from "@/lib/supabase";

const globalForStorage = globalThis as unknown as {
  __trustvaultTestStorage?: Map<string, Buffer>;
  __trustvaultVerifiedBuckets?: Set<string>;
};

async function ensureSupabasePrivateBucket(storageBucket: string): Promise<void> {
  if (!globalForStorage.__trustvaultVerifiedBuckets) {
    globalForStorage.__trustvaultVerifiedBuckets = new Set<string>();
  }
  if (globalForStorage.__trustvaultVerifiedBuckets.has(storageBucket)) {
    return;
  }

  const admin = getSupabaseAdminClient();
  const { error: getErr } = await admin.storage.getBucket(storageBucket);
  if (getErr) {
    const { error: createErr } = await admin.storage.createBucket(storageBucket, {
      public: false,
      fileSizeLimit: UPLOAD_CONSTRAINTS.maxBytes,
    });
    if (createErr && !createErr.message.toLowerCase().includes("already exists")) {
      throw new Error(`Private bucket initialization failed: ${createErr.message}`);
    }
  }
  globalForStorage.__trustvaultVerifiedBuckets.add(storageBucket);
}

function getTestStorageMap(): Map<string, Buffer> {
  if (!globalForStorage.__trustvaultTestStorage) {
    globalForStorage.__trustvaultTestStorage = new Map<string, Buffer>();
  }
  return globalForStorage.__trustvaultTestStorage;
}

function resolveLocalVaultPath(storageKey: string): string {
  const vaultRoot = path.resolve(getLocalDataRoot(), "vault");
  fs.mkdirSync(vaultRoot, { recursive: true });
  const target = path.resolve(vaultRoot, storageKey);
  if (!target.startsWith(vaultRoot + path.sep)) {
    throw new Error("Invalid storage key path traversal attempt blocked.");
  }
  return target;
}

export async function putObject(
  storageKey: string,
  bytes: Buffer,
  mimeType: string
): Promise<void> {
  const mode = getRuntimeMode();

  if (mode === "supabase") {
    const { storageBucket } = getSupabaseConfig();
    await ensureSupabasePrivateBucket(storageBucket);
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage.from(storageBucket).upload(storageKey, bytes, {
      contentType: mimeType,
      upsert: false,
      cacheControl: "0",
    });
    if (error) {
      throw new Error(`Private storage upload failed: ${error.message}`);
    }
    return;
  }

  if (mode === "local-test") {
    getTestStorageMap().set(storageKey, Buffer.from(bytes));
    return;
  }

  const targetPath = resolveLocalVaultPath(storageKey);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, bytes);
}

export async function getObject(storageKey: string): Promise<Buffer> {
  const mode = getRuntimeMode();

  if (mode === "supabase") {
    const { storageBucket } = getSupabaseConfig();
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.storage.from(storageBucket).download(storageKey);
    if (error || !data) {
      throw new Error(`Private storage read failed: ${error?.message ?? "object missing"}`);
    }
    return Buffer.from(await data.arrayBuffer());
  }

  if (mode === "local-test") {
    const item = getTestStorageMap().get(storageKey);
    if (!item) {
      throw new Error("Document object not found in test storage.");
    }
    return Buffer.from(item);
  }

  const targetPath = resolveLocalVaultPath(storageKey);
  if (!fs.existsSync(targetPath)) {
    throw new Error("Document object not found in local private vault.");
  }
  return fs.readFileSync(targetPath);
}

export async function deleteObject(storageKey: string): Promise<void> {
  const mode = getRuntimeMode();

  if (mode === "supabase") {
    const { storageBucket } = getSupabaseConfig();
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage.from(storageBucket).remove([storageKey]);
    if (error) {
      throw new Error(`Private storage delete failed: ${error.message}`);
    }
    return;
  }

  if (mode === "local-test") {
    getTestStorageMap().delete(storageKey);
    return;
  }

  const targetPath = resolveLocalVaultPath(storageKey);
  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
}

export function resetTestStorage(): void {
  if (getRuntimeMode() !== "local-test") {
    throw new Error("resetTestStorage() is restricted to local-test mode.");
  }
  getTestStorageMap().clear();
}
