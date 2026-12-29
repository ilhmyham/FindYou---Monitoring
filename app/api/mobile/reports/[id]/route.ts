import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  arrears,
  customers,
  editRequests,
  reportEdits,
  reports,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireMobileSession } from "@/lib/auth/guards";
import { encryptNik, maskNik } from "@/lib/crypto/nik";
import { safeMaskEncryptedNik } from "@/lib/customers/queries";
import {
  haversineDistanceMeters,
  resolveCustomerCoordinate,
} from "@/lib/mobile/geo";
import { getMobileThresholds } from "@/lib/mobile/settings";
import {
  isExecutionFieldStatus,
  latitudeSchema,
  longitudeSchema,
  mobileFieldStatusSchema,
  mobileStageSchema,
  nik16Schema,
  phoneSchema,
  recordAnomaly,
  UUID_REGEX,
} from "@/lib/mobile/validation";
import { getWibDateString, getWibDayBoundsUtc } from "@/lib/time";

const patchReportSchema = z
  .object({
    stage: mobileStageSchema.optional(),
    status: mobileFieldStatusSchema.optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    nik: z.union([nik16Schema, z.literal(""), z.null()]).optional(),
    phone1: z.union([phoneSchema, z.literal(""), z.null()]).optional(),
    phone2: z.union([phoneSchema, z.literal(""), z.null()]).optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    isMock: z.boolean().optional().default(false),
    saveTagging: z.boolean().optional().default(false),
  })
  .refine(
    (data) =>
      (data.latitude === undefined && data.longitude === undefined) ||
      (data.latitude !== undefined && data.longitude !== undefined),
    {
      message: "latitude dan longitude harus diisi bersamaan jika diubah.",
    }
  );

type PatchTxResult =
  | { kind: "not_found" }
  | { kind: "forbidden" }
  | { kind: "approved" }
  | { kind: "mock_detected" }
  | { kind: "fr22_violation" }
  | {
      kind: "edit_limit_reached";
      editsToday: number;
      maxEditsPerDay: number;
      wibDate: string;
    }
  | {
      kind: "ok";
      report: {
        id: string;
        arrearsId: number;
        officerId: number;
        stage: string;
        status: string;
        hasSubmittedNik: boolean;
        submittedMaskedNik: string;
        submittedPhone1: string | null;
        submittedPhone2: string | null;
        note: string | null;
        latitude: number;
        longitude: number;
        distanceM: number | null;
        capturedAt: string;
        receivedAt: string;
        reviewStatus: string;
        reviewNote: string | null;
      };
      editMeta: {
        wibDate: string;
        editsToday: number;
        maxEditsPerDay: number;
        remainingEditsToday: number;
        usedApprovedRequestId: number | null;
        resetFromRejected: boolean;
      };
    };

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officerId = guard.session.user.id;
  const { id: rawReportId } = await context.params;
  const reportId = rawReportId.toLowerCase();

  if (!UUID_REGEX.test(reportId)) {
    return NextResponse.json(
      { error: "Parameter ID laporan harus berupa UUID yang valid." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = patchReportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Data perubahan laporan tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const hasChanges =
      input.stage !== undefined ||
      input.status !== undefined ||
      input.note !== undefined ||
      input.nik !== undefined ||
      input.phone1 !== undefined ||
      input.phone2 !== undefined ||
      input.latitude !== undefined;

    if (!hasChanges) {
      return NextResponse.json(
        { error: "Minimal satu field perubahan wajib disertakan." },
        { status: 400 }
      );
    }

    const now = new Date();
    const { wibDate, startUtc, endUtc } = getWibDayBoundsUtc(
      getWibDateString(now)
    );
    const thresholds = await getMobileThresholds();

    const result: PatchTxResult = await db.transaction(async (tx) => {
      // Kunci baris laporan agar pemeriksaan kuota edit 2x tidak race condition
      const [existing] = await tx
        .select()
        .from(reports)
        .where(eq(reports.id, reportId))
        .for("update")
        .limit(1);

      if (!existing) {
        return { kind: "not_found" };
      }

      if (existing.officerId !== officerId) {
        return { kind: "forbidden" };
      }

      if (existing.reviewStatus === "disahkan") {
        return { kind: "approved" };
      }

      if (input.isMock) {
        await recordAnomaly(
          {
            officerId,
            type: "lokasi_palsu",
            startedAt: now,
            detail: {
              source: "report_edit",
              reportId,
              arrearsId: existing.arrearsId,
              latitude: input.latitude ?? existing.latitude,
              longitude: input.longitude ?? existing.longitude,
            },
          },
          tx
        );
        return { kind: "mock_detected" };
      }

      const nextStage = input.stage ?? existing.stage;
      const nextStatus = input.status ?? existing.status;

      // FR-22: status eksekusi hanya diizinkan pada tahap TUL
      if (nextStage === "pratul" && isExecutionFieldStatus(nextStatus)) {
        return { kind: "fr22_violation" };
      }

      // Hitung edit reguler (tanpa request_id) untuk laporan ini pada hari WIB ini
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(reportEdits)
        .where(
          and(
            eq(reportEdits.reportId, reportId),
            isNull(reportEdits.requestId),
            gte(reportEdits.editedAt, startUtc),
            lte(reportEdits.editedAt, endUtc)
          )
        );

      const editsToday = Number(countRow?.count ?? 0);
      let consumedRequestId: number | null = null;

      if (editsToday >= thresholds.maxEditsPerDay) {
        const [approvedRequest] = await tx
          .select({ id: editRequests.id })
          .from(editRequests)
          .where(
            and(
              eq(editRequests.reportId, reportId),
              eq(editRequests.requestedBy, officerId),
              eq(editRequests.status, "disetujui")
            )
          )
          .orderBy(asc(editRequests.id))
          .for("update")
          .limit(1);

        if (!approvedRequest) {
          return {
            kind: "edit_limit_reached",
            editsToday,
            maxEditsPerDay: thresholds.maxEditsPerDay,
            wibDate,
          };
        }

        await tx
          .update(editRequests)
          .set({ status: "terpakai" })
          .where(eq(editRequests.id, approvedRequest.id));

        consumedRequestId = approvedRequest.id;
      }

      const [arrearsRow] = await tx
        .select({
          arrearsId: arrears.id,
          currentStage: arrears.stage,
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
        .where(eq(arrears.id, existing.arrearsId))
        .limit(1);

      const nextLat = input.latitude ?? existing.latitude;
      const nextLng = input.longitude ?? existing.longitude;
      let nextDistanceM = existing.distanceM;

      if (
        input.latitude !== undefined &&
        input.longitude !== undefined &&
        arrearsRow
      ) {
        const targetCoord = resolveCustomerCoordinate({
          taggedLat: arrearsRow.taggedLat,
          taggedLng: arrearsRow.taggedLng,
          taggedAt: arrearsRow.taggedAt,
          sourceLat: arrearsRow.sourceLat,
          sourceLng: arrearsRow.sourceLng,
        });
        nextDistanceM = targetCoord
          ? haversineDistanceMeters(
              nextLat,
              nextLng,
              targetCoord.latitude,
              targetCoord.longitude
            )
          : null;

        if (
          nextDistanceM !== null &&
          nextDistanceM > thresholds.evidenceRadiusM &&
          targetCoord
        ) {
          await recordAnomaly(
            {
              officerId,
              type: "bukti_jauh",
              startedAt: now,
              detail: {
                source: "report_edit",
                reportId,
                arrearsId: existing.arrearsId,
                customerId: arrearsRow.customerId,
                idpel: arrearsRow.idpel,
                distanceM: nextDistanceM,
                thresholdM: thresholds.evidenceRadiusM,
                coordinateSource: targetCoord.source,
              },
            },
            tx
          );
        }
      }

      const nextNikEncrypted =
        input.nik === undefined
          ? existing.submittedNikEncrypted
          : input.nik === null || input.nik === ""
            ? null
            : encryptNik(input.nik);

      const nextPhone1 =
        input.phone1 === undefined
          ? existing.submittedPhone1
          : input.phone1 === null || input.phone1 === ""
            ? null
            : input.phone1;

      const nextPhone2 =
        input.phone2 === undefined
          ? existing.submittedPhone2
          : input.phone2 === null || input.phone2 === ""
            ? null
            : input.phone2;

      const nextNote =
        input.note === undefined
          ? existing.note
          : input.note === null || input.note === ""
            ? null
            : input.note;

      // State machine PRD 4.5: laporan ditolak -> diperbaiki petugas -> kembali menunggu
      const resetFromRejected = existing.reviewStatus === "ditolak";

      const beforeSnapshot: Record<string, unknown> = {
        stage: existing.stage,
        status: existing.status,
        hasSubmittedNik: Boolean(existing.submittedNikEncrypted),
        submittedMaskedNik: safeMaskEncryptedNik(
          existing.submittedNikEncrypted
        ),
        submittedPhone1: existing.submittedPhone1,
        submittedPhone2: existing.submittedPhone2,
        note: existing.note,
        latitude: existing.latitude,
        longitude: existing.longitude,
        distanceM: existing.distanceM,
        reviewStatus: existing.reviewStatus,
        reviewedBy: existing.reviewedBy,
        reviewedAt: existing.reviewedAt
          ? existing.reviewedAt.toISOString()
          : null,
        reviewNote: existing.reviewNote,
      };

      const [updated] = await tx
        .update(reports)
        .set({
          stage: nextStage,
          status: nextStatus,
          submittedNikEncrypted: nextNikEncrypted,
          submittedPhone1: nextPhone1,
          submittedPhone2: nextPhone2,
          note: nextNote,
          latitude: nextLat,
          longitude: nextLng,
          distanceM: nextDistanceM,
          ...(resetFromRejected
            ? {
                reviewStatus: "menunggu" as const,
                reviewedBy: null,
                reviewedAt: null,
                reviewNote: null,
              }
            : {}),
        })
        .where(eq(reports.id, reportId))
        .returning();

      if (arrearsRow && arrearsRow.currentStage !== nextStage) {
        await tx
          .update(arrears)
          .set({ stage: nextStage })
          .where(eq(arrears.id, arrearsRow.arrearsId));
      }

      if (
        input.saveTagging &&
        input.latitude !== undefined &&
        input.longitude !== undefined &&
        arrearsRow
      ) {
        await tx
          .update(customers)
          .set({
            taggedLat: nextLat,
            taggedLng: nextLng,
            taggedAt: now,
          })
          .where(eq(customers.id, arrearsRow.customerId));
      }

      await tx.insert(reportEdits).values({
        reportId,
        editedBy: officerId,
        requestId: consumedRequestId,
        beforeData: beforeSnapshot,
        editedAt: now,
      });

      const afterMaskedNik =
        input.nik && input.nik.length === 16
          ? maskNik(input.nik)
          : safeMaskEncryptedNik(updated.submittedNikEncrypted);

      const afterSnapshot: Record<string, unknown> = {
        stage: updated.stage,
        status: updated.status,
        hasSubmittedNik: Boolean(updated.submittedNikEncrypted),
        submittedMaskedNik: afterMaskedNik,
        submittedPhone1: updated.submittedPhone1,
        submittedPhone2: updated.submittedPhone2,
        note: updated.note,
        latitude: updated.latitude,
        longitude: updated.longitude,
        distanceM: updated.distanceM,
        reviewStatus: updated.reviewStatus,
        usedApprovedRequestId: consumedRequestId,
        resetFromRejected,
        previousReviewNote: resetFromRejected ? existing.reviewNote : null,
      };

      await writeAuditLog(
        {
          actorId: officerId,
          action: "update",
          entity: "reports",
          entityId: reportId,
          beforeData: beforeSnapshot,
          afterData: afterSnapshot,
        },
        tx
      );

      const newRegularEditsToday =
        consumedRequestId === null ? editsToday + 1 : editsToday;

      return {
        kind: "ok",
        report: {
          id: updated.id,
          arrearsId: updated.arrearsId,
          officerId: updated.officerId,
          stage: updated.stage,
          status: updated.status,
          hasSubmittedNik: Boolean(updated.submittedNikEncrypted),
          submittedMaskedNik: afterMaskedNik,
          submittedPhone1: updated.submittedPhone1,
          submittedPhone2: updated.submittedPhone2,
          note: updated.note,
          latitude: updated.latitude,
          longitude: updated.longitude,
          distanceM: updated.distanceM,
          capturedAt: updated.capturedAt.toISOString(),
          receivedAt: updated.receivedAt.toISOString(),
          reviewStatus: updated.reviewStatus,
          reviewNote: updated.reviewNote,
        },
        editMeta: {
          wibDate,
          editsToday: newRegularEditsToday,
          maxEditsPerDay: thresholds.maxEditsPerDay,
          remainingEditsToday: Math.max(
            0,
            thresholds.maxEditsPerDay - newRegularEditsToday
          ),
          usedApprovedRequestId: consumedRequestId,
          resetFromRejected,
        },
      };
    });

    switch (result.kind) {
      case "not_found":
        return NextResponse.json(
          { error: "Laporan tidak ditemukan." },
          { status: 404 }
        );
      case "forbidden":
        return NextResponse.json(
          {
            error: "Anda tidak memiliki izin mengubah laporan milik petugas lain.",
            code: "REPORT_FORBIDDEN",
          },
          { status: 403 }
        );
      case "approved":
        return NextResponse.json(
          {
            error: "Laporan yang sudah disahkan tidak dapat diubah lagi.",
            code: "REPORT_ALREADY_APPROVED",
          },
          { status: 409 }
        );
      case "mock_detected":
        return NextResponse.json(
          {
            error:
              "Lokasi palsu (mock location) terdeteksi. Perubahan laporan ditolak.",
            code: "MOCK_LOCATION_DETECTED",
          },
          { status: 422 }
        );
      case "fr22_violation":
        return NextResponse.json(
          {
            error:
              "Status eksekusi (padam, copot MCB, bongkar) hanya diizinkan pada tahap TUL.",
            code: "EXECUTION_REQUIRES_TUL",
          },
          { status: 422 }
        );
      case "edit_limit_reached":
        return NextResponse.json(
          {
            error: `Batas edit laporan (${result.maxEditsPerDay}x per hari WIB) telah tercapai. Ajukan izin edit tambahan ke Koordinator.`,
            code: "EDIT_LIMIT_REACHED",
            editsToday: result.editsToday,
            maxEditsPerDay: result.maxEditsPerDay,
            wibDate: result.wibDate,
          },
          { status: 429 }
        );
      case "ok":
        return NextResponse.json({
          report: result.report,
          editMeta: result.editMeta,
        });
    }
  } catch (error) {
    console.error("Error saat mengubah laporan mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memperbarui laporan lapangan." },
      { status: 500 }
    );
  }
}
