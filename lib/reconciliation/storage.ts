import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { getUploadDir } from "@/lib/env";
import {
  MAX_RECON_FILE_BYTES,
  RECON_PREVIEW_TTL_MS,
  type ReconFileType,
} from "@/lib/reconciliation/constants";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RECON_FILE_PREFIX = "rekon-";

// Magic bytes ZIP/OOXML (.xlsx)
const XLSX_ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const PDF_MAGIC = Buffer.from("%PDF", "ascii");

export interface TempReconMeta {
  previewId: string;
  uploadedBy: number;
  originalFileName: string;
  fileType: ReconFileType;
  fileSize: number;
  createdAt: string;
  expiresAt: string;
}

export function getReconTmpDir(): string {
  return path.resolve(getUploadDir(), "tmp");
}

export function isValidReconPreviewId(previewId: string): boolean {
  return UUID_V4_REGEX.test(previewId);
}

export function sanitizeReconFileName(rawName: string): string {
  const base = path.basename(rawName || "pembayaran.xlsx");
  const cleaned = base.replace(/[\x00-\x1f<>:"/\\|?*]+/g, "_").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : "pembayaran.xlsx";
}

/**
 * Validasi ekstensi, ukuran maks 10 MB, dan signature/tipe file (.xlsx atau .csv).
 */
export function validateReconFileInput(
  fileName: string,
  buffer: Buffer
): { ok: true; fileType: ReconFileType } | { ok: false; error: string } {
  const lower = fileName.toLowerCase().trim();
  const isXlsx = lower.endsWith(".xlsx");
  const isCsv = lower.endsWith(".csv");

  if (!isXlsx && !isCsv) {
    return {
      ok: false,
      error: "Format file harus .xlsx (Excel) atau .csv (teks dipisah koma/titik koma).",
    };
  }

  if (buffer.length === 0) {
    return { ok: false, error: "File pembayaran kosong." };
  }

  if (buffer.length > MAX_RECON_FILE_BYTES) {
    return {
      ok: false,
      error: "Ukuran file melebihi batas maksimal 10 MB.",
    };
  }

  if (isXlsx) {
    if (buffer.length < 4 || !buffer.subarray(0, 4).equals(XLSX_ZIP_MAGIC)) {
      return {
        ok: false,
        error:
          "Signature file tidak valid. Pastikan file benar-benar berformat .xlsx.",
      };
    }
    return { ok: true, fileType: "xlsx" };
  }

  // Validasi signature & isi teks untuk .csv (tolak file biner yang diganti ekstensi .csv)
  if (
    (buffer.length >= 4 && buffer.subarray(0, 4).equals(XLSX_ZIP_MAGIC)) ||
    (buffer.length >= 4 && buffer.subarray(0, 4).equals(PNG_MAGIC)) ||
    (buffer.length >= 3 && buffer.subarray(0, 3).equals(JPEG_MAGIC)) ||
    (buffer.length >= 4 && buffer.subarray(0, 4).equals(PDF_MAGIC))
  ) {
    return {
      ok: false,
      error:
        "Isi file tidak sesuai format teks .csv (terdeteksi file biner). Unggah file .csv atau .xlsx yang valid.",
    };
  }

  const probe = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (probe.includes(0x00)) {
    return {
      ok: false,
      error:
        "File .csv mengandung karakter biner tidak valid. Simpan ulang sebagai CSV UTF-8.",
    };
  }

  const sampleText = probe.toString("utf8").trim();
  if (sampleText.length === 0) {
    return { ok: false, error: "File .csv tidak berisi data teks." };
  }

  return { ok: true, fileType: "csv" };
}

function resolveSafeReconTmpPath(
  previewId: string,
  suffix: ".xlsx" | ".csv" | ".meta.json"
): string {
  if (!isValidReconPreviewId(previewId)) {
    throw new Error("Format previewId tidak valid.");
  }
  const tmpDir = getReconTmpDir();
  const targetPath = path.resolve(
    tmpDir,
    `${RECON_FILE_PREFIX}${previewId}${suffix}`
  );
  const expectedPrefix = tmpDir.endsWith(path.sep)
    ? tmpDir
    : `${tmpDir}${path.sep}`;
  if (!targetPath.startsWith(expectedPrefix)) {
    throw new Error("Akses path di luar direktori sementara ditolak.");
  }
  return targetPath;
}

export async function ensureReconTmpDir(): Promise<string> {
  const tmpDir = getReconTmpDir();
  await fs.mkdir(tmpDir, { recursive: true });
  return tmpDir;
}

/**
 * Bersihkan file sementara rekonsiliasi yang sudah kedaluwarsa di UPLOAD_DIR/tmp.
 */
export async function cleanupExpiredTempRecons(): Promise<number> {
  const tmpDir = getReconTmpDir();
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
  const activePreviewIds = new Set<string>();

  for (const name of entries) {
    if (!name.startsWith(RECON_FILE_PREFIX) || !name.endsWith(".meta.json")) {
      continue;
    }
    const previewId = name.slice(
      RECON_FILE_PREFIX.length,
      -".meta.json".length
    );
    if (!isValidReconPreviewId(previewId)) continue;

    const metaPath = path.join(tmpDir, name);
    let expired = false;
    try {
      const raw = await fs.readFile(metaPath, "utf8");
      const meta = JSON.parse(raw) as Partial<TempReconMeta>;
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
      await deleteTempReconFile(previewId);
      removed++;
    }
  }

  // Bersihkan file yatim rekon-*.xlsx / rekon-*.csv yang sudah melewati TTL
  for (const name of entries) {
    if (!name.startsWith(RECON_FILE_PREFIX)) continue;
    let ext: ".xlsx" | ".csv" | null = null;
    if (name.endsWith(".xlsx")) ext = ".xlsx";
    else if (name.endsWith(".csv")) ext = ".csv";
    if (!ext) continue;

    const previewId = name.slice(RECON_FILE_PREFIX.length, -ext.length);
    if (activePreviewIds.has(previewId)) continue;

    const fullPath = path.join(tmpDir, name);
    try {
      const stat = await fs.stat(fullPath);
      if (now - stat.mtimeMs > RECON_PREVIEW_TTL_MS) {
        await fs.unlink(fullPath).catch(() => undefined);
        removed++;
      }
    } catch {
      // Abaikan jika sudah terhapus
    }
  }

  return removed;
}

export async function saveTempReconFile(params: {
  uploadedBy: number;
  originalFileName: string;
  fileType: ReconFileType;
  buffer: Buffer;
}): Promise<{ meta: TempReconMeta; filePath: string }> {
  await ensureReconTmpDir();
  const previewId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + RECON_PREVIEW_TTL_MS);

  const meta: TempReconMeta = {
    previewId,
    uploadedBy: params.uploadedBy,
    originalFileName: sanitizeReconFileName(params.originalFileName),
    fileType: params.fileType,
    fileSize: params.buffer.length,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  const extSuffix = params.fileType === "xlsx" ? ".xlsx" : ".csv";
  const filePath = resolveSafeReconTmpPath(previewId, extSuffix);
  const metaPath = resolveSafeReconTmpPath(previewId, ".meta.json");

  await fs.writeFile(filePath, params.buffer);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf8");

  return { meta, filePath };
}

export async function loadTempReconForUser(
  previewId: string,
  userId: number
): Promise<
  | { ok: true; meta: TempReconMeta; filePath: string }
  | { ok: false; status: number; error: string }
> {
  if (!isValidReconPreviewId(previewId)) {
    return { ok: false, status: 400, error: "ID pratinjau rekonsiliasi tidak valid." };
  }

  const metaPath = resolveSafeReconTmpPath(previewId, ".meta.json");

  let meta: TempReconMeta;
  try {
    const raw = await fs.readFile(metaPath, "utf8");
    meta = JSON.parse(raw) as TempReconMeta;
  } catch {
    return {
      ok: false,
      status: 404,
      error:
        "Sesi pratinjau rekonsiliasi tidak ditemukan atau sudah digunakan. Silakan unggah ulang file pembayaran.",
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
    await deleteTempReconFile(previewId);
    return {
      ok: false,
      status: 410,
      error:
        "Sesi pratinjau rekonsiliasi telah kedaluwarsa (> 30 menit). Silakan unggah ulang file pembayaran.",
    };
  }

  const extSuffix = meta.fileType === "csv" ? ".csv" : ".xlsx";
  const filePath = resolveSafeReconTmpPath(previewId, extSuffix);

  try {
    await fs.access(filePath);
  } catch {
    await deleteTempReconFile(previewId);
    return {
      ok: false,
      status: 404,
      error:
        "File sementara rekonsiliasi sudah tidak tersedia. Silakan unggah ulang.",
    };
  }

  return { ok: true, meta, filePath };
}

export async function deleteTempReconFile(previewId: string): Promise<void> {
  if (!isValidReconPreviewId(previewId)) return;
  const xlsxPath = resolveSafeReconTmpPath(previewId, ".xlsx");
  const csvPath = resolveSafeReconTmpPath(previewId, ".csv");
  const metaPath = resolveSafeReconTmpPath(previewId, ".meta.json");
  await Promise.all([
    fs.unlink(xlsxPath).catch(() => undefined),
    fs.unlink(csvPath).catch(() => undefined),
    fs.unlink(metaPath).catch(() => undefined),
  ]);
}
