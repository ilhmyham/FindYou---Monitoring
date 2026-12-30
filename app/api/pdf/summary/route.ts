import React from "react";
import { NextResponse } from "next/server";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import {
  parseDashboardParams,
  queryDashboardData,
} from "@/lib/dashboard/queries";
import {
  buildPdfResponse,
  buildPdfTimestampWib,
  renderPdfDocumentToBuffer,
} from "@/lib/pdf/helpers";
import {
  SummaryReportPdfDocument,
  type SummaryReportPdfData,
} from "@/lib/pdf/templates/summary-report-pdf";
import { formatWibDateTime } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseDashboardParams(searchParams);
    const dashboard = await queryDashboardData(guard.session.user, params);

    const applied = dashboard.filters.applied;
    const scopeLabel =
      guard.session.user.role === "koordinator"
        ? applied.scope === "mine"
          ? "Tim Saya"
          : "Semua Tim (Read-Only)"
        : "Semua Tim";

    const coordinatorFilterLabel =
      applied.coordinatorId === null
        ? "Semua Koordinator"
        : dashboard.filters.coordinators.find(
            (c) => c.id === applied.coordinatorId
          )?.name ?? `Koordinator #${applied.coordinatorId}`;

    const pdfData: SummaryReportPdfData = {
      printedAtWib: formatWibDateTime(new Date()),
      printedByName: guard.session.user.name,
      scopeLabel,
      coordinatorFilterLabel,
      dashboard,
    };

    const buffer = await renderPdfDocumentToBuffer(
      React.createElement(SummaryReportPdfDocument, { data: pdfData })
    );

    try {
      await writeAuditLog({
        actorId: guard.session.user.id,
        action: "export",
        entity: "pdf_summary",
        entityId: `summary-${applied.period}-${Date.now()}`,
        afterData: {
          format: "pdf",
          filters: applied,
          totalPelanggan: dashboard.kpi.totalPelanggan,
        },
      });
    } catch (auditErr) {
      console.error("[GET /api/pdf/summary] Audit log error:", auditErr);
    }

    return buildPdfResponse(
      buffer,
      `rekap-penagihan-pln-${applied.period}-${buildPdfTimestampWib()}.pdf`
    );
  } catch (err) {
    console.error("[GET /api/pdf/summary]", err);
    return NextResponse.json(
      { error: "Gagal menghasilkan dokumen PDF rekap penagihan." },
      { status: 500 }
    );
  }
}
