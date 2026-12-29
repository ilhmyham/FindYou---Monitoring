import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  arrears,
  customers,
  editRequests,
  reportEdits,
  reportPhotos,
  reports,
} from "@/db/schema";
import { requireMobileSession } from "@/lib/auth/guards";
import { safeMaskEncryptedNik } from "@/lib/customers/queries";
import { resolveCustomerCoordinate } from "@/lib/mobile/geo";
import { getMobileThresholds } from "@/lib/mobile/settings";
import { getWibDateString, getWibDayBoundsUtc } from "@/lib/time";

export async function GET(request: Request) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officerId = guard.session.user.id;

  try {
    const [thresholds, rows] = await Promise.all([
      getMobileThresholds(),
      db
        .select({
          arrearsId: arrears.id,
          customerId: customers.id,
          idpel: customers.idpel,
          customerName: customers.name,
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
          taggedAt: customers.taggedAt,
          nikEncrypted: customers.nikEncrypted,
          phone1: customers.phone1,
          phone2: customers.phone2,
          blAwal: arrears.blAwal,
          blAkhir: arrears.blAkhir,
          lbr: arrears.lbr,
          rptag: arrears.rptag,
          rpbk: arrears.rpbk,
          total: arrears.total,
          cluster2: arrears.cluster2,
          cluster3: arrears.cluster3,
          kategori: arrears.kategori,
          stage: arrears.stage,
          firstInputAt: arrears.firstInputAt,
          paidAt: arrears.paidAt,
        })
        .from(arrears)
        .innerJoin(customers, eq(arrears.customerId, customers.id))
        .where(and(eq(arrears.officerId, officerId), isNull(customers.deletedAt)))
        .orderBy(desc(arrears.blAkhir), desc(arrears.total), arrears.id),
    ]);

    const arrearsIds = rows.map((r) => r.arrearsId);

    // Ambil laporan terakhir per arrears milik petugas ini
    const allOfficerReports =
      arrearsIds.length > 0
        ? await db
            .select({
              id: reports.id,
              arrearsId: reports.arrearsId,
              stage: reports.stage,
              status: reports.status,
              note: reports.note,
              latitude: reports.latitude,
              longitude: reports.longitude,
              distanceM: reports.distanceM,
              capturedAt: reports.capturedAt,
              receivedAt: reports.receivedAt,
              reviewStatus: reports.reviewStatus,
              reviewNote: reports.reviewNote,
              submittedPhone1: reports.submittedPhone1,
              submittedPhone2: reports.submittedPhone2,
              submittedNikEncrypted: reports.submittedNikEncrypted,
            })
            .from(reports)
            .where(
              and(
                inArray(reports.arrearsId, arrearsIds),
                eq(reports.officerId, officerId)
              )
            )
            .orderBy(desc(reports.capturedAt), desc(reports.receivedAt))
        : [];

    const latestReportByArrears = new Map<
      number,
      (typeof allOfficerReports)[number]
    >();
    for (const rep of allOfficerReports) {
      if (!latestReportByArrears.has(rep.arrearsId)) {
        latestReportByArrears.set(rep.arrearsId, rep);
      }
    }

    const latestReportIds = Array.from(latestReportByArrears.values()).map(
      (r) => r.id
    );

    const { wibDate, startUtc, endUtc } = getWibDayBoundsUtc(
      getWibDateString()
    );

    const [editCountsRows, requestRows, photoCountsRows] =
      latestReportIds.length > 0
        ? await Promise.all([
            db
              .select({
                reportId: reportEdits.reportId,
                count: sql<number>`count(*)::int`,
              })
              .from(reportEdits)
              .where(
                and(
                  inArray(reportEdits.reportId, latestReportIds),
                  isNull(reportEdits.requestId),
                  gte(reportEdits.editedAt, startUtc),
                  lte(reportEdits.editedAt, endUtc)
                )
              )
              .groupBy(reportEdits.reportId),
            db
              .select({
                reportId: editRequests.reportId,
                status: editRequests.status,
              })
              .from(editRequests)
              .where(
                and(
                  inArray(editRequests.reportId, latestReportIds),
                  eq(editRequests.requestedBy, officerId),
                  inArray(editRequests.status, ["menunggu", "disetujui"])
                )
              ),
            db
              .select({
                reportId: reportPhotos.reportId,
                count: sql<number>`count(*)::int`,
              })
              .from(reportPhotos)
              .where(inArray(reportPhotos.reportId, latestReportIds))
              .groupBy(reportPhotos.reportId),
          ])
        : [[], [], []];

    const editsTodayByReport = new Map<string, number>(
      editCountsRows.map((r) => [r.reportId, Number(r.count)])
    );
    const photoCountByReport = new Map<string, number>(
      photoCountsRows.map((r) => [r.reportId, Number(r.count)])
    );
    const approvedReqReports = new Set<string>();
    const pendingReqReports = new Set<string>();
    for (const req of requestRows) {
      if (req.status === "disetujui") approvedReqReports.add(req.reportId);
      if (req.status === "menunggu") pendingReqReports.add(req.reportId);
    }

    let totalSaldo = 0;
    let jumlahSudahDilaporkan = 0;

    const items = rows.map((row) => {
      totalSaldo += Number(row.total);
      const latest = latestReportByArrears.get(row.arrearsId) ?? null;
      if (latest) jumlahSudahDilaporkan += 1;

      const coordinate = resolveCustomerCoordinate({
        taggedLat: row.taggedLat,
        taggedLng: row.taggedLng,
        taggedAt: row.taggedAt,
        sourceLat: row.sourceLat,
        sourceLng: row.sourceLng,
      });

      const editsToday = latest ? (editsTodayByReport.get(latest.id) ?? 0) : 0;
      const remainingEditsToday = Math.max(
        0,
        thresholds.maxEditsPerDay - editsToday
      );

      return {
        arrearsId: row.arrearsId,
        customerId: row.customerId,
        idpel: row.idpel,
        customerName: row.customerName,
        address: row.address,
        gol: row.gol,
        tarif: row.tarif,
        daya: row.daya,
        noRbm: row.noRbm,
        gardu: row.gardu,
        kodeBaca: row.kodeBaca,
        hariBaca: row.hariBaca,
        blAwal: row.blAwal.trim(),
        blAkhir: row.blAkhir.trim(),
        lbr: row.lbr,
        rptag: Number(row.rptag),
        rpbk: Number(row.rpbk),
        total: Number(row.total),
        cluster2: row.cluster2,
        cluster3: row.cluster3,
        kategori: row.kategori,
        stage: row.stage,
        firstInputAt: row.firstInputAt ? row.firstInputAt.toISOString() : null,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        coordinate,
        sourceLat: row.sourceLat,
        sourceLng: row.sourceLng,
        taggedLat: row.taggedLat,
        taggedLng: row.taggedLng,
        taggedAt: row.taggedAt ? row.taggedAt.toISOString() : null,
        hasNik: Boolean(row.nikEncrypted),
        maskedNik: safeMaskEncryptedNik(row.nikEncrypted),
        phone1: row.phone1,
        phone2: row.phone2,
        latestReport: latest
          ? {
              id: latest.id,
              stage: latest.stage,
              status: latest.status,
              reviewStatus: latest.reviewStatus,
              reviewNote: latest.reviewNote,
              note: latest.note,
              latitude: latest.latitude,
              longitude: latest.longitude,
              distanceM: latest.distanceM,
              capturedAt: latest.capturedAt.toISOString(),
              receivedAt: latest.receivedAt.toISOString(),
              hasSubmittedNik: Boolean(latest.submittedNikEncrypted),
              submittedMaskedNik: safeMaskEncryptedNik(
                latest.submittedNikEncrypted
              ),
              submittedPhone1: latest.submittedPhone1,
              submittedPhone2: latest.submittedPhone2,
              photoCount: photoCountByReport.get(latest.id) ?? 0,
              editsToday,
              remainingEditsToday,
              maxEditsPerDay: thresholds.maxEditsPerDay,
              hasApprovedEditRequest: approvedReqReports.has(latest.id),
              hasPendingEditRequest: pendingReqReports.has(latest.id),
            }
          : null,
      };
    });

    return NextResponse.json({
      totalSaldo,
      jumlahPelanggan: items.length,
      jumlahSudahDilaporkan,
      items,
      meta: {
        wibDate,
        maxEditsPerDay: thresholds.maxEditsPerDay,
        fetchedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Error saat mengambil daftar tunggakan mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat data tunggakan petugas." },
      { status: 500 }
    );
  }
}
