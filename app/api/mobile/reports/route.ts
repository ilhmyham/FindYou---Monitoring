import { and, asc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { arrears, customers, reportPhotos, reports } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireMobileSession } from "@/lib/auth/guards";
import { encryptNik, maskNik } from "@/lib/crypto/nik";
import { safeMaskEncryptedNik } from "@/lib/customers/queries";
import {
  haversineDistanceMeters,
  isValidCoordinate,
  resolveCustomerCoordinate,
} from "@/lib/mobile/geo";
import {
  cleanupSavedFiles,
  savePrivatePhoto,
  validateUploadedPhotoFile,
  type ValidatedPhotoUpload,
} from "@/lib/mobile/photos";
import { getMobileThresholds } from "@/lib/mobile/settings";
import {
  isExecutionFieldStatus,
  latitudeSchema,
  longitudeSchema,
  mobileFieldStatusSchema,
  mobileStageSchema,
  nik16Schema,
  parseFormBoolean,
  parseFormNumber,
  parseFormOptionalString,
  parseMobileTimestamp,
  phoneSchema,
  recordAnomaly,
  UUID_REGEX,
} from "@/lib/mobile/validation";

const photoMetaItemSchema = z.object({
  slot: z.number().int().min(1).max(3),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  capturedAt: z.string().trim().min(1, "capturedAt foto wajib diisi"),
});

const photoMetaArraySchema = z
  .array(photoMetaItemSchema)
  .min(1, "Minimal 1 metadata foto wajib dikirim")
  .max(3, "Maksimal 3 foto per laporan");

function isPgUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

async function fetchReportPayload(reportId: string) {
  const [rep] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!rep) return null;

  const photos = await db
    .select({
      slot: reportPhotos.slot,
      sha256: reportPhotos.sha256,
      latitude: reportPhotos.latitude,
      longitude: reportPhotos.longitude,
      capturedAt: reportPhotos.capturedAt,
    })
    .from(reportPhotos)
    .where(eq(reportPhotos.reportId, reportId))
    .orderBy(asc(reportPhotos.slot));

  return {
    id: rep.id,
    arrearsId: rep.arrearsId,
    officerId: rep.officerId,
    stage: rep.stage,
    status: rep.status,
    hasSubmittedNik: Boolean(rep.submittedNikEncrypted),
    submittedMaskedNik: safeMaskEncryptedNik(rep.submittedNikEncrypted),
    submittedPhone1: rep.submittedPhone1,
    submittedPhone2: rep.submittedPhone2,
    note: rep.note,
    latitude: rep.latitude,
    longitude: rep.longitude,
    distanceM: rep.distanceM,
    capturedAt: rep.capturedAt.toISOString(),
    receivedAt: rep.receivedAt.toISOString(),
    reviewStatus: rep.reviewStatus,
    reviewNote: rep.reviewNote,
    photos: photos.map((p) => ({
      slot: p.slot,
      url: `/api/reports/${rep.id}/photos/${p.slot}`,
      sha256: p.sha256,
      latitude: p.latitude,
      longitude: p.longitude,
      capturedAt: p.capturedAt.toISOString(),
    })),
  };
}

export async function POST(request: Request) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officerId = guard.session.user.id;
  const now = new Date();

  try {
    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Payload harus berupa multipart/form-data." },
        { status: 400 }
      );
    }

    // 1. Validasi UUID laporan & cek idempotensi sebelum menulis apa pun
    const rawId = parseFormOptionalString(formData.get("id"));
    if (!rawId || !UUID_REGEX.test(rawId)) {
      return NextResponse.json(
        { error: "Field id wajib berupa UUID v4 yang valid." },
        { status: 400 }
      );
    }
    const reportId = rawId.toLowerCase();

    const [existingReport] = await db
      .select({ id: reports.id, officerId: reports.officerId })
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);

    if (existingReport) {
      if (existingReport.officerId === officerId) {
        const existingPayload = await fetchReportPayload(reportId);
        return NextResponse.json(
          {
            report: existingPayload,
            idempotent: true,
            message: "Laporan sudah tercatat sebelumnya (idempoten).",
          },
          { status: 200 }
        );
      }
      return NextResponse.json(
        {
          error: "ID laporan sudah digunakan dan tidak dapat dipakai ulang.",
          code: "REPORT_ID_CONFLICT",
        },
        { status: 403 }
      );
    }

    // 2. Validasi seluruh field form
    const arrearsId = parseFormNumber(formData.get("arrearsId"));
    if (arrearsId === null || !Number.isInteger(arrearsId) || arrearsId <= 0) {
      return NextResponse.json(
        { error: "arrearsId wajib berupa angka bulat positif." },
        { status: 400 }
      );
    }

    const stageParsed = mobileStageSchema.safeParse(
      parseFormOptionalString(formData.get("stage"))
    );
    if (!stageParsed.success) {
      return NextResponse.json(
        { error: "stage wajib bernilai 'pratul' atau 'tul'." },
        { status: 400 }
      );
    }
    const stage = stageParsed.data;

    const statusParsed = mobileFieldStatusSchema.safeParse(
      parseFormOptionalString(formData.get("status"))
    );
    if (!statusParsed.success) {
      return NextResponse.json(
        { error: "status lapangan tidak valid." },
        { status: 400 }
      );
    }
    const status = statusParsed.data;

    const note = parseFormOptionalString(formData.get("note"));
    if (note && note.length > 2000) {
      return NextResponse.json(
        { error: "Catatan maksimal 2000 karakter." },
        { status: 400 }
      );
    }

    const rawNik = parseFormOptionalString(formData.get("nik"));
    let validatedNik: string | null = null;
    if (rawNik !== null) {
      const nikParsed = nik16Schema.safeParse(rawNik);
      if (!nikParsed.success) {
        return NextResponse.json(
          { error: nikParsed.error.issues[0]?.message ?? "Format NIK tidak valid." },
          { status: 400 }
        );
      }
      validatedNik = nikParsed.data;
    }

    const rawPhone1 = parseFormOptionalString(formData.get("phone1"));
    let validatedPhone1: string | null = null;
    if (rawPhone1 !== null) {
      const p1 = phoneSchema.safeParse(rawPhone1);
      if (!p1.success) {
        return NextResponse.json(
          { error: p1.error.issues[0]?.message ?? "Format phone1 tidak valid." },
          { status: 400 }
        );
      }
      validatedPhone1 = p1.data;
    }

    const rawPhone2 = parseFormOptionalString(formData.get("phone2"));
    let validatedPhone2: string | null = null;
    if (rawPhone2 !== null) {
      const p2 = phoneSchema.safeParse(rawPhone2);
      if (!p2.success) {
        return NextResponse.json(
          { error: p2.error.issues[0]?.message ?? "Format phone2 tidak valid." },
          { status: 400 }
        );
      }
      validatedPhone2 = p2.data;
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

    const isMock = parseFormBoolean(formData.get("isMock"), false);
    if (isMock === null) {
      return NextResponse.json(
        { error: "Nilai isMock harus berupa boolean." },
        { status: 400 }
      );
    }

    const saveTagging = parseFormBoolean(formData.get("saveTagging"), true);
    if (saveTagging === null) {
      return NextResponse.json(
        { error: "Nilai saveTagging harus berupa boolean." },
        { status: 400 }
      );
    }

    const capturedAtResult = parseMobileTimestamp(
      parseFormOptionalString(formData.get("capturedAt")),
      { defaultNow: false, now, fieldLabel: "capturedAt" }
    );
    if (!capturedAtResult.ok) {
      return NextResponse.json(
        { error: capturedAtResult.error, code: "INVALID_TIMESTAMP" },
        { status: 400 }
      );
    }
    const capturedAt = capturedAtResult.date;

    // 3. Validasi kepemilikan arrears (isolasi data antar petugas)
    const [targetRow] = await db
      .select({
        arrearsId: arrears.id,
        officerId: arrears.officerId,
        currentStage: arrears.stage,
        firstInputAt: arrears.firstInputAt,
        customerId: customers.id,
        idpel: customers.idpel,
        sourceLat: customers.sourceLat,
        sourceLng: customers.sourceLng,
        taggedLat: customers.taggedLat,
        taggedLng: customers.taggedLng,
        taggedAt: customers.taggedAt,
      })
      .from(arrears)
      .innerJoin(customers, eq(arrears.customerId, customers.id))
      .where(and(eq(arrears.id, arrearsId), isNull(customers.deletedAt)))
      .limit(1);

    if (!targetRow) {
      return NextResponse.json(
        { error: "Data tunggakan pelanggan tidak ditemukan." },
        { status: 404 }
      );
    }

    if (targetRow.officerId !== officerId) {
      return NextResponse.json(
        {
          error:
            "Anda tidak memiliki izin melaporkan IDPEL milik petugas lain.",
          code: "ARREARS_FORBIDDEN",
        },
        { status: 403 }
      );
    }

    // 4. Deteksi mock location
    if (isMock) {
      await recordAnomaly({
        officerId,
        type: "lokasi_palsu",
        startedAt: capturedAt,
        detail: {
          source: "report_create",
          reportId,
          arrearsId,
          customerId: targetRow.customerId,
          idpel: targetRow.idpel,
          latitude,
          longitude,
        },
      });
      return NextResponse.json(
        {
          error: "Lokasi palsu (mock location) terdeteksi. Laporan ditolak.",
          code: "MOCK_LOCATION_DETECTED",
        },
        { status: 422 }
      );
    }

    // 5. FR-22: status eksekusi (padam, copot_mcb, bongkar) HANYA diizinkan jika stage === 'tul'
    if (stage === "pratul" && isExecutionFieldStatus(status)) {
      return NextResponse.json(
        {
          error:
            "Status eksekusi (padam, copot MCB, bongkar) hanya diizinkan pada tahap TUL.",
          code: "EXECUTION_REQUIRES_TUL",
        },
        { status: 422 }
      );
    }

    // 6. Validasi foto (1..3 file JPEG/PNG <= 5 MB, cek magic bytes) & photoMeta
    const rawPhotoEntries = formData.getAll("photos");
    if (rawPhotoEntries.length < 1 || rawPhotoEntries.length > 3) {
      return NextResponse.json(
        {
          error: "Laporan wajib melampirkan antara 1 sampai 3 foto bukti.",
          code: "INVALID_PHOTO_COUNT",
        },
        { status: 422 }
      );
    }

    const rawPhotoMeta = parseFormOptionalString(formData.get("photoMeta"));
    if (!rawPhotoMeta) {
      return NextResponse.json(
        { error: "Metadata foto (photoMeta JSON) wajib disertakan." },
        { status: 400 }
      );
    }

    let parsedMetaJson: unknown;
    try {
      parsedMetaJson = JSON.parse(rawPhotoMeta);
    } catch {
      return NextResponse.json(
        { error: "Format JSON pada photoMeta tidak valid." },
        { status: 400 }
      );
    }

    const photoMetaParsed = photoMetaArraySchema.safeParse(parsedMetaJson);
    if (!photoMetaParsed.success) {
      return NextResponse.json(
        {
          error:
            photoMetaParsed.error.issues[0]?.message ??
            "Metadata foto tidak valid.",
        },
        { status: 400 }
      );
    }

    const photoMetas = photoMetaParsed.data;
    if (photoMetas.length !== rawPhotoEntries.length) {
      return NextResponse.json(
        {
          error:
            "Jumlah item pada photoMeta harus sama dengan jumlah berkas foto yang diunggah.",
        },
        { status: 400 }
      );
    }

    const usedSlots = new Set<number>();
    const preparedPhotos: Array<{
      slot: number;
      latitude: number;
      longitude: number;
      capturedAt: Date;
      upload: ValidatedPhotoUpload;
    }> = [];

    for (let i = 0; i < rawPhotoEntries.length; i++) {
      const meta = photoMetas[i];
      if (usedSlots.has(meta.slot)) {
        return NextResponse.json(
          { error: `Slot foto ${meta.slot} duplikat pada photoMeta.` },
          { status: 400 }
        );
      }
      usedSlots.add(meta.slot);

      const photoTs = parseMobileTimestamp(meta.capturedAt, {
        defaultNow: false,
        now,
        fieldLabel: `photoMeta[${i}].capturedAt`,
      });
      if (!photoTs.ok) {
        return NextResponse.json(
          { error: photoTs.error, code: "INVALID_TIMESTAMP" },
          { status: 400 }
        );
      }

      const photoCheck = await validateUploadedPhotoFile(
        rawPhotoEntries[i],
        `Foto bukti slot ${meta.slot}`
      );
      if (!photoCheck.ok) {
        const httpStatus = photoCheck.code === "PHOTO_TOO_LARGE" ? 413 : 422;
        return NextResponse.json(
          { error: photoCheck.error, code: photoCheck.code },
          { status: httpStatus }
        );
      }

      preparedPhotos.push({
        slot: meta.slot,
        latitude: meta.latitude,
        longitude: meta.longitude,
        capturedAt: photoTs.date,
        upload: photoCheck.data,
      });
    }

    // 7. Hitung distance_m di server (prioritas tagged -> source -> null) SEBELUM update tagging
    const thresholds = await getMobileThresholds();
    const targetCoordinate = resolveCustomerCoordinate({
      taggedLat: targetRow.taggedLat,
      taggedLng: targetRow.taggedLng,
      taggedAt: targetRow.taggedAt,
      sourceLat: targetRow.sourceLat,
      sourceLng: targetRow.sourceLng,
    });

    const distanceM = targetCoordinate
      ? haversineDistanceMeters(
          latitude,
          longitude,
          targetCoordinate.latitude,
          targetCoordinate.longitude
        )
      : null;

    const isFarEvidence =
      distanceM !== null && distanceM > thresholds.evidenceRadiusM;

    const submittedNikEncrypted = validatedNik ? encryptNik(validatedNik) : null;

    // 8. Simpan foto ke disk (UPLOAD_DIR/reports/{reportId}/slot-{n}.{ext})
    const writtenAbsolutePaths: string[] = [];
    const savedPhotoRecords: Array<{
      slot: number;
      filePath: string;
      sha256: string;
      latitude: number;
      longitude: number;
      capturedAt: Date;
    }> = [];

    try {
      for (const item of preparedPhotos) {
        const relSubpath = `reports/${reportId}/slot-${item.slot}${item.upload.format.ext}`;
        const saved = await savePrivatePhoto(relSubpath, item.upload.buffer);
        writtenAbsolutePaths.push(saved.absolutePath);
        savedPhotoRecords.push({
          slot: item.slot,
          filePath: saved.relativePath,
          sha256: item.upload.sha256,
          latitude: item.latitude,
          longitude: item.longitude,
          capturedAt: item.capturedAt,
        });
      }
    } catch (ioError) {
      await cleanupSavedFiles(writtenAbsolutePaths);
      throw ioError;
    }

    // 9. Simpan seluruh perubahan dalam satu transaksi DB
    try {
      await db.transaction(async (tx) => {
        await tx.insert(reports).values({
          id: reportId,
          arrearsId,
          officerId,
          stage,
          status,
          submittedNikEncrypted,
          submittedPhone1: validatedPhone1,
          submittedPhone2: validatedPhone2,
          note,
          latitude,
          longitude,
          distanceM,
          capturedAt,
          reviewStatus: "menunggu",
        });

        await tx.insert(reportPhotos).values(
          savedPhotoRecords.map((p) => ({
            reportId,
            slot: p.slot,
            filePath: p.filePath,
            sha256: p.sha256,
            latitude: p.latitude,
            longitude: p.longitude,
            capturedAt: p.capturedAt,
          }))
        );

        // Live tagging: hanya perbarui tagged_lat/lng/at; JANGAN menimpa source_lat/lng
        // maupun customers.nik_encrypted/phone_1/phone_2 sebelum disahkan Kodir (Tahap 5).
        if (saveTagging) {
          await tx
            .update(customers)
            .set({
              taggedLat: latitude,
              taggedLng: longitude,
              taggedAt: capturedAt,
            })
            .where(eq(customers.id, targetRow.customerId));
        }

        // Perbarui arrears.first_input_at (hanya jika masih NULL) dan stage jika berubah
        const arrearsUpdate: Partial<typeof arrears.$inferInsert> = {};
        if (targetRow.firstInputAt === null) {
          arrearsUpdate.firstInputAt = capturedAt;
        }
        if (targetRow.currentStage !== stage) {
          arrearsUpdate.stage = stage;
        }
        if (Object.keys(arrearsUpdate).length > 0) {
          await tx
            .update(arrears)
            .set(arrearsUpdate)
            .where(eq(arrears.id, arrearsId));
        }

        if (isFarEvidence && targetCoordinate) {
          await recordAnomaly(
            {
              officerId,
              type: "bukti_jauh",
              startedAt: capturedAt,
              detail: {
                reportId,
                arrearsId,
                customerId: targetRow.customerId,
                idpel: targetRow.idpel,
                distanceM,
                thresholdM: thresholds.evidenceRadiusM,
                coordinateSource: targetCoordinate.source,
                reportLatitude: latitude,
                reportLongitude: longitude,
                customerLatitude: targetCoordinate.latitude,
                customerLongitude: targetCoordinate.longitude,
              },
            },
            tx
          );
        }

        await writeAuditLog(
          {
            actorId: officerId,
            action: "create",
            entity: "reports",
            entityId: reportId,
            afterData: {
              id: reportId,
              arrearsId,
              customerId: targetRow.customerId,
              idpel: targetRow.idpel,
              stage,
              status,
              hasSubmittedNik: Boolean(validatedNik),
              submittedMaskedNik: validatedNik ? maskNik(validatedNik) : null,
              submittedPhone1: validatedPhone1,
              submittedPhone2: validatedPhone2,
              note,
              latitude,
              longitude,
              distanceM,
              capturedAt: capturedAt.toISOString(),
              saveTagging,
              photoCount: savedPhotoRecords.length,
              anomalyBuktiJauh: isFarEvidence,
            },
          },
          tx
        );
      });
    } catch (txError) {
      // Tangani race condition retry UUID paralel dari petugas yang sama
      if (isPgUniqueViolation(txError)) {
        const [raceRow] = await db
          .select({ id: reports.id, officerId: reports.officerId })
          .from(reports)
          .where(eq(reports.id, reportId))
          .limit(1);
        if (raceRow && raceRow.officerId === officerId) {
          const existingPayload = await fetchReportPayload(reportId);
          return NextResponse.json(
            {
              report: existingPayload,
              idempotent: true,
              message: "Laporan sudah tercatat sebelumnya (idempoten).",
            },
            { status: 200 }
          );
        }
      }
      await cleanupSavedFiles(writtenAbsolutePaths);
      throw txError;
    }

    const createdPayload = await fetchReportPayload(reportId);

    return NextResponse.json(
      {
        report: createdPayload,
        idempotent: false,
        anomalyFlagged: isFarEvidence,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error saat membuat laporan mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan laporan lapangan." },
      { status: 500 }
    );
  }
}
