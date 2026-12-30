import React from "react";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  arrears,
  customers,
  reportPhotos,
  reports,
  users,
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
  CustomerDetailPdfDocument,
  type CustomerDetailPdfData,
} from "@/lib/pdf/templates/customer-detail-pdf";
import { formatWibCompact, formatWibDateTime } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const customerId = Number(id);
  if (!Number.isInteger(customerId) || customerId <= 0) {
    return NextResponse.json(
      { error: "ID pelanggan tidak valid." },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const arrearsIdParam = searchParams.get("arrearsId")?.trim();
  const filterArrearsId =
    arrearsIdParam && /^\d+$/.test(arrearsIdParam)
      ? Number(arrearsIdParam)
      : null;

  try {
    const [customer] = await db
      .select({
        id: customers.id,
        idpel: customers.idpel,
        name: customers.name,
        address: customers.address,
        gol: customers.gol,
        tarif: customers.tarif,
        daya: customers.daya,
        noRbm: customers.noRbm,
        gardu: customers.gardu,
        kodeBaca: customers.kodeBaca,
        hariBaca: customers.hariBaca,
        sourceLat: customers.sourceLat,
        sourceLng: customers.sourceLng,
        taggedLat: customers.taggedLat,
        taggedLng: customers.taggedLng,
        nikEncrypted: customers.nikEncrypted,
        phone1: customers.phone1,
        phone2: customers.phone2,
      })
      .from(customers)
      .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)))
      .limit(1);

    if (!customer) {
      return NextResponse.json(
        { error: "Pelanggan tidak ditemukan." },
        { status: 404 }
      );
    }

    const officerUser = alias(users, "officer_user");
    const coordinatorUser = alias(users, "coordinator_user");

    const arrearsConditions = [eq(arrears.customerId, customer.id)];
    if (filterArrearsId !== null) {
      arrearsConditions.push(eq(arrears.id, filterArrearsId));
    }

    const arrearsRows = await db
      .select({
        id: arrears.id,
        blAwal: arrears.blAwal,
        blAkhir: arrears.blAkhir,
        lbr: arrears.lbr,
        rptag: arrears.rptag,
        rpbk: arrears.rpbk,
        total: arrears.total,
        kategori: arrears.kategori,
        stage: arrears.stage,
        firstInputAt: arrears.firstInputAt,
        paidAt: arrears.paidAt,
        officerName: officerUser.name,
        coordinatorName: coordinatorUser.name,
      })
      .from(arrears)
      .innerJoin(officerUser, eq(arrears.officerId, officerUser.id))
      .leftJoin(
        coordinatorUser,
        eq(officerUser.coordinatorId, coordinatorUser.id)
      )
      .where(and(...arrearsConditions))
      .orderBy(desc(arrears.blAkhir), desc(arrears.id));

    const arrearsIds = arrearsRows.map((a) => a.id);

    const reporterUser = alias(users, "reporter_user");
    const reviewerUser = alias(users, "reviewer_user");

    const reportRows =
      arrearsIds.length > 0
        ? await db
            .select({
              id: reports.id,
              arrearsId: reports.arrearsId,
              officerName: reporterUser.name,
              stage: reports.stage,
              status: reports.status,
              note: reports.note,
              latitude: reports.latitude,
              longitude: reports.longitude,
              distanceM: reports.distanceM,
              capturedAt: reports.capturedAt,
              reviewStatus: reports.reviewStatus,
              reviewerName: reviewerUser.name,
              reviewedAt: reports.reviewedAt,
              reviewNote: reports.reviewNote,
            })
            .from(reports)
            .innerJoin(reporterUser, eq(reports.officerId, reporterUser.id))
            .leftJoin(reviewerUser, eq(reports.reviewedBy, reviewerUser.id))
            .where(inArray(reports.arrearsId, arrearsIds))
            .orderBy(desc(reports.capturedAt), desc(reports.receivedAt))
            .limit(10)
        : [];

    const reportIds = reportRows.map((r) => r.id);
    const photoRows =
      reportIds.length > 0
        ? await db
            .select({
              reportId: reportPhotos.reportId,
              slot: reportPhotos.slot,
              filePath: reportPhotos.filePath,
              latitude: reportPhotos.latitude,
              longitude: reportPhotos.longitude,
              capturedAt: reportPhotos.capturedAt,
            })
            .from(reportPhotos)
            .where(inArray(reportPhotos.reportId, reportIds))
            .orderBy(asc(reportPhotos.slot))
        : [];

    // Ambil maks 3 foto dari laporan terbaru yang memiliki foto
    const latestReportWithPhotos = reportRows.find((r) =>
      photoRows.some((p) => p.reportId === r.id)
    );
    const selectedPhotos = latestReportWithPhotos
      ? photoRows
          .filter((p) => p.reportId === latestReportWithPhotos.id)
          .slice(0, 3)
      : [];

    const embeddedPhotos: EmbeddedPdfPhoto[] = await Promise.all(
      selectedPhotos.map(async (photo) => {
        const dataUri = await readPrivatePhotoAsDataUri(photo.filePath);
        return {
          slot: photo.slot,
          dataUri,
          capturedAtWib: formatWibCompact(photo.capturedAt),
          coordinateText: formatCoordinate(photo.latitude, photo.longitude),
          fallbackText: "Berkas foto tidak tersedia di penyimpanan server.",
        };
      })
    );

    const activeCoord =
      customer.taggedLat !== null && customer.taggedLng !== null
        ? `${formatCoordinate(customer.taggedLat, customer.taggedLng)} (Live Tagging)`
        : customer.sourceLat !== null && customer.sourceLng !== null
          ? `${formatCoordinate(customer.sourceLat, customer.sourceLng)} (Sumber Excel)`
          : "Belum ada koordinat";

    const pdfData: CustomerDetailPdfData = {
      printedAtWib: formatWibDateTime(new Date()),
      printedByName: guard.session.user.name,
      customer: {
        idpel: customer.idpel,
        name: customer.name,
        address: customer.address || "—",
        gol: customer.gol || "—",
        tarif: customer.tarif || "—",
        dayaText:
          customer.daya !== null
            ? `${customer.daya.toLocaleString("id-ID")} VA`
            : "—",
        noRbm: customer.noRbm || "—",
        gardu: customer.gardu || "—",
        kodeBaca: customer.kodeBaca || "—",
        hariBaca: customer.hariBaca || "—",
        // NIK selalu tersamar sesuai NFR-03 UU PDP
        maskedNik: safeMaskEncryptedNik(customer.nikEncrypted),
        phone1: formatPhonePlain(customer.phone1),
        phone2: formatPhonePlain(customer.phone2),
        activeCoordinateText: activeCoord,
        sourceCoordinateText: formatCoordinate(
          customer.sourceLat,
          customer.sourceLng
        ),
        taggedCoordinateText: formatCoordinate(
          customer.taggedLat,
          customer.taggedLng
        ),
      },
      arrears: arrearsRows.map((a) => ({
        periodRange: `${a.blAwal.trim()}-${a.blAkhir.trim()}`,
        lbr: a.lbr,
        rptagText: formatRupiah(a.rptag),
        rpbkText: formatRupiah(a.rpbk),
        totalText: formatRupiah(a.total),
        stageLabel: STAGE_META[a.stage].label,
        kategori: a.kategori || "—",
        officerName: a.officerName,
        coordinatorName: a.coordinatorName || "—",
        firstInputWib: formatWibCompact(a.firstInputAt),
        paidStatusText: a.paidAt
          ? `Lunas (${formatWibCompact(a.paidAt)})`
          : "Belum Lunas",
      })),
      reports: reportRows.map((r) => ({
        capturedAtWib: formatWibDateTime(r.capturedAt),
        officerName: r.officerName,
        stageLabel: STAGE_META[r.stage].label,
        fieldStatusLabel: FIELD_STATUS_META[r.status].label,
        reviewStatusLabel: REVIEW_STATUS_META[r.reviewStatus].label,
        coordinateText: formatCoordinate(r.latitude, r.longitude),
        distanceText:
          r.distanceM !== null ? `${Math.round(r.distanceM)} m` : "—",
        note: r.note || "",
        reviewSummary: r.reviewerName
          ? `${REVIEW_STATUS_META[r.reviewStatus].label} oleh ${r.reviewerName} (${formatWibCompact(r.reviewedAt)})${r.reviewNote ? ` — ${r.reviewNote}` : ""}`
          : "",
      })),
      photos: embeddedPhotos,
    };

    const buffer = await renderPdfDocumentToBuffer(
      React.createElement(CustomerDetailPdfDocument, { data: pdfData })
    );

    try {
      await writeAuditLog({
        actorId: guard.session.user.id,
        action: "export",
        entity: "pdf_customer",
        entityId: String(customer.id),
        afterData: {
          format: "pdf",
          idpel: customer.idpel,
          arrearsId: filterArrearsId,
        },
      });
    } catch (auditErr) {
      console.error("[GET /api/pdf/customer] Audit log error:", auditErr);
    }

    return buildPdfResponse(
      buffer,
      `detail-pelanggan-${customer.idpel}-${buildPdfTimestampWib()}.pdf`
    );
  } catch (err) {
    console.error("[GET /api/pdf/customer]", err);
    return NextResponse.json(
      { error: "Gagal menghasilkan dokumen PDF detail pelanggan." },
      { status: 500 }
    );
  }
}
