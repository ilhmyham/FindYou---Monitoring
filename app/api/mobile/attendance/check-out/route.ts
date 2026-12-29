import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { attendances } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireMobileSession } from "@/lib/auth/guards";
import { getWibDateString } from "@/lib/time";

export async function POST(request: Request) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officerId = guard.session.user.id;
  const now = new Date();
  const todayWib = getWibDateString(now);

  try {
    // Prioritaskan absensi aktif (check_out_at IS NULL) terbaru milik petugas
    const [openAttendance] = await db
      .select()
      .from(attendances)
      .where(
        and(eq(attendances.officerId, officerId), isNull(attendances.checkOutAt))
      )
      .orderBy(desc(attendances.checkInAt))
      .limit(1);

    if (openAttendance) {
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(attendances)
          .set({ checkOutAt: now })
          .where(eq(attendances.id, openAttendance.id))
          .returning();

        await writeAuditLog(
          {
            actorId: officerId,
            action: "update",
            entity: "attendances",
            entityId: row.id,
            beforeData: {
              id: openAttendance.id,
              workDate: openAttendance.workDate,
              checkOutAt: null,
            },
            afterData: {
              id: row.id,
              workDate: row.workDate,
              checkOutAt: row.checkOutAt?.toISOString() ?? null,
            },
          },
          tx
        );

        return row;
      });

      return NextResponse.json({
        attendance: {
          id: updated.id,
          officerId: updated.officerId,
          workDate: updated.workDate,
          checkInAt: updated.checkInAt.toISOString(),
          checkOutAt: updated.checkOutAt?.toISOString() ?? null,
          latitude: updated.latitude,
          longitude: updated.longitude,
          distanceM: updated.distanceM,
        },
        alreadyCheckedOut: false,
        message: "Absen pulang berhasil dicatat.",
      });
    }

    // Jika tidak ada absen terbuka, cek apakah hari ini sudah check-out (idempoten)
    const [todayAttendance] = await db
      .select()
      .from(attendances)
      .where(
        and(
          eq(attendances.officerId, officerId),
          eq(attendances.workDate, todayWib)
        )
      )
      .limit(1);

    if (todayAttendance) {
      return NextResponse.json({
        attendance: {
          id: todayAttendance.id,
          officerId: todayAttendance.officerId,
          workDate: todayAttendance.workDate,
          checkInAt: todayAttendance.checkInAt.toISOString(),
          checkOutAt: todayAttendance.checkOutAt?.toISOString() ?? null,
          latitude: todayAttendance.latitude,
          longitude: todayAttendance.longitude,
          distanceM: todayAttendance.distanceM,
        },
        alreadyCheckedOut: true,
        message: "Absen pulang hari ini sudah tercatat sebelumnya.",
      });
    }

    return NextResponse.json(
      {
        error: "Belum ada absensi masuk aktif untuk ditutup.",
        code: "NO_ACTIVE_ATTENDANCE",
      },
      { status: 409 }
    );
  } catch (error) {
    console.error("Error saat absen pulang mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses absen pulang." },
      { status: 500 }
    );
  }
}
