import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { getUploadDir } from "@/lib/env";
import {
  IMPORT_PREVIEW_TTL_MS,
  MAX_IMPORT_FILE_BYTES,
} from "@/lib/imports/constants";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Signature ZIP untuk file .xlsx (OOXML): PK\x03\x04
const XLSX_ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

export interface TempImportMeta {
  previewId: string;
  uploadedBy: number;
  originalFileName: string;
  fileSize: number;
  createdAt: string;
  expiresAt: string;
}

export function getImportTmpDir(): string {
  return path.resolve(getUploadDir(), "tmp");
}

export function isValidPreviewId(previewId: string): boolean {
  return UUID_V4_REGEX.test(previewId);
}

export function sanitizeUploadFileName(rawName: string): string {
  const base = path.basename(rawName || "import.xlsx");
  const cleaned = base.replace(/[\x00-\x1f<>:"/\\|?*]+/g, "_").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : "import.xlsx";
}

export function validateXlsxFileInput(
  fileName: string,
  buffer: Buffer
): string | null {
  const lower = fileName.toLowerCase().trim();
  if (!lower.endsWith(".xlsx")) {
    return "Format file harus .xlsx (Excel OpenXML).";
  }
  if (buffer.length === 0) {
    return "File Excel kosong.";
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    return "Ukuran file melebihi batas maksimal 10 MB.";
  }
  if (buffer.length < 4 || !buffer.subarray(0, 4).equals(XLSX_ZIP_MAGIC)) {
    return "Signature file tidak valid. Pastikan file benar-benar berformat .xlsx.";
  }
  return null;
}

function resolveSafeTmpPath(previewId: string, suffix: ".xlsx" | ".meta.json"): string {
  if (!isValidPreviewId(previewId)) {
    throw new Error("Format previewId tidak valid.");
  }
  const tmpDir = getImportTmpDir();
  const targetPath = path.resolve(tmpDir, `${previewId}${suffix}`);
  const expectedPrefix = tmpDir.endsWith(path.sep) ? tmpDir : `${tmpDir}${path.sep}`;
  if (!targetPath.startsWith(expectedPrefix)) {
    throw new Error("Akses path di luar direktori sementara ditolak.");
  }
  return targetPath;
}

export async function ensureImportTmpDir(): Promise<string> {
  const tmpDir = getImportTmpDir();
  await fs.mkdir(tmpDir, { recursive: true });
  return tmpDir;
}

/**
 * Hapus otomatis file sementara yang sudah kedaluwarsa di UPLOAD_DIR/tmp.
 */
export async function cleanupExpiredTempImports(): Promise<number> {
  const tmpDir = getImportTmpDir();
  let entries: string[];
  try {
    entries = await fs.readdir(tmpDir);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return 0;
    throw err;
  }

  const now = Date.now();
  let removed = 0;
  const metaFiles = entries.filter((name) => name.endsWith(".meta.json"));
  const activePreviewIds = new Set<string>();

  for (const metaFile of metaFiles) {
    const previewId = metaFile.slice(0, -".meta.json".length);
    if (!isValidPreviewId(previewId)) continue;

    const metaPath = path.join(tmpDir, metaFile);
    let expired = false;
    try {
      const raw = await fs.readFile(metaPath, "utf8");
      const meta = JSON.parse(raw) as Partial<TempImportMeta>;
      const expiresMs = meta.expiresAt ? Date.parse(meta.expiresAt) : Number.NaN;
      if (!Number.isFinite(expiresMs) || expiresMs <= now) {
        expired = true;
      } else {
        activePreviewIds.add(previewId);
      }
    } catch {
      expired = true;
    }

    if (expired) {
      await deleteTempImportFile(previewId);
      removed++;
    }
  }

  // Bersihkan file .xlsx yatim (tanpa meta.json) yang usianya melewati TTL
  for (const file of entries) {
    if (!file.endsWith(".xlsx")) continue;
    const previewId = file.slice(0, -".xlsx".length);
    if (activePreviewIds.has(previewId)) continue;

    const fullPath = path.join(tmpDir, file);
    try {
      const stat = await fs.stat(fullPath);
      if (now - stat.mtimeMs > IMPORT_PREVIEW_TTL_MS) {
        await fs.unlink(fullPath).catch(() => undefined);
        removed++;
      }
    } catch {
      // Abaikan jika sudah dihapus oleh proses lain
    }
  }

  return removed;
}

export async function saveTempImportFile(params: {
  uploadedBy: number;
  originalFileName: string;
  buffer: Buffer;
}): Promise<{ meta: TempImportMeta; filePath: string }> {
  await ensureImportTmpDir();
  const previewId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + IMPORT_PREVIEW_TTL_MS);

  const meta: TempImportMeta = {
    previewId,
    uploadedBy: params.uploadedBy,
    originalFileName: sanitizeUploadFileName(params.originalFileName),
    fileSize: params.buffer.length,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  const filePath = resolveSafeTmpPath(previewId, ".xlsx");
  const metaPath = resolveSafeTmpPath(previewId, ".meta.json");

  await fs.writeFile(filePath, params.buffer);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf8");

  return { meta, filePath };
}

export async function loadTempImportForUser(
  previewId: string,
  userId: number
): Promise<
  | { ok: true; meta: TempImportMeta; filePath: string }
  | { ok: false; status: number; error: string }
> {
  if (!isValidPreviewId(previewId)) {
    return { ok: false, status: 400, error: "ID pratinjau tidak valid." };
  }

  const filePath = resolveSafeTmpPath(previewId, ".xlsx");
  const metaPath = resolveSafeTmpPath(previewId, ".meta.json");

  let meta: TempImportMeta;
  try {
    const raw = await fs.readFile(metaPath, "utf8");
    meta = JSON.parse(raw) as TempImportMeta;
  } catch {
    return {
      ok: false,
      status: 404,
      error:
        "Sesi pratinjau import tidak ditemukan atau sudah digunakan. Silakan unggah ulang file Excel.",
    };
  }

  if (meta.uploadedBy !== userId) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin menggunakan sesi pratinjau ini.",
    };
  }

  const expiresMs = Date.parse(meta.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    await deleteTempImportFile(previewId);
    return {
      ok: false,
      status: 410,
      error:
        "Sesi pratinjau import telah kedaluwarsa (> 30 menit). Silakan unggah ulang file Excel.",
    };
  }

  try {
    await fs.access(filePath);
  } catch {
    await deleteTempImportFile(previewId);
    return {
      ok: false,
      status: 404,
      error: "File sementara import sudah tidak tersedia. Silakan unggah ulang.",
    };
  }

  return { ok: true, meta, filePath };
}

export async function deleteTempImportFile(previewId: string): Promise<void> {
  if (!isValidPreviewId(previewId)) return;
  const filePath = resolveSafeTmpPath(previewId, ".xlsx");
  const metaPath = resolveSafeTmpPath(previewId, ".meta.json");
  await Promise.all([
    fs.unlink(filePath).catch(() => undefined),
    fs.unlink(metaPath).catch(() => undefined),
  ]);
}
