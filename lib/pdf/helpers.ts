import fs from "node:fs/promises";
import type React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { NextResponse } from "next/server";
import {
  detectImageFormat,
  resolveSafeUploadPath,
} from "@/lib/mobile/photos";

export const BULK_PDF_MAX_LIMIT = 100;

export interface EmbeddedPdfPhoto {
  slot: number;
  dataUri: string | null;
  capturedAtWib: string;
  coordinateText: string;
  fallbackText: string;
}

/**
 * Membaca berkas foto bukti secara aman langsung dari UPLOAD_DIR server-side
 * (tanpa melewati URL publik dan mencegah path traversal).
 * Mengembalikan data URI base64 (JPEG/PNG) atau null jika berkas tidak ada/tidak valid.
 */
export async function readPrivatePhotoAsDataUri(
  relativeFilePath: string
): Promise<string | null> {
  try {
    const { absolutePath } = resolveSafeUploadPath(relativeFilePath);
    const buffer = await fs.readFile(absolutePath);
    const detected = detectImageFormat(buffer);
    if (!detected) return null;
    return `data:${detected.mime};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Render React-PDF Document ke Buffer menggunakan font built-in PDF (Helvetica/Courier)
 * sehingga 100% aman berjalan di lingkungan Docker offline tanpa fetch internet.
 */
export async function renderPdfDocumentToBuffer(
  element: React.ReactElement
): Promise<Buffer> {
  const result = await renderToBuffer(
    element as React.ReactElement<DocumentProps>
  );
  return Buffer.isBuffer(result) ? result : Buffer.from(result);
}

/**
 * Bungkus buffer PDF ke NextResponse dengan header keamanan standar.
 */
export function buildPdfResponse(
  buffer: Buffer,
  filename: string,
  disposition: "inline" | "attachment" = "inline"
): NextResponse {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${safeFilename}"`,
      "Content-Length": String(buffer.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}

export function buildPdfTimestampWib(): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}`;
}
