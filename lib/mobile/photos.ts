import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getUploadDir } from "@/lib/env";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB (NFR-08)

export interface DetectedImageFormat {
  ext: ".jpg" | ".png";
  mime: "image/jpeg" | "image/png";
}

/**
 * Validasi format gambar berdasarkan magic bytes (signature file),
 * bukan hanya dari ekstensi nama file atau header Content-Type.
 * Hanya mengizinkan JPEG dan PNG sesuai NFR-08.
 */
export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (buffer.length < 8) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: ".jpg", mime: "image/jpeg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: ".png", mime: "image/png" };
  }

  return null;
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export interface ValidatedPhotoUpload {
  buffer: Buffer;
  format: DetectedImageFormat;
  sha256: string;
  size: number;
}

export type PhotoValidationResult =
  | { ok: true; data: ValidatedPhotoUpload }
  | { ok: false; error: string; code: "PHOTO_REQUIRED" | "PHOTO_TOO_LARGE" | "PHOTO_INVALID_FORMAT" };

export async function validateUploadedPhotoFile(
  file: unknown,
  label = "Foto"
): Promise<PhotoValidationResult> {
  if (!(file instanceof File) || file.size === 0) {
    return {
      ok: false,
      error: `${label} wajib diunggah dan tidak boleh kosong.`,
      code: "PHOTO_REQUIRED",
    };
  }

  if (file.size > MAX_PHOTO_BYTES) {
    return {
      ok: false,
      error: `${label} melebihi batas maksimum 5 MB.`,
      code: "PHOTO_TOO_LARGE",
    };
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length === 0) {
    return {
      ok: false,
      error: `${label} tidak boleh kosong.`,
      code: "PHOTO_REQUIRED",
    };
  }

  if (buffer.length > MAX_PHOTO_BYTES) {
    return {
      ok: false,
      error: `${label} melebihi batas maksimum 5 MB.`,
      code: "PHOTO_TOO_LARGE",
    };
  }

  const format = detectImageFormat(buffer);
  if (!format) {
    return {
      ok: false,
      error: `${label} harus berupa berkas JPEG atau PNG yang valid (signature berkas tidak cocok).`,
      code: "PHOTO_INVALID_FORMAT",
    };
  }

  return {
    ok: true,
    data: {
      buffer,
      format,
      sha256: computeSha256(buffer),
      size: buffer.length,
    },
  };
}

/**
 * Validasi bahwa path absolut tujuan benar-benar berada di dalam UPLOAD_DIR
 * dan menolak segala bentuk path traversal.
 */
export function resolveSafeUploadPath(relativePath: string): {
  uploadRoot: string;
  absolutePath: string;
  normalizedRelativePath: string;
} {
  const uploadRoot = path.resolve(getUploadDir());
  const cleaned = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const absolutePath = path.resolve(uploadRoot, cleaned);

  if (
    absolutePath === uploadRoot ||
    !absolutePath.startsWith(`${uploadRoot}${path.sep}`)
  ) {
    throw new Error("Path penyimpanan berkas di luar direktori UPLOAD_DIR.");
  }

  const normalizedRelativePath = path
    .relative(uploadRoot, absolutePath)
    .split(path.sep)
    .join("/");

  return { uploadRoot, absolutePath, normalizedRelativePath };
}

/**
 * Simpan buffer foto privat ke UPLOAD_DIR (di luar public/).
 */
export async function savePrivatePhoto(
  relativeSubpath: string,
  buffer: Buffer
): Promise<{ relativePath: string; absolutePath: string }> {
  const { absolutePath, normalizedRelativePath } =
    resolveSafeUploadPath(relativeSubpath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, buffer);
  return {
    relativePath: normalizedRelativePath,
    absolutePath,
  };
}

/**
 * Bersihkan file yang terlanjur ditulis jika transaksi database gagal.
 */
export async function cleanupSavedFiles(absolutePaths: string[]): Promise<void> {
  await Promise.all(
    absolutePaths.map(async (filePath) => {
      try {
        await fs.unlink(filePath);
      } catch {
        // Abaikan jika berkas sudah tidak ada
      }
    })
  );
}
