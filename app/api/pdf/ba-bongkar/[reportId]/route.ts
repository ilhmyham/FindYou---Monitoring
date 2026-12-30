import React from "react";
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  arrears,
  customers,
  reportPhotos,
  reports,
  users,
  type FieldStatus,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { safeMaskEncryptedNik } from "@/lib/customers/queries";
import {
  FIELD_STATUS_META,
  REVIEW_STATUS_META,
  STAGE_META,
} from "@/lib/domain/constants";
import {
  formatCoordinate,
  formatPhonePlain,
  formatRupiah,
} from "@/lib/format";
import {
  buildPdfResponse,
  buildPdfTimestampWib,
  readPrivatePhotoAsDataUri,
  renderPdfDocumentToBuffer,
  type EmbeddedPdfPhoto,
} from "@/lib/pdf/helpers";
import {
  BaBongkarPdfDocument,
  type BaBongkarPdfData,
} from "@/lib/pdf/templates/ba-bongkar-pdf";
import { formatWibCompact, formatWibDateTime } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXECUTION_STATUSES = new Set<FieldStatus>([
  "bongkar",
  "copot_mcb",
  "padam",
]);

function getBaTitleByStatus(status: FieldStatus): string {
  switch (status) {
    case "bongkar":
      return "BERITA ACARA BONGKAR RAMPUNG";
    case "copot_mcb":
      return "BERITA ACARA EKSEKUSI COPOT MCB";
    case "padam":
      return "BERITA ACARA EKSEKUSI PEMADAMAN";
    default:
      return "BERITA ACARA EKSEKUSI LAPANGAN";
  }
}

interface RouteContext {
  params: Promise<{ reportId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { reportId } = await context.params;
  if (!UUID_REGEX.test(reportId)) {
    return NextResponse.json(
      { error: "ID laporan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const officerUser = alias(users, "officer_user");
    const coordinatorUser = alias(users, "coordinator_user");
    const reviewerUser = alias(users, "reviewer_user");

    const [row] = await db
      .select({
        reportId: reports.id,
        reportStage: reports.stage,
        reportStatus: reports.status,
        note: reports.note,
        latitude: reports.latitude,
        longitude: reports.longitude,
        distanceM: reports.distanceM,
        capturedAt: reports.capturedAt,
        receivedAt: reports.receivedAt,
        reviewStatus: reports.reviewStatus,
        reviewedAt: reports.reviewedAt,
        reviewNote: reports.reviewNote,
        submittedNikEncrypted: reports.submittedNikEncrypted,
        submittedPhone1: reports.submittedPhone1,
        submittedPhone2: reports.submittedPhone2,
        officerName: officerUser.name,
        officerUsername: officerUser.username,
        coordinatorName: coordinatorUser.name,
        reviewerName: reviewerUser.name,
        blAwal: arrears.blAwal,
        blAkhir: arrears.blAkhir,
        lbr: arrears.lbr,
        rptag: arrears.rptag,
        rpbk: arrears.rpbk,
        total: arrears.total,
        kategori: arrears.kategori,
        customerId: customers.id,
        idpel: customers.idpel,
        customerName: customers.name,
        address: customers.address,
        gol: customers.gol,
        tarif: customers.tarif,
        daya: customers.daya,
        gardu: customers.gardu,
        kodeBaca: customers.kodeBaca,
        sourceLat: customers.sourceLat,
        sourceLng: customers.sourceLng,
        taggedLat: customers.taggedLat,
        taggedLng: customers.taggedLng,
        nikEncrypted: customers.nikEncrypted,
        phone1: customers.phone1,
        phone2: customers.phone2,
      })
      .from(reports)
      .innerJoin(arrears, eq(reports.arrearsId, arrears.id))
      .innerJoin(customers, eq(arrears.customerId, customers.id))
      .innerJoin(officerUser, eq(reports.officerId, officerUser.id))
      .leftJoin(
        coordinatorUser,
        eq(officerUser.coordinatorId, coordinatorUser.id)
      )
      .leftJoin(reviewerUser, eq(reports.reviewedBy, reviewerUser.id))
      .where(eq(reports.id, reportId))
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { error: "Laporan tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!EXECUTION_STATUSES.has(row.reportStatus)) {
      return NextResponse.json(
        {
          error:
            "Berita Acara Eksekusi / Bongkar hanya tersedia untuk laporan berstatus Padam, Copot MCB, atau Bongkar.",
        },
        { status: 422 }
      );
    }

    const photoRows = await db
      .select({
        slot: reportPhotos.slot,
        filePath: reportPhotos.filePath,
        latitude: reportPhotos.latitude,
        longitude: reportPhotos.longitude,
        capturedAt: reportPhotos.capturedAt,
      })
      .from(reportPhotos)
      .where(eq(reportPhotos.reportId, row.reportId))
      .orderBy(asc(reportPhotos.slot));

    const embeddedPhotos: EmbeddedPdfPhoto[] = await Promise.all(
      photoRows.slice(0, 3).map(async (photo) => {
        const dataUri = await readPrivatePhotoAsDataUri(photo.filePath);
        return {
          slot: photo.slot,
          dataUri,
          capturedAtWib: formatWibCompact(photo.capturedAt),
          coordinateText: formatCoordinate(photo.latitude, photo.longitude),
          fallbackText: "Berkas foto bukti tidak ditemukan di penyimpanan.",
        };
      })
    );

    const blAkhirClean = row.blAkhir.trim();
    const documentNumber = `BA/DEI/${blAkhirClean}/${row.reportId
      .slice(0, 8)
      .toUpperCase()}`;

    const customerCoord =
      row.taggedLat !== null && row.taggedLng !== null
        ? `${formatCoordinate(row.taggedLat, row.taggedLng)} (Live Tagging)`
        : row.sourceLat !== null && row.sourceLng !== null
          ? `${formatCoordinate(row.sourceLat, row.sourceLng)} (Sumber Excel)`
          : "Belum tercatat";

    // NIK selalu tersamar sesuai NFR-03 UU PDP
    const maskedNik = safeMaskEncryptedNik(
      row.nikEncrypted ?? row.submittedNikEncrypted
    );

    const pdfData: BaBongkarPdfData = {
      documentNumber,
      documentTitle: getBaTitleByStatus(row.reportStatus),
      actionTypeLabel: FIELD_STATUS_META[row.reportStatus].label,
      printedAtWib: formatWibDateTime(new Date()),
      printedByName: guard.session.user.name,
      customer: {
        idpel: row.idpel,
        name: row.customerName,
        address: row.address || "—",
        gol: row.gol || "—",
        tarif: row.tarif || "—",
        dayaText:
          row.daya !== null ? `${row.daya.toLocaleString("id-ID")} VA` : "—",
        gardu: row.gardu || "—",
        kodeBaca: row.kodeBaca || "—",
        maskedNik,
        phone1: formatPhonePlain(row.phone1 ?? row.submittedPhone1),
        phone2: formatPhonePlain(row.phone2 ?? row.submittedPhone2),
      },
      arrear: {
        periodRange: `${row.blAwal.trim()}-${blAkhirClean}`,
        lbr: row.lbr,
        rptagText: formatRupiah(row.rptag),
        rpbkText: formatRupiah(row.rpbk),
        totalText: formatRupiah(row.total),
        stageLabel: STAGE_META[row.reportStage].label,
        kategori: row.kategori || "—",
      },
      execution: {
        reportId: row.reportId,
        officerName: row.officerName,
        officerUsername: row.officerUsername,
        coordinatorName: row.coordinatorName || "—",
        capturedAtWib: formatWibDateTime(row.capturedAt),
        receivedAtWib: formatWibDateTime(row.receivedAt),
        reportCoordinateText: formatCoordinate(row.latitude, row.longitude),
        customerCoordinateText: customerCoord,
        distanceText:
          row.distanceM !== null ? `${Math.round(row.distanceM)} m` : "—",
        note: row.note || "—",
        reviewStatusLabel: REVIEW_STATUS_META[row.reviewStatus].label,
        reviewerName: row.reviewerName || "Belum ditinjau",
        reviewedAtWib: row.reviewedAt ? formatWibDateTime(row.reviewedAt) : "—",
        reviewNote: row.reviewNote || "",
      },
      photos: embeddedPhotos,
    };

    const buffer = await renderPdfDocumentToBuffer(
      React.createElement(BaBongkarPdfDocument, { data: pdfData })
    );

    try {
      await writeAuditLog({
        actorId: guard.session.user.id,
        action: "export",
        entity: "pdf_ba_bongkar",
        entityId: row.reportId,
        afterData: {
          format: "pdf",
          documentNumber,
          idpel: row.idpel,
          status: row.reportStatus,
        },
      });
    } catch (auditErr) {
      console.error("[GET /api/pdf/ba-bongkar] Audit log error:", auditErr);
    }

    return buildPdfResponse(
      buffer,
      `ba-${row.reportStatus}-${row.idpel}-${buildPdfTimestampWib()}.pdf`
    );
  } catch (err) {
    console.error("[GET /api/pdf/ba-bongkar]", err);
    return NextResponse.json(
      { error: "Gagal menghasilkan dokumen Berita Acara PDF." },
      { status: 500 }
    );
  }
}
