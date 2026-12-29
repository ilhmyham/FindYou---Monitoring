import { and, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { attendances, locationPoints } from "@/db/schema";
import { requireMobileSession } from "@/lib/auth/guards";
import {
  computeImplicitSpeedKmh,
  haversineDistanceMeters,
} from "@/lib/mobile/geo";
import { getMobileThresholds } from "@/lib/mobile/settings";
import {
  latitudeSchema,
  longitudeSchema,
  parseMobileTimestamp,
  recordAnomaly,
} from "@/lib/mobile/validation";
import { getWibDateString } from "@/lib/time";

const MAX_POINTS_PER_BATCH = 200;
const CHECK_IN_CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

const locationPointInputSchema = z.object({
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  accuracyM: z.number().finite().min(0).nullable().optional(),
  isMock: z.boolean().optional().default(false),
  recordedAt: z.string().trim().min(1, "recordedAt wajib diisi"),
});

const locationsBatchSchema = z.object({
  points: z
    .array(locationPointInputSchema)
    .min(1, "Minimal 1 titik lokasi wajib dikirim")
    .max(
      MAX_POINTS_PER_BATCH,
      `Maksimal ${MAX_POINTS_PER_BATCH} titik lokasi per permintaan`
    ),
});

interface ParsedPoint {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  isMock: boolean;
  recordedAt: Date;
  workDateWib: string;
}

export async function POST(request: Request) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officerId = guard.session.user.id;
  const now = new Date();

  try {
    const body = await request.json().catch(() => null);
    const parsed = locationsBatchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Payload titik lokasi tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const parsedPoints: ParsedPoint[] = [];
    for (let idx = 0; idx < parsed.data.points.length; idx++) {
      const p = parsed.data.points[idx];
      const ts = parseMobileTimestamp(p.recordedAt, {
        defaultNow: false,
        now,
        fieldLabel: `points[${idx}].recordedAt`,
      });
      if (!ts.ok) {
        return NextResponse.json(
          { error: ts.error, code: "INVALID_TIMESTAMP" },
          { status: 400 }
        );
      }
      parsedPoints.push({
        latitude: p.latitude,
        longitude: p.longitude,
        accuracyM: p.accuracyM ?? null,
        isMock: Boolean(p.isMock),
        recordedAt: ts.date,
        workDateWib: getWibDateString(ts.date),
      });
    }

    // Urutkan kronologis agar pemeriksaan lompatan jarak antar titik berurutan akurat
    parsedPoints.sort(
      (a, b) => a.recordedAt.getTime() - b.recordedAt.getTime()
    );

    const uniqueWorkDates = Array.from(
      new Set([...parsedPoints.map((p) => p.workDateWib), getWibDateString(now)])
    );

    const [candidateAttendances, thresholds] = await Promise.all([
      db
        .select({
          id: attendances.id,
          workDate: attendances.workDate,
          checkInAt: attendances.checkInAt,
          checkOutAt: attendances.checkOutAt,
        })
        .from(attendances)
        .where(
          and(
            eq(attendances.officerId, officerId),
            or(
              isNull(attendances.checkOutAt),
              inArray(attendances.workDate, uniqueWorkDates)
            )
          )
        )
        .orderBy(desc(attendances.checkInAt)),
      getMobileThresholds(),
    ]);

    if (candidateAttendances.length === 0) {
      return NextResponse.json(
        {
          error:
            "Belum ada absensi aktif untuk merekam titik lokasi. Silakan absen masuk terlebih dahulu.",
          code: "NO_ACTIVE_ATTENDANCE",
        },
        { status: 409 }
      );
    }

    const findMatchingAttendance = (pt: ParsedPoint) => {
      const ptMs = pt.recordedAt.getTime();
      // 1. Cocokkan absensi terbuka pada tanggal WIB yang sama
      const sameDateOpen = candidateAttendances.find(
        (att) =>
          att.workDate === pt.workDateWib &&
          att.checkOutAt === null &&
          ptMs >= att.checkInAt.getTime() - CHECK_IN_CLOCK_TOLERANCE_MS
      );
      if (sameDateOpen) return sameDateOpen;

      // 2. Cocokkan titik offline susulan sebelum check_out_at pada tanggal yang sesuai
      const sameDateClosed = candidateAttendances.find(
        (att) =>
          att.workDate === pt.workDateWib &&
          att.checkOutAt !== null &&
          ptMs >= att.checkInAt.getTime() - CHECK_IN_CLOCK_TOLERANCE_MS &&
          ptMs <= att.checkOutAt.getTime()
      );
      if (sameDateClosed) return sameDateClosed;

      // 3. Fallback: absensi terbuka lintas tengah malam
      const anyOpen = candidateAttendances.find(
        (att) =>
          att.checkOutAt === null &&
          ptMs >= att.checkInAt.getTime() - CHECK_IN_CLOCK_TOLERANCE_MS
      );
      return anyOpen ?? null;
    };

    const matchedEntries = parsedPoints.map((pt) => ({
      point: pt,
      attendance: findMatchingAttendance(pt),
    }));

    const matchedCount = matchedEntries.filter((e) => e.attendance !== null).length;
    if (matchedCount === 0) {
      return NextResponse.json(
        {
          error:
            "Tidak ada absensi aktif atau rentang absensi yang cocok untuk titik lokasi yang dikirim.",
          code: "NO_ACTIVE_ATTENDANCE",
        },
        { status: 409 }
      );
    }

    let accepted = 0;
    let duplicated = 0;
    let flaggedMock = 0;
    let flaggedJump = 0;
    let skippedNoAttendance = 0;

    // Deduplikasi intra-batch berdasarkan (attendanceId, recordedAt)
    const seenKeys = new Set<string>();

    for (const entry of matchedEntries) {
      const { point, attendance } = entry;
      if (!attendance) {
        skippedNoAttendance++;
        continue;
      }

      const key = `${attendance.id}:${point.recordedAt.getTime()}`;
      if (seenKeys.has(key)) {
        duplicated++;
        continue;
      }
      seenKeys.add(key);

      // Titik mock location: catat ke anomalies (ON CONFLICT DO NOTHING) & tolak masuk rute valid
      if (point.isMock) {
        flaggedMock++;
        await recordAnomaly({
          officerId,
          type: "lokasi_palsu",
          startedAt: point.recordedAt,
          detail: {
            source: "location_tracking",
            attendanceId: attendance.id,
            workDate: attendance.workDate,
            latitude: point.latitude,
            longitude: point.longitude,
            accuracyM: point.accuracyM,
          },
        });
        continue;
      }

      // Ambil titik non-mock terakhir sebelum recordedAt titik ini untuk deteksi lompatan jarak
      const [prevPoint] = await db
        .select({
          latitude: locationPoints.latitude,
          longitude: locationPoints.longitude,
          recordedAt: locationPoints.recordedAt,
        })
        .from(locationPoints)
        .where(
          and(
            eq(locationPoints.attendanceId, attendance.id),
            eq(locationPoints.isMock, false),
            lt(locationPoints.recordedAt, point.recordedAt)
          )
        )
        .orderBy(desc(locationPoints.recordedAt))
        .limit(1);

      const inserted = await db
        .insert(locationPoints)
        .values({
          attendanceId: attendance.id,
          latitude: point.latitude,
          longitude: point.longitude,
          accuracyM: point.accuracyM,
          isMock: false,
          recordedAt: point.recordedAt,
        })
        .onConflictDoNothing({
          target: [locationPoints.attendanceId, locationPoints.recordedAt],
        })
        .returning({ id: locationPoints.id });

      if (inserted.length === 0) {
        duplicated++;
        continue;
      }

      accepted++;

      if (prevPoint) {
        const distanceM = haversineDistanceMeters(
          prevPoint.latitude,
          prevPoint.longitude,
          point.latitude,
          point.longitude
        );
        const deltaMs =
          point.recordedAt.getTime() - prevPoint.recordedAt.getTime();
        const speedKmh = computeImplicitSpeedKmh(distanceM, deltaMs);

        if (
          distanceM > thresholds.minJumpDistanceM &&
          speedKmh > thresholds.maxJumpSpeedKmh
        ) {
          flaggedJump++;
          await recordAnomaly({
            officerId,
            type: "lompatan_jarak",
            startedAt: point.recordedAt,
            detail: {
              attendanceId: attendance.id,
              workDate: attendance.workDate,
              from: {
                latitude: prevPoint.latitude,
                longitude: prevPoint.longitude,
                recordedAt: prevPoint.recordedAt.toISOString(),
              },
              to: {
                latitude: point.latitude,
                longitude: point.longitude,
                recordedAt: point.recordedAt.toISOString(),
              },
              distanceM,
              deltaSeconds: Math.round((deltaMs / 1000) * 100) / 100,
              speedKmh,
              thresholdKmh: thresholds.maxJumpSpeedKmh,
              minDistanceM: thresholds.minJumpDistanceM,
            },
          });
        }
      }
    }

    return NextResponse.json({
      accepted,
      duplicated,
      flaggedMock,
      flaggedJump,
      skippedNoAttendance,
      totalReceived: parsedPoints.length,
    });
  } catch (error) {
    console.error("Error saat menyimpan batch lokasi mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses data titik lokasi." },
      { status: 500 }
    );
  }
}
