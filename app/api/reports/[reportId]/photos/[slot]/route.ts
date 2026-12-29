import fs from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { reportPhotos } from "@/db/schema";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { getUploadDir } from "@/lib/env";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ reportId: string; slot: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { reportId, slot: rawSlot } = await context.params;
  const slot = Number(rawSlot);

  if (
    !UUID_REGEX.test(reportId) ||
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > 3
  ) {
    return NextResponse.json(
      { error: "Parameter foto tidak valid." },
      { status: 400 }
    );
  }

  try {
    const [photo] = await db
      .select({
        filePath: reportPhotos.filePath,
      })
      .from(reportPhotos)
      .where(
        and(eq(reportPhotos.reportId, reportId), eq(reportPhotos.slot, slot))
      )
      .limit(1);

    if (!photo) {
      return NextResponse.json(
        { error: "Foto bukti tidak ditemukan." },
        { status: 404 }
      );
    }

    const uploadRoot = path.resolve(getUploadDir());
    const resolvedPath = path.resolve(uploadRoot, photo.filePath);
    if (
      resolvedPath !== uploadRoot &&
      !resolvedPath.startsWith(`${uploadRoot}${path.sep}`)
    ) {
      return NextResponse.json(
        { error: "Lokasi berkas foto tidak valid." },
        { status: 403 }
      );
    }

    const fileBuffer = await fs.readFile(resolvedPath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": getMimeType(resolvedPath),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return NextResponse.json(
        { error: "Berkas foto bukti belum tersedia di penyimpanan." },
        { status: 404 }
      );
    }
    console.error("Gagal menyajikan foto bukti:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membaca foto bukti." },
      { status: 500 }
    );
  }
}
