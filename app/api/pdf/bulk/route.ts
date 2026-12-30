import React from "react";
import { NextResponse } from "next/server";
import { pool } from "@/db";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { STAGE_META } from "@/lib/domain/constants";
import { formatRupiah } from "@/lib/format";
import {
  buildPdfResponse,
  buildPdfTimestampWib,
  BULK_PDF_MAX_LIMIT,
  renderPdfDocumentToBuffer,
} from "@/lib/pdf/helpers";
import {
  BulkCustomersPdfDocument,
  type BulkCustomersPdfData,
} from "@/lib/pdf/templates/bulk-customers-pdf";
import {
  buildQaWhereClause,
  mapRawQaRow,
  parseQaParams,
  QA_LATERAL_REPORT_SQL,
  QA_SELECT_COLUMNS_SQL,
} from "@/lib/qa/queries";
import { formatWibCompact, formatWibDateTime } from "@/lib/time";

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
    const params = parseQaParams(searchParams);

    // Dukung parameter `paid` dari halaman /pelanggan bila `status` tidak diisi
    const paidParam = searchParams.get("paid")?.trim();
    if (!params.status && (paidParam === "paid" || paidParam === "lunas")) {
      params.status = "paid";
    }

    // Untuk /pelanggan, jika coordinatorId tidak diset oleh koordinator, hormati scope jika dikirim
    const rawLimitParam = searchParams.get("limit")?.trim();
    let maxAllowed = BULK_PDF_MAX_LIMIT;
    if (rawLimitParam) {
      const parsed = Number(rawLimitParam);
      if (Number.isInteger(parsed) && parsed > 0) {
        maxAllowed = Math.min(BULK_PDF_MAX_LIMIT, parsed);
      }
    }

    const built = buildQaWhereClause(guard.session.user, params);

    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM arrears a
      INNER JOIN customers c ON c.id = a.customer_id
      INNER JOIN users u_off ON u_off.id = a.officer_id
      ${built.needsReportJoin ? QA_LATERAL_REPORT_SQL : ""}
      WHERE ${built.whereSql}
    `;

    const countRes = await pool.query<{ total: number }>(countSql, built.values);
    const totalFiltered = Number(countRes.rows[0]?.total ?? 0);

    if (totalFiltered === 0) {
      return NextResponse.json(
        {
          error:
            "Tidak ada data pelanggan yang cocok dengan filter untuk dicetak ke PDF.",
          totalFiltered: 0,
        },
        { status: 404 }
      );
    }

    if (totalFiltered > maxAllowed) {
      return NextResponse.json(
        {
          error: `Hasil filter memuat ${totalFiltered.toLocaleString("id-ID")} pelanggan, melebihi batas aman maksimal ${maxAllowed} pelanggan per berkas PDF. Silakan persempit filter (mis. Kode Baca, Petugas, atau First Input) atau gunakan fitur Ekspor Excel (.xlsx).`,
          totalFiltered,
          maxLimit: maxAllowed,
        },
        { status: 422 }
      );
    }

    const dataSql = `
      SELECT ${QA_SELECT_COLUMNS_SQL}
      FROM arrears a
      INNER JOIN customers c ON c.id = a.customer_id
      INNER JOIN users u_off ON u_off.id = a.officer_id
      LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
      ${QA_LATERAL_REPORT_SQL}
      WHERE ${built.whereSql}
      ORDER BY a.total DESC, a.id ASC
      LIMIT $${built.values.length + 1}
    `;

    const dataRes = await pool.query(dataSql, [...built.values, maxAllowed]);
    const rows = dataRes.rows.map((r) => mapRawQaRow(r));

    const totalRupiah = rows.reduce((acc, r) => acc + r.total, 0);

    const filterParts: string[] = [];
    for (const [k, v] of Object.entries(built.appliedSummary)) {
      if (v !== null && v !== undefined && v !== "") {
        filterParts.push(`${k}=${v}`);
      }
    }

    const pdfData: BulkCustomersPdfData = {
      printedAtWib: formatWibDateTime(new Date()),
      printedByName: guard.session.user.name,
      filterSummaryText:
        filterParts.length > 0 ? filterParts.join(", ") : "Semua data aktif",
      totalCount: rows.length,
      totalRupiahText: formatRupiah(totalRupiah),
      rows: rows.map((row, idx) => ({
        no: idx + 1,
        idpel: row.idpel,
        customerName: row.namaPelanggan,
        address: row.alamat || "—",
        kodeBaca: row.kodeBaca || "—",
        periodRange: `${row.blAwal}-${row.blAkhir}`,
        lbr: row.lbr,
        totalText: formatRupiah(row.total),
        stageLabel: STAGE_META[row.stage].label,
        officerName: row.petugas,
        coordinatorName: row.kodir || "—",
        firstInputWib: row.firstInputAt
          ? formatWibCompact(row.firstInputAt)
          : "Belum input",
        statusText: row.status,
      })),
    };

    const buffer = await renderPdfDocumentToBuffer(
      React.createElement(BulkCustomersPdfDocument, { data: pdfData })
    );

    try {
      await writeAuditLog({
        actorId: guard.session.user.id,
        action: "export",
        entity: "pdf_bulk",
        entityId: `bulk-${Date.now()}`,
        afterData: {
          format: "pdf",
          rowCount: rows.length,
          filters: built.appliedSummary,
        },
      });
    } catch (auditErr) {
      console.error("[GET /api/pdf/bulk] Audit log error:", auditErr);
    }

    return buildPdfResponse(
      buffer,
      `cetak-massal-pln-${buildPdfTimestampWib()}.pdf`
    );
  } catch (err) {
    console.error("[GET /api/pdf/bulk]", err);
    return NextResponse.json(
      { error: "Gagal menghasilkan dokumen PDF massal." },
      { status: 500 }
    );
  }
}
