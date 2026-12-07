import crypto from "node:crypto";
import path from "node:path";
import type { AuthUser } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { deleteObject, getObject, putObject } from "@/lib/storage";
import { parseUuid, validateUploadedFile } from "@/lib/validation";

export type SharePermission = "view" | "download";
export type EffectivePermission = "owner" | "admin" | "download" | "view";
export type RequiredDocumentAction =
  | "metadata"
  | "view"
  | "download"
  | "share"
  | "revoke"
  | "delete"
  | "audit";

export interface DocumentRow extends Record<string, unknown> {
  id: string;
  owner_id: string;
  owner_email?: string;
  owner_name?: string;
  title: string;
  description: string;
  original_filename: string;
  mime_type: string;
  size_bytes: string | number;
  storage_key: string;
  sha256_checksum: string;
  is_private: boolean;
  deleted_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface DocumentShareRow extends Record<string, unknown> {
  id: string;
  document_id: string;
  shared_with_user_id: string;
  recipient_email?: string;
  recipient_name?: string;
  granted_by_user_id: string;
  permission: SharePermission;
  created_at: string | Date;
  updated_at: string | Date;
  revoked_at: string | Date | null;
}

export interface DocumentSummary {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  title: string;
  description: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  isPrivate: boolean;
  effectivePermission: EffectivePermission;
  canView: boolean;
  canDownload: boolean;
  canManageSharing: boolean;
  canDelete: boolean;
  canViewAudit: boolean;
  activeShareCount?: number;
  shareId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShareRecord {
  id: string;
  documentId: string;
  sharedWithUserId: string;
  recipientEmail: string;
  recipientName: string;
  permission: SharePermission;
  createdAt: string;
  revokedAt: string | null;
}

function buildDocumentSummary(
  row: DocumentRow,
  effectivePermission: EffectivePermission,
  extras?: { activeShareCount?: number; shareId?: string }
): DocumentSummary {
  const isOwnerOrAdmin = effectivePermission === "owner" || effectivePermission === "admin";
  const canDownload = isOwnerOrAdmin || effectivePermission === "download";

  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerEmail: row.owner_email ?? "",
    ownerName: row.owner_name ?? "",
    title: row.title,
    description: row.description,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256Checksum: row.sha256_checksum,
    isPrivate: row.is_private,
    effectivePermission,
    canView: true,
    canDownload,
    canManageSharing: isOwnerOrAdmin,
    canDelete: isOwnerOrAdmin,
    canViewAudit: isOwnerOrAdmin,
    activeShareCount: extras?.activeShareCount,
    shareId: extras?.shareId,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapShareRow(row: DocumentShareRow): ShareRecord {
  return {
    id: row.id,
    documentId: row.document_id,
    sharedWithUserId: row.shared_with_user_id,
    recipientEmail: row.recipient_email ?? "",
    recipientName: row.recipient_name ?? "",
    permission: row.permission,
    createdAt: new Date(row.created_at).toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
  };
}

export async function authorizeDocumentAccess(
  documentIdRaw: string,
  actor: AuthUser,
  requiredAction: RequiredDocumentAction
): Promise<{ doc: DocumentRow; effectivePermission: EffectivePermission; shareId?: string }> {
  const documentId = parseUuid(documentIdRaw, "document ID");
  const db = await getDb();

  const docRes = await db.query<DocumentRow>(
    `SELECT d.*, p.email AS owner_email, p.full_name AS owner_name
     FROM public.documents d
     JOIN public.profiles p ON p.id = d.owner_id
     WHERE d.id = $1
     LIMIT 1`,
    [documentId]
  );

  if (docRes.rows.length === 0) {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: null,
        metadata: { attemptedDocumentId: documentId, requiredAction, reason: "not_found" },
      });
    });
    throw new ApiError(404, "Document not found.", "DOCUMENT_NOT_FOUND");
  }

  const doc = docRes.rows[0];
  if (doc.deleted_at !== null) {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: doc.id,
        documentTitle: doc.title,
        metadata: { requiredAction, reason: "document_deleted" },
      });
    });
    throw new ApiError(404, "Document not found.", "DOCUMENT_NOT_FOUND");
  }

  let effectivePermission: EffectivePermission | "none" = "none";
  let shareId: string | undefined;

  if (actor.role === "admin") {
    effectivePermission = "admin";
  } else if (doc.owner_id === actor.id) {
    effectivePermission = "owner";
  } else {
    const shareRes = await db.query<{ id: string; permission: SharePermission }>(
      `SELECT id, permission
       FROM public.document_shares
       WHERE document_id = $1
         AND shared_with_user_id = $2
         AND revoked_at IS NULL
       LIMIT 1`,
      [doc.id, actor.id]
    );
    if (shareRes.rows.length > 0) {
      effectivePermission = shareRes.rows[0].permission;
      shareId = shareRes.rows[0].id;
    }
  }

  if (effectivePermission === "none") {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: doc.id,
        documentTitle: doc.title,
        metadata: { requiredAction, reason: "no_active_access" },
      });
    });
    throw new ApiError(403, "You do not have permission to access this document.", "FORBIDDEN");
  }

  if (
    requiredAction === "download" &&
    effectivePermission !== "owner" &&
    effectivePermission !== "admin" &&
    effectivePermission !== "download"
  ) {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: doc.id,
        documentTitle: doc.title,
        permissionLevel: effectivePermission,
        metadata: { requiredAction, reason: "view_only_cannot_download" },
      });
    });
    throw new ApiError(
      403,
      "Your permission level is view-only. Downloading this document is not allowed.",
      "DOWNLOAD_FORBIDDEN"
    );
  }

  if (
    (requiredAction === "share" ||
      requiredAction === "revoke" ||
      requiredAction === "delete" ||
      requiredAction === "audit") &&
    effectivePermission !== "owner" &&
    effectivePermission !== "admin"
  ) {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: doc.id,
        documentTitle: doc.title,
        permissionLevel: effectivePermission === "view" || effectivePermission === "download" ? effectivePermission : null,
        metadata: { requiredAction, reason: "owner_only" },
      });
    });
    throw new ApiError(
      403,
      "Only the document owner or an administrator can perform this action.",
      "OWNER_ONLY"
    );
  }

  return { doc, effectivePermission, shareId };
}

export async function listMyDocuments(actor: AuthUser): Promise<DocumentSummary[]> {
  const db = await getDb();
  const res = await db.query<DocumentRow & { active_share_count: string | number }>(
    `SELECT d.*, p.email AS owner_email, p.full_name AS owner_name,
            COALESCE(sc.cnt, 0) AS active_share_count
     FROM public.documents d
     JOIN public.profiles p ON p.id = d.owner_id
     LEFT JOIN (
       SELECT document_id, COUNT(*) AS cnt
       FROM public.document_shares
       WHERE revoked_at IS NULL
       GROUP BY document_id
     ) sc ON sc.document_id = d.id
     WHERE d.owner_id = $1
       AND d.deleted_at IS NULL
     ORDER BY d.created_at DESC`,
    [actor.id]
  );

  return res.rows.map((row) =>
    buildDocumentSummary(row, "owner", {
      activeShareCount: Number(row.active_share_count),
    })
  );
}

export async function listSharedWithMe(actor: AuthUser): Promise<DocumentSummary[]> {
  const db = await getDb();
  const res = await db.query<
    DocumentRow & { permission: SharePermission; share_id: string }
  >(
    `SELECT d.*, p.email AS owner_email, p.full_name AS owner_name,
            s.permission, s.id AS share_id
     FROM public.document_shares s
     JOIN public.documents d ON d.id = s.document_id
     JOIN public.profiles p ON p.id = d.owner_id
     WHERE s.shared_with_user_id = $1
       AND s.revoked_at IS NULL
       AND d.deleted_at IS NULL
     ORDER BY s.created_at DESC`,
    [actor.id]
  );

  return res.rows.map((row) =>
    buildDocumentSummary(row, row.permission, { shareId: row.share_id })
  );
}

export async function getDocumentDetails(
  documentId: string,
  actor: AuthUser
): Promise<{ document: DocumentSummary; shares: ShareRecord[] }> {
  const { doc, effectivePermission, shareId } = await authorizeDocumentAccess(
    documentId,
    actor,
    "metadata"
  );

  const db = await getDb();
  let shares: ShareRecord[] = [];
  if (effectivePermission === "owner" || effectivePermission === "admin") {
    const shareRes = await db.query<DocumentShareRow>(
      `SELECT s.*, p.email AS recipient_email, p.full_name AS recipient_name
       FROM public.document_shares s
       JOIN public.profiles p ON p.id = s.shared_with_user_id
       WHERE s.document_id = $1
       ORDER BY (s.revoked_at IS NOT NULL) ASC, s.created_at DESC`,
      [doc.id]
    );
    shares = shareRes.rows.map(mapShareRow);
  }

  return {
    document: buildDocumentSummary(doc, effectivePermission, {
      activeShareCount: shares.filter((s) => s.revokedAt === null).length,
      shareId,
    }),
    shares,
  };
}

export async function uploadDocument(
  actor: AuthUser,
  input: {
    title: string;
    description: string;
    filename: string;
    claimedMimeType: string;
    bytes: Buffer;
    idempotencyKey?: string | null;
  }
): Promise<DocumentSummary> {
  const validated = validateUploadedFile({
    filename: input.filename,
    claimedMimeType: input.claimedMimeType,
    bytes: input.bytes,
  });

  const documentId = crypto.randomUUID();
  const safeExt = path.extname(validated.originalFilename).toLowerCase().replace(/[^a-z0-9.]/g, "");
  const storageKey = `${actor.id}/${documentId}/${crypto.randomUUID()}${safeExt}`;

  await putObject(storageKey, validated.bytes, validated.mimeType);

  const db = await getDb();
  try {
    const inserted = await db.transaction(async (tx) => {
      const docRes = await tx.query<DocumentRow>(
        `INSERT INTO public.documents (
           id, owner_id, title, description, original_filename,
           mime_type, size_bytes, storage_key, sha256_checksum, is_private
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
         RETURNING *`,
        [
          documentId,
          actor.id,
          input.title.trim(),
          input.description.trim(),
          validated.originalFilename,
          validated.mimeType,
          validated.sizeBytes,
          storageKey,
          validated.sha256Checksum,
        ]
      );
      const doc = docRes.rows[0];

      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "upload",
        documentId: doc.id,
        documentTitle: doc.title,
        idempotencyKey: input.idempotencyKey,
        metadata: {
          mimeType: doc.mime_type,
          sizeBytes: Number(doc.size_bytes),
          sha256: doc.sha256_checksum,
        },
      });

      return doc;
    });

    return buildDocumentSummary(
      {
        ...inserted,
        owner_email: actor.email,
        owner_name: actor.fullName,
      },
      "owner",
      { activeShareCount: 0 }
    );
  } catch (err) {
    await deleteObject(storageKey).catch(() => undefined);
    throw err;
  }
}

export async function listDocumentShares(
  documentId: string,
  actor: AuthUser
): Promise<ShareRecord[]> {
  const { doc } = await authorizeDocumentAccess(documentId, actor, "share");
  const db = await getDb();
  const res = await db.query<DocumentShareRow>(
    `SELECT s.*, p.email AS recipient_email, p.full_name AS recipient_name
     FROM public.document_shares s
     JOIN public.profiles p ON p.id = s.shared_with_user_id
     WHERE s.document_id = $1
     ORDER BY (s.revoked_at IS NOT NULL) ASC, s.created_at DESC`,
    [doc.id]
  );
  return res.rows.map(mapShareRow);
}

export async function shareDocument(
  actor: AuthUser,
  documentId: string,
  input: {
    recipientEmail: string;
    permission: SharePermission;
    idempotencyKey?: string | null;
  }
): Promise<{ share: ShareRecord; unchanged: boolean }> {
  const { doc } = await authorizeDocumentAccess(documentId, actor, "share");
  const normalizedEmail = input.recipientEmail.trim().toLowerCase();
  const db = await getDb();

  const targetRes = await db.query<{ id: string; email: string; full_name: string }>(
    "SELECT id, email, full_name FROM public.profiles WHERE email = $1 LIMIT 1",
    [normalizedEmail]
  );
  if (targetRes.rows.length === 0) {
    throw new ApiError(
      404,
      "No registered TrustVault user exists with that email address.",
      "RECIPIENT_NOT_FOUND"
    );
  }
  const recipient = targetRes.rows[0];
  if (recipient.id === doc.owner_id) {
    throw new ApiError(
      400,
      "The document owner already has full access and cannot be added as a share recipient.",
      "CANNOT_SHARE_WITH_OWNER"
    );
  }

  return db.transaction(async (tx) => {
    const existingRes = await tx.query<DocumentShareRow>(
      `SELECT * FROM public.document_shares
       WHERE document_id = $1
         AND shared_with_user_id = $2
         AND revoked_at IS NULL
       LIMIT 1`,
      [doc.id, recipient.id]
    );

    if (existingRes.rows.length > 0) {
      const existing = existingRes.rows[0];
      if (existing.permission === input.permission) {
        return {
          share: mapShareRow({
            ...existing,
            recipient_email: recipient.email,
            recipient_name: recipient.full_name,
          }),
          unchanged: true,
        };
      }

      const updated = await tx.query<DocumentShareRow>(
        `UPDATE public.document_shares
         SET permission = $1, granted_by_user_id = $2
         WHERE id = $3
         RETURNING *`,
        [input.permission, actor.id, existing.id]
      );

      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "share",
        documentId: doc.id,
        documentTitle: doc.title,
        targetUserId: recipient.id,
        targetEmail: recipient.email,
        permissionLevel: input.permission,
        idempotencyKey: input.idempotencyKey,
        metadata: {
          previousPermission: existing.permission,
          newPermission: input.permission,
        },
      });

      return {
        share: mapShareRow({
          ...updated.rows[0],
          recipient_email: recipient.email,
          recipient_name: recipient.full_name,
        }),
        unchanged: false,
      };
    }

    const inserted = await tx.query<DocumentShareRow>(
      `INSERT INTO public.document_shares (
         document_id, shared_with_user_id, granted_by_user_id, permission
       ) VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [doc.id, recipient.id, actor.id, input.permission]
    );

    await writeAuditLog(tx, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "share",
      documentId: doc.id,
      documentTitle: doc.title,
      targetUserId: recipient.id,
      targetEmail: recipient.email,
      permissionLevel: input.permission,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      share: mapShareRow({
        ...inserted.rows[0],
        recipient_email: recipient.email,
        recipient_name: recipient.full_name,
      }),
      unchanged: false,
    };
  });
}

export async function revokeShare(
  actor: AuthUser,
  documentId: string,
  targetUserIdRaw: string,
  idempotencyKey?: string | null
): Promise<ShareRecord> {
  const targetUserId = parseUuid(targetUserIdRaw, "recipient user ID");
  const { doc } = await authorizeDocumentAccess(documentId, actor, "revoke");
  const db = await getDb();

  return db.transaction(async (tx) => {
    const activeRes = await tx.query<DocumentShareRow>(
      `SELECT s.*, p.email AS recipient_email, p.full_name AS recipient_name
       FROM public.document_shares s
       JOIN public.profiles p ON p.id = s.shared_with_user_id
       WHERE s.document_id = $1
         AND s.shared_with_user_id = $2
         AND s.revoked_at IS NULL
       LIMIT 1`,
      [doc.id, targetUserId]
    );

    if (activeRes.rows.length === 0) {
      throw new ApiError(
        404,
        "No active share found for that user (access may already be revoked).",
        "SHARE_NOT_FOUND"
      );
    }
    const active = activeRes.rows[0];

    const updated = await tx.query<DocumentShareRow>(
      `UPDATE public.document_shares
       SET revoked_at = NOW(), revoked_by_user_id = $1
       WHERE id = $2 AND revoked_at IS NULL
       RETURNING *`,
      [actor.id, active.id]
    );
    if (updated.rows.length === 0) {
      throw new ApiError(409, "Access was already revoked.", "ALREADY_REVOKED");
    }

    await writeAuditLog(tx, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "revoke",
      documentId: doc.id,
      documentTitle: doc.title,
      targetUserId: active.shared_with_user_id,
      targetEmail: active.recipient_email ?? null,
      permissionLevel: active.permission,
      idempotencyKey,
      metadata: { shareId: active.id },
    });

    return mapShareRow({
      ...updated.rows[0],
      recipient_email: active.recipient_email,
      recipient_name: active.recipient_name,
    });
  });
}

export async function accessShareLink(
  actor: AuthUser,
  shareIdRaw: string
): Promise<DocumentSummary> {
  const shareId = parseUuid(shareIdRaw, "share ID");
  const db = await getDb();

  const res = await db.query<
    DocumentShareRow & {
      owner_id: string;
      owner_email: string;
      owner_name: string;
      title: string;
      description: string;
      original_filename: string;
      mime_type: string;
      size_bytes: string | number;
      storage_key: string;
      sha256_checksum: string;
      is_private: boolean;
      deleted_at: string | Date | null;
      doc_created_at: string | Date;
      doc_updated_at: string | Date;
    }
  >(
    `SELECT s.*, d.owner_id, p.email AS owner_email, p.full_name AS owner_name,
            d.title, d.description, d.original_filename, d.mime_type,
            d.size_bytes, d.storage_key, d.sha256_checksum, d.is_private,
            d.deleted_at, d.created_at AS doc_created_at, d.updated_at AS doc_updated_at
     FROM public.document_shares s
     JOIN public.documents d ON d.id = s.document_id
     JOIN public.profiles p ON p.id = d.owner_id
     WHERE s.id = $1
     LIMIT 1`,
    [shareId]
  );

  if (res.rows.length === 0) {
    throw new ApiError(403, "This share link is invalid or has been revoked.", "FORBIDDEN");
  }

  const row = res.rows[0];
  if (row.deleted_at !== null || row.revoked_at !== null) {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: row.document_id,
        documentTitle: row.title,
        metadata: { shareId, reason: "share_link_revoked_or_deleted" },
      });
    });
    throw new ApiError(
      403,
      "This share link has been revoked and is no longer valid.",
      "SHARE_REVOKED"
    );
  }

  const isRecipient = row.shared_with_user_id === actor.id;
  const isOwner = row.owner_id === actor.id;
  const isAdmin = actor.role === "admin";

  if (!isRecipient && !isOwner && !isAdmin) {
    await db.transaction(async (tx) => {
      await writeAuditLog(tx, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "access_denied",
        documentId: row.document_id,
        documentTitle: row.title,
        metadata: { shareId, reason: "share_link_wrong_user" },
      });
    });
    throw new ApiError(403, "This share link is not assigned to your account.", "FORBIDDEN");
  }

  const effectivePermission: EffectivePermission = isAdmin
    ? "admin"
    : isOwner
    ? "owner"
    : row.permission;

  return buildDocumentSummary(
    {
      id: row.document_id,
      owner_id: row.owner_id,
      owner_email: row.owner_email,
      owner_name: row.owner_name,
      title: row.title,
      description: row.description,
      original_filename: row.original_filename,
      mime_type: row.mime_type,
      size_bytes: row.size_bytes,
      storage_key: row.storage_key,
      sha256_checksum: row.sha256_checksum,
      is_private: row.is_private,
      deleted_at: row.deleted_at,
      created_at: row.doc_created_at,
      updated_at: row.doc_updated_at,
    },
    effectivePermission,
    { shareId: row.id }
  );
}

export async function deleteDocument(
  actor: AuthUser,
  documentId: string,
  idempotencyKey?: string | null
): Promise<void> {
  const { doc } = await authorizeDocumentAccess(documentId, actor, "delete");
  const db = await getDb();

  await db.transaction(async (tx) => {
    const res = await tx.query<{ id: string }>(
      `UPDATE public.documents
       SET deleted_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id`,
      [doc.id]
    );
    if (res.rows.length === 0) {
      throw new ApiError(404, "Document not found.", "DOCUMENT_NOT_FOUND");
    }

    await tx.query(
      `UPDATE public.document_shares
       SET revoked_at = NOW(), revoked_by_user_id = $1
       WHERE document_id = $2 AND revoked_at IS NULL`,
      [actor.id, doc.id]
    );

    await writeAuditLog(tx, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "delete",
      documentId: doc.id,
      documentTitle: doc.title,
      idempotencyKey,
    });
  });

  await deleteObject(doc.storage_key).catch((err) => {
    console.error("[TrustVault] Failed to delete storage object after soft-delete:", err);
  });
}

export async function serveDocumentBytes(
  actor: AuthUser,
  documentId: string,
  mode: "view" | "download",
  idempotencyKey?: string | null
): Promise<{
  doc: DocumentRow;
  bytes: Buffer;
  effectivePermission: EffectivePermission;
}> {
  const { doc, effectivePermission } = await authorizeDocumentAccess(documentId, actor, mode);
  const bytes = await getObject(doc.storage_key);

  const actualSha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  if (actualSha256 !== doc.sha256_checksum) {
    throw new ApiError(
      500,
      "Document integrity check failed. File checksum mismatch.",
      "INTEGRITY_ERROR"
    );
  }

  const db = await getDb();
  await db.transaction(async (tx) => {
    await writeAuditLog(tx, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: mode,
      documentId: doc.id,
      documentTitle: doc.title,
      permissionLevel:
        effectivePermission === "view" || effectivePermission === "download"
          ? effectivePermission
          : null,
      idempotencyKey,
      metadata: {
        effectivePermission,
        deliveryMode: mode,
      },
    });
  });

  return { doc, bytes, effectivePermission };
}
