import crypto from "node:crypto";
import type { DbAdapter, DbClient } from "@/db/schema";
import { getServerSecret } from "@/lib/config";
import { ApiError } from "@/lib/errors";
import { parseUuid } from "@/lib/validation";

export type AuditAction =
  | "register"
  | "login"
  | "logout"
  | "upload"
  | "share"
  | "revoke"
  | "view"
  | "download"
  | "delete"
  | "access_denied";

export interface AuditActor {
  id: string;
  email: string;
  role: "user" | "admin";
}

export interface AuditLogRow {
  seq: string | number;
  id: string;
  actor_id: string;
  actor_email: string;
  action: AuditAction;
  document_id: string | null;
  document_title: string | null;
  target_user_id: string | null;
  target_email: string | null;
  permission_level: "view" | "download" | null;
  idempotency_key: string | null;
  metadata: Record<string, unknown>;
  prev_hash: string;
  entry_hash: string;
  created_at: string | Date;
}

export interface AuditLogEntry {
  seq: number;
  id: string;
  actorId: string;
  actorEmail: string;
  action: AuditAction;
  documentId: string | null;
  documentTitle: string | null;
  targetUserId: string | null;
  targetEmail: string | null;
  permissionLevel: "view" | "download" | null;
  metadata: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface WriteAuditInput {
  actorId: string;
  actorEmail: string;
  action: AuditAction;
  documentId?: string | null;
  documentTitle?: string | null;
  targetUserId?: string | null;
  targetEmail?: string | null;
  permissionLevel?: "view" | "download" | null;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown>;
}

interface AuditCheckpointRow extends Record<string, unknown> {
  seq_end: string | number;
  tip_entry_hash: string;
  checkpoint_hmac: string;
}

const GENESIS_HASH = "0".repeat(64);
const NIL_UUID = "00000000-0000-0000-0000-000000000000";
const AUDIT_ADVISORY_LOCK_KEY = 948271;
const CHECKPOINT_INTERVAL = 5;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",") + "}";
}

export function computeAuditEntryHash(input: {
  prevHash: string;
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  documentId: string | null;
  documentTitle: string | null;
  targetUserId: string | null;
  targetEmail: string | null;
  permissionLevel: string | null;
  metadata: Record<string, unknown>;
  createdAtIso: string;
}): string {
  const payload = [
    input.prevHash,
    input.id,
    input.actorId,
    input.actorEmail,
    input.action,
    input.documentId ?? "",
    input.documentTitle ?? "",
    input.targetUserId ?? "",
    input.targetEmail ?? "",
    input.permissionLevel ?? "",
    canonicalJson(input.metadata),
    input.createdAtIso,
  ].join("|");

  return crypto.createHash("sha256").update(payload).digest("hex");
}

export function computeCheckpointHmac(seqEnd: number, tipEntryHash: string): string {
  return crypto
    .createHmac("sha256", getServerSecret())
    .update(`${seqEnd}|${tipEntryHash}`)
    .digest("hex");
}

function mapAuditRow(row: AuditLogRow): AuditLogEntry {
  return {
    seq: Number(row.seq),
    id: row.id,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    action: row.action,
    documentId: row.document_id,
    documentTitle: row.document_title,
    targetUserId: row.target_user_id,
    targetEmail: row.target_email,
    permissionLevel: row.permission_level,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    prevHash: row.prev_hash,
    entryHash: row.entry_hash,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/**
 * Appends exactly one tamper-evident audit entry inside the caller's DB transaction.
 * Supports optional idempotency keys so duplicate retries do not create duplicate entries.
 */
export async function writeAuditLog(
  tx: DbClient,
  input: WriteAuditInput
): Promise<AuditLogEntry> {
  // Serialize chain links across concurrent transactions without blocking readers
  await tx.query("SELECT pg_advisory_xact_lock($1)", [AUDIT_ADVISORY_LOCK_KEY]);

  const cleanIdempotencyKey = input.idempotencyKey?.trim()
    ? input.idempotencyKey.trim().slice(0, 128)
    : null;

  if (cleanIdempotencyKey) {
    const existing = await tx.query<AuditLogRow & Record<string, unknown>>(
      `SELECT * FROM public.audit_logs
       WHERE actor_id = $1
         AND action = $2
         AND COALESCE(document_id, $3::uuid) = COALESCE($4::uuid, $3::uuid)
         AND idempotency_key = $5
       LIMIT 1`,
      [input.actorId, input.action, NIL_UUID, input.documentId ?? null, cleanIdempotencyKey]
    );
    if (existing.rows.length > 0) {
      return mapAuditRow(existing.rows[0]);
    }
  }

  const prevRes = await tx.query<{ entry_hash: string }>(
    "SELECT entry_hash FROM public.audit_logs ORDER BY seq DESC LIMIT 1"
  );
  const prevHash = prevRes.rows.length > 0 ? prevRes.rows[0].entry_hash : GENESIS_HASH;

  const id = crypto.randomUUID();
  const createdAtIso = new Date().toISOString();
  const metadata = input.metadata ?? {};

  const entryHash = computeAuditEntryHash({
    prevHash,
    id,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    action: input.action,
    documentId: input.documentId ?? null,
    documentTitle: input.documentTitle ?? null,
    targetUserId: input.targetUserId ?? null,
    targetEmail: input.targetEmail ?? null,
    permissionLevel: input.permissionLevel ?? null,
    metadata,
    createdAtIso,
  });

  const inserted = await tx.query<AuditLogRow & Record<string, unknown>>(
    `INSERT INTO public.audit_logs (
       id, actor_id, actor_email, action, document_id, document_title,
       target_user_id, target_email, permission_level, idempotency_key,
       metadata, prev_hash, entry_hash, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14::timestamptz)
     RETURNING *`,
    [
      id,
      input.actorId,
      input.actorEmail,
      input.action,
      input.documentId ?? null,
      input.documentTitle ?? null,
      input.targetUserId ?? null,
      input.targetEmail ?? null,
      input.permissionLevel ?? null,
      cleanIdempotencyKey,
      JSON.stringify(metadata),
      prevHash,
      entryHash,
      createdAtIso,
    ]
  );

  const entry = mapAuditRow(inserted.rows[0]);
  if (entry.seq === 1 || entry.seq % CHECKPOINT_INTERVAL === 0) {
    const checkpointHmac = computeCheckpointHmac(entry.seq, entry.entryHash);
    await tx.query(
      `INSERT INTO public.audit_checkpoints (seq_end, tip_entry_hash, checkpoint_hmac)
       VALUES ($1, $2, $3)`,
      [entry.seq, entry.entryHash, checkpointHmac]
    );
  }

  return entry;
}

export interface AuditIntegrityReport {
  valid: boolean;
  totalEntries: number;
  brokenAtSeq?: number;
  reason?: string;
  verifiedCheckpoints?: number;
}

export async function verifyAuditIntegrity(db: DbAdapter): Promise<AuditIntegrityReport> {
  const res = await db.query<AuditLogRow & Record<string, unknown>>(
    "SELECT * FROM public.audit_logs ORDER BY seq ASC"
  );

  let expectedPrevHash = GENESIS_HASH;
  let expectedSeq = 1;
  const hashBySeq = new Map<number, string>();

  for (const row of res.rows) {
    const seq = Number(row.seq);
    if (seq !== expectedSeq) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        brokenAtSeq: seq,
        reason: `Sequence gap detected: expected seq ${expectedSeq}, found ${seq}.`,
      };
    }
    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        brokenAtSeq: seq,
        reason: `Broken hash chain link at seq ${seq}.`,
      };
    }

    const expectedHash = computeAuditEntryHash({
      prevHash: row.prev_hash,
      id: row.id,
      actorId: row.actor_id,
      actorEmail: row.actor_email,
      action: row.action,
      documentId: row.document_id,
      documentTitle: row.document_title,
      targetUserId: row.target_user_id,
      targetEmail: row.target_email,
      permissionLevel: row.permission_level,
      metadata: (row.metadata ?? {}) as Record<string, unknown>,
      createdAtIso: new Date(row.created_at).toISOString(),
    });

    if (row.entry_hash !== expectedHash) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        brokenAtSeq: seq,
        reason: `Hash mismatch at seq ${seq} (record content altered).`,
      };
    }

    hashBySeq.set(seq, row.entry_hash);
    expectedPrevHash = row.entry_hash;
    expectedSeq += 1;
  }

  const cpRes = await db.query<AuditCheckpointRow>(
    "SELECT seq_end, tip_entry_hash, checkpoint_hmac FROM public.audit_checkpoints ORDER BY seq_end ASC"
  );

  for (const cp of cpRes.rows) {
    const seqEnd = Number(cp.seq_end);
    const tipHash = hashBySeq.get(seqEnd);
    if (!tipHash || tipHash !== cp.tip_entry_hash) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        brokenAtSeq: seqEnd,
        reason: `Audit checkpoint mismatch at seq ${seqEnd}.`,
      };
    }
    const expectedHmac = computeCheckpointHmac(seqEnd, cp.tip_entry_hash);
    if (cp.checkpoint_hmac !== expectedHmac) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        brokenAtSeq: seqEnd,
        reason: `Audit checkpoint HMAC signature mismatch at seq ${seqEnd}.`,
      };
    }
  }

  return {
    valid: true,
    totalEntries: res.rows.length,
    verifiedCheckpoints: cpRes.rows.length,
  };
}

export async function listAuditLogsForActor(
  db: DbAdapter,
  actor: AuditActor,
  options?: {
    documentId?: string;
    action?: string;
    limit?: number;
  }
): Promise<AuditLogEntry[]> {
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 250);
  const params: unknown[] = [];
  const clauses: string[] = [];

  if (options?.documentId) {
    const docId = parseUuid(options.documentId, "document ID");
    const docRes = await db.query<{ id: string; owner_id: string }>(
      "SELECT id, owner_id FROM public.documents WHERE id = $1 LIMIT 1",
      [docId]
    );
    if (docRes.rows.length === 0) {
      throw new ApiError(404, "Document not found.", "DOCUMENT_NOT_FOUND");
    }
    if (actor.role !== "admin" && docRes.rows[0].owner_id !== actor.id) {
      throw new ApiError(
        403,
        "Only the document owner or an admin can inspect this document's audit trail.",
        "FORBIDDEN"
      );
    }
    params.push(docId);
    clauses.push(`a.document_id = $${params.length}`);
  } else if (actor.role !== "admin") {
    params.push(actor.id);
    clauses.push(
      `(d.owner_id = $${params.length} OR (a.actor_id = $${params.length} AND a.action IN ('register', 'login', 'logout', 'access_denied')))`
    );
  }

  if (options?.action && options.action !== "all") {
    params.push(options.action);
    clauses.push(`a.action = $${params.length}`);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  params.push(limit);

  const res = await db.query<AuditLogRow & Record<string, unknown>>(
    `SELECT a.*
     FROM public.audit_logs a
     LEFT JOIN public.documents d ON d.id = a.document_id
     ${whereSql}
     ORDER BY a.seq DESC
     LIMIT $${params.length}`,
    params
  );

  return res.rows.map(mapAuditRow);
}
