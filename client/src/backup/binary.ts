import { sha256BlobHex } from "../util/sha256";
import { FILE_PREFIX, PRODUCT_NAME } from "../brand";

const MAGIC = "PCTBACKP";
const VERSION = 1;
const HEADER_BYTES = MAGIC.length + 8;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 128 * 1024 ** 3;
export const BACKUP_EXTENSION = `.${FILE_PREFIX}-backup`;
export const BACKUP_ACCEPT = `${BACKUP_EXTENSION},.pictochat-backup`;

export class BackupError extends Error {}

export function requireBackup(condition: unknown, message = "The backup contains an invalid record."): asserts condition {
  if (!condition) throw new BackupError(message);
}

export function record(value: unknown): Record<string, unknown> {
  requireBackup(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}

export function list(value: unknown, limit: number): unknown[] {
  requireBackup(Array.isArray(value) && value.length <= limit);
  return value;
}

export function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  requireBackup(typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max);
  return value;
}

export function str(value: unknown, pattern: RegExp): string {
  requireBackup(typeof value === "string" && pattern.exec(value)?.[0] === value);
  return value;
}

interface Reference {
  size: number;
  checksum: string;
}

export interface Part {
  blob: Blob;
  checksum: string;
}

const validChecksum = /^[a-f0-9]{64}$/;

export async function verifyPart({ blob, checksum }: Part) {
  requireBackup(await sha256BlobHex(blob) === checksum, "A file in the backup is damaged.");
}

export class BackupWriter {
  private readonly parts: Blob[] = [];
  private size = 0;

  async add(blob: Blob, checksum?: string): Promise<Reference> {
    this.size += blob.size;
    requireBackup(this.size <= MAX_ARCHIVE_BYTES, "This backup is too large.");
    this.parts.push(blob);
    const part = { blob, checksum: checksum ?? await sha256BlobHex(blob) };
    if (checksum) await verifyPart(part);
    return { size: blob.size, checksum: part.checksum };
  }

  finish(manifest: unknown): Blob {
    const json = new TextEncoder().encode(JSON.stringify(manifest));
    requireBackup(json.length <= MAX_MANIFEST_BYTES, "This backup contains too many records.");
    const header = new TextEncoder().encode(MAGIC.padEnd(HEADER_BYTES, "\0"));
    const view = new DataView(header.buffer);
    view.setUint32(MAGIC.length, VERSION);
    view.setUint32(MAGIC.length + 4, json.length);
    return new Blob([header, json, ...this.parts], { type: "application/octet-stream" });
  }
}

export async function readBackup(file: Blob) {
  requireBackup(file.size >= HEADER_BYTES && file.size <= MAX_ARCHIVE_BYTES + MAX_MANIFEST_BYTES + HEADER_BYTES,
    `Choose a ${PRODUCT_NAME} backup file within the size limit.`);
  const header = await file.slice(0, HEADER_BYTES).arrayBuffer();
  const view = new DataView(header);
  requireBackup(new TextDecoder().decode(header.slice(0, MAGIC.length)) === MAGIC, `Choose a ${PRODUCT_NAME} backup file.`);
  requireBackup(view.getUint32(MAGIC.length) === VERSION, `This ${PRODUCT_NAME} backup version is unsupported.`);
  const manifestBytes = view.getUint32(MAGIC.length + 4);
  let cursor = HEADER_BYTES + manifestBytes;
  requireBackup(manifestBytes > 0 && manifestBytes <= MAX_MANIFEST_BYTES && cursor <= file.size,
    "The backup manifest is incomplete or too large.");
  let manifest: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.slice(HEADER_BYTES, cursor).arrayBuffer());
    manifest = JSON.parse(text);
  } catch {
    throw new BackupError("The backup manifest could not be read.");
  }
  return {
    manifest: record(manifest),
    take(value: unknown, maxSize: number, minSize = 1): Part {
      const ref = record(value);
      const size = integer(ref.size, minSize, maxSize);
      const checksum = str(ref.checksum, validChecksum);
      requireBackup(cursor + size <= file.size, "The backup is missing file data.");
      const blob = file.slice(cursor, cursor + size);
      cursor += size;
      return { blob, checksum };
    },
    finish() {
      requireBackup(cursor === file.size, "The backup has unexpected file data.");
    },
  };
}

export type BackupReader = Awaited<ReturnType<typeof readBackup>>;
