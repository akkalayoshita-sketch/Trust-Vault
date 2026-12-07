import crypto from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { UPLOAD_CONSTRAINTS } from "@/lib/config";
import { ApiError } from "@/lib/errors";

export const uuidSchema = z.uuid("Invalid identifier format.");

export const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(120, "Full name must be at most 120 characters."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Please enter a valid email address."))
    .refine((v) => v.length <= 320, "Email address is too long."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password must be at most 128 characters.")
    .refine(
      (v) => /[A-Za-z]/.test(v) && /\d/.test(v),
      "Password must include at least one letter and one number."
    ),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Please enter a valid email address.")),
  password: z.string().min(1, "Password is required.").max(128),
});

export const updateProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120, "Full name must be at most 120 characters."),
  })
  .strict();

export const uploadMetadataSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Document title is required.")
    .max(200, "Title must be at most 200 characters."),
  description: z
    .string()
    .trim()
    .max(2000, "Description must be at most 2000 characters.")
    .optional()
    .default(""),
});

export const shareDocumentSchema = z.object({
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Please enter a valid recipient email address.")),
  permission: z.enum(["view", "download"], {
    error: "Permission must be either 'view' or 'download'.",
  }),
});

export function parseUuid(value: string, label = "document ID"): string {
  const res = uuidSchema.safeParse(value);
  if (!res.success) {
    throw new ApiError(400, `Invalid ${label}.`, "INVALID_UUID");
  }
  return res.data;
}

const BLOCKED_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".xhtml",
  ".svg",
  ".js",
  ".mjs",
  ".cjs",
  ".exe",
  ".dll",
  ".bat",
  ".cmd",
  ".ps1",
  ".sh",
  ".php",
  ".jsp",
  ".asp",
  ".aspx",
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain",
  ".log": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function matchesMagicBytes(mimeType: string, bytes: Buffer): boolean {
  if (mimeType === "application/pdf") {
    return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (mimeType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  }
  if (mimeType === "application/msword") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0
    );
  }
  if (
    mimeType === "text/plain" ||
    mimeType === "text/markdown" ||
    mimeType === "text/csv" ||
    mimeType === "application/json"
  ) {
    // Reject binary NUL bytes in text files
    return !bytes.includes(0x00);
  }
  return false;
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || "document").replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "_").trim();
  if (!base || base === "." || base === "..") {
    return "document";
  }
  return base.slice(0, 255);
}

export interface ValidatedFile {
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  bytes: Buffer;
}

export function validateUploadedFile(input: {
  filename: string;
  claimedMimeType: string;
  bytes: Buffer;
}): ValidatedFile {
  const originalFilename = sanitizeFilename(input.filename);
  const ext = path.extname(originalFilename).toLowerCase();

  if (input.bytes.length === 0) {
    throw new ApiError(400, "Uploaded file cannot be empty.", "EMPTY_FILE");
  }
  if (input.bytes.length > UPLOAD_CONSTRAINTS.maxBytes) {
    throw new ApiError(
      413,
      `File exceeds the maximum allowed size of ${UPLOAD_CONSTRAINTS.maxBytesLabel}.`,
      "FILE_TOO_LARGE"
    );
  }
  if (BLOCKED_EXTENSIONS.has(ext)) {
    throw new ApiError(
      400,
      `File extension "${ext}" is blocked for security reasons.`,
      "UNSUPPORTED_FILE_TYPE"
    );
  }

  const normalizedClaimed = (input.claimedMimeType || "").split(";")[0].trim().toLowerCase();
  const mappedFromExt = EXTENSION_MIME_MAP[ext];
  const canonicalMime = mappedFromExt || normalizedClaimed;

  const allowedSet = new Set<string>(UPLOAD_CONSTRAINTS.allowedMimeTypes);
  if (!canonicalMime || !allowedSet.has(canonicalMime)) {
    throw new ApiError(
      400,
      "Unsupported file type. Allowed types: PDF, PNG, JPEG, WebP, TXT, MD, CSV, JSON, DOC, DOCX, XLSX.",
      "UNSUPPORTED_FILE_TYPE"
    );
  }

  if (!matchesMagicBytes(canonicalMime, input.bytes)) {
    throw new ApiError(
      400,
      "File content does not match its declared type or extension.",
      "INVALID_FILE_SIGNATURE"
    );
  }

  const sha256Checksum = crypto.createHash("sha256").update(input.bytes).digest("hex");

  return {
    originalFilename,
    mimeType: canonicalMime,
    sizeBytes: input.bytes.length,
    sha256Checksum,
    bytes: input.bytes,
  };
}
