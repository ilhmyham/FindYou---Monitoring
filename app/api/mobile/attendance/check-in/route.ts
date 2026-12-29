import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { attendances, offices } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireMobileSession } from "@/lib/auth/guards";
import { haversineDistanceMeters, isValidCoordinate } from "@/lib/mobile/geo";
import {
  cleanupSavedFiles,
  savePrivatePhoto,
  validateUploadedPhotoFile,
} from "@/lib/mobile/photos";
import { getMobileThresholds } from "@/lib/mobile/settings";
import {
  parseFormBoolean,
  parseFormNumber,
  parseFormOptionalString,
  parseMobileTimestamp,
  recordAnomaly,
} from "@/lib/mobile/validation";
import { getWibDateString } from "@/lib/time";

function isPgUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

export async function POST(request: Request) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officer = guard.session.user;
  const now = new Date();
  const workDate = getWibDateString(now);

  try {
    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Payload harus berupa multipart/form-data." },
        { status: 400 }
      );
    }

    const latitude = parseFormNumber(formData.get("latitude"));
    const longitude = parseFormNumber(formData.get("longitude"));
    if (
      latitude === null ||
      longitude === null ||
      !isValidCoordinate(latitude, longitude)
    ) {
      return NextResponse.json(
        { error: "Koordinat latitude dan longitude wajib valid." },
        { status: 400 }
      );
    }

    const rawAccuracy = formData.get("accuracyM");
    let accuracyM: number | null = null;
    if (
      rawAccuracy !== null &&
      typeof rawAccuracy === "string" &&
      rawAccuracy.trim() !== ""
    ) {
      const parsedAcc = Number(rawAccuracy.trim());
      if (!Number.isFinite(parsedAcc) || parsedAcc < 0) {
        return NextResponse.json(
          { error: "Nilai accuracyM harus berupa angka tidak negatif." },
          { status: 400 }
        );
      }
      accuracyM = parsedAcc;
    }

    const isMock = parseFormBoolean(formData.get("isMock"), false);
    if (isMock === null) {
      return NextResponse.json(
        { error: "Nilai isMock harus berupa boolean (true/false)." },
        { status: 400 }
      );
    }

    const recordedAtResult = parseMobileTimestamp(
      parseFormOptionalString(formData.get("recordedAt")),
      { defaultNow: true, now, fieldLabel: "recordedAt" }
    );
    if (!recordedAtResult.ok) {
      return NextResponse.json(
        { error: recordedAtResult.error, code: "INVALID_TIMESTAMP" },
        { status: 400 }
      );
    }
    const eventTime = recordedAtResult.date;

    const photoResult = await validateUploadedPhotoFile(
      formData.get("photo"),
      "Foto absensi"
    );
    if (!photoResult.ok) {
      const status = photoResult.code === "PHOTO_TOO_LARGE" ? 413 : 422;
      return NextResponse.json(
        { error: photoResult.error, code: photoResult.code },
        { status }
      );
    }

    if (!officer.officeId) {
      return NextResponse.json(
        {
          error:
            "Akun petugas belum memiliki kantor absensi. Hubungi Admin.",
          code: "OFFICE_NOT_ASSIGNED",
        },
        { status: 422 }
      );
    }

    const [officeRows, thresholds, existingRows] = await Promise.all([
      db
        .select({
          id: offices.id,
          name: offices.name,
          latitude: offices.latitude,
          longitude: offices.longitude,
          radiusM: offices.radiusM,
        })
        .from(offices)
        .where(eq(offices.id, officer.officeId))
        .limit(1),
      getMobileThresholds(),
      db
        .select({ id: attendances.id })
        .from(attendances)
        .where(
          and(
            eq(attendances.officerId, officer.id),
            eq(attendances.workDate, workDate)
          )
        )
        .limit(1),
    ]);

    const office = officeRows[0];
    if (!office) {
      return NextResponse.json(
        { error: "Data kantor absensi tidak ditemukan." },
        { status: 422 }
      );
    }

    if (existingRows[0]) {
      return NextResponse.json(
        {
          error: `Anda sudah melakukan absen masuk hari ini (${workDate} WIB).`,
          code: "ALREADY_CHECKED_IN",
        },
        { status: 409 }
      );
    }

    // Tolak mock location & catat ke anomalies
    if (isMock) {
      await recordAnomaly({
        officerId: officer.id,
        type: "lokasi_palsu",
        startedAt: eventTime,
        detail: {
          source: "attendance_check_in",
          workDate,
          officeId: office.id,
          officeName: office.name,
          latitude,
          longitude,
          accuracyM,
        },
      });
      return NextResponse.json(
        {
          error: "Lokasi palsu (mock location) terdeteksi. Absen masuk ditolak.",
          code: "MOCK_LOCATION_DETECTED",
        },
        { status: 422 }
      );
    }

    // Hitung jarak Haversine ke kantor di server
    const distanceM = haversineDistanceMeters(
      latitude,
      longitude,
      office.latitude,
      office.longitude
    );
    const allowedRadiusM =
      office.radiusM > 0 ? office.radiusM : thresholds.attendanceRadiusM;

    if (distanceM > allowedRadiusM) {
      await recordAnomaly({
        officerId: officer.id,
        type: "absen_luar_radius",
        startedAt: eventTime,
        detail: {
          source: "attendance_check_in",
          workDate,
          officeId: office.id,
          officeName: office.name,
          latitude,
          longitude,
          accuracyM,
          distanceM,
          allowedRadiusM,
        },
      });
      return NextResponse.json(
        {
          error: `Jarak Anda (${distanceM} m) berada di luar radius kantor (${allowedRadiusM} m). Absen masuk ditolak.`,
          code: "OUT_OF_OFFICE_RADIUS",
          distanceM,
          allowedRadiusM,
        },
        { status: 422 }
      );
    }

    // Simpan foto ke UPLOAD_DIR/attendance/{workDate}/{uuid}.{ext}
    const fileId = crypto.randomUUID();
    const savedPhoto = await savePrivatePhoto(
      `attendance/${workDate}/${fileId}${photoResult.data.format.ext}`,
      photoResult.data.buffer
    );

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(attendances)
          .values({
            officerId: officer.id,
            workDate,
            checkInAt: now,
            latitude,
            longitude,
            distanceM,
            photoPath: savedPhoto.relativePath,
          })
          .returning();

        await writeAuditLog(
          {
            actorId: officer.id,
            action: "create",
            entity: "attendances",
            entityId: inserted.id,
            afterData: {
              id: inserted.id,
              officerId: officer.id,
              workDate,
              checkInAt: now.toISOString(),
              latitude,
              longitude,
              distanceM,
              allowedRadiusM,
              photoSha256: photoResult.data.sha256,
            },
          },
          tx
        );

        return inserted;
      });

      return NextResponse.json(
        {
          attendance: {
            id: created.id,
            officerId: created.officerId,
            workDate: created.workDate,
            checkInAt: created.checkInAt.toISOString(),
            checkOutAt: null,
            latitude: created.latitude,
            longitude: created.longitude,
            distanceM: created.distanceM,
            allowedRadiusM,
            photoUrl: `/api/attendance/${created.id}/photo`,
          },
        },
        { status: 201 }
      );
    } catch (txError) {
      await cleanupSavedFiles([savedPhoto.absolutePath]);
      if (isPgUniqueViolation(txError)) {
        return NextResponse.json(
          {
            error: `Anda sudah melakukan absen masuk hari ini (${workDate} WIB).`,
            code: "ALREADY_CHECKED_IN",
          },
          { status: 409 }
        );
      }
      throw txError;
    }
  } catch (error) {
    console.error("Error saat absen masuk mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses absen masuk." },
      { status: 500 }
    );
  }
}
