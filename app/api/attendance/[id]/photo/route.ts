import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { attendances, users } from "@/db/schema";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { resolveSafeUploadPath } from "@/lib/mobile/photos";

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  return "image/jpeg";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { id: rawId } = await context.params;
  const attendanceId = Number(rawId);
  if (!Number.isInteger(attendanceId) || attendanceId <= 0) {
    return NextResponse.json(
      { error: "Parameter ID absensi tidak valid." },
      { status: 400 }
    );
  }

  try {
    const [row] = await db
      .select({
        id: attendances.id,
        photoPath: attendances.photoPath,
        officerId: attendances.officerId,
        coordinatorId: users.coordinatorId,
      })
      .from(attendances)
      .innerJoin(users, eq(attendances.officerId, users.id))
      .where(eq(attendances.id, attendanceId))
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { error: "Data absensi tidak ditemukan." },
        { status: 404 }
      );
    }

    // Otorisasi: superuser/admin semua absensi; koordinator hanya petugas bawahannya
    if (
      guard.session.user.role === "koordinator" &&
      row.coordinatorId !== guard.session.user.id
    ) {
      return NextResponse.json(
        {
          error:
            "Anda hanya dapat melihat foto absensi milik petugas di bawah koordinasi Anda.",
        },
        { status: 403 }
      );
    }

    let absolutePath: string;
    try {
      absolutePath = resolveSafeUploadPath(row.photoPath).absolutePath;
    } catch {
      return NextResponse.json(
        { error: "Lokasi berkas foto absensi tidak valid." },
        { status: 403 }
      );
    }

    const fileBuffer = await fs.readFile(absolutePath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": getMimeType(absolutePath),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return NextResponse.json(
        { error: "Berkas foto absensi tidak ditemukan di penyimpanan." },
        { status: 404 }
      );
    }
    console.error("Gagal menyajikan foto absensi:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membaca foto absensi." },
      { status: 500 }
    );
  }
}
