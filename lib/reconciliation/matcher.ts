import { pool } from "@/db";
import type {
  FieldStatus,
  PaymentMatchStatus,
  ReviewStatus,
  Stage,
} from "@/db/schema";
import { formatRupiah } from "@/lib/format";
import type {
  ReconCandidateArrear,
  ReconPreviewRow,
  ReconPreviewSummary,
} from "@/lib/reconciliation/constants";
import type { ParsedPaymentRow } from "@/lib/reconciliation/parser";
import { formatWibCompact } from "@/lib/time";

interface DbCustomerWithArrears {
  customerId: number;
  idpel: string;
  customerName: string;
  arrears: Array<{
    arrearsId: number;
    blAwal: string;
    blAkhir: string;
    lbr: number;
    total: number;
    stage: Stage;
    paidAt: Date | null;
    officerName: string;
    hasOfficerPaidClaim: boolean;
    latestReportStatus: FieldStatus | null;
    latestReviewStatus: ReviewStatus | null;
  }>;
}

export interface CommitReadyPaymentRow {
  rowNumber: number;
  idpel: string;
  blAkhir: string | null;
  externalRef: string | null;
  dedupeKey: string;
  amount: number;
  paidAtUtc: Date;
  arrearsId: number | null;
  matchStatus: PaymentMatchStatus;
  matchNote: string;
}

export interface MatchPaymentRowsResult {
  rows: ReconPreviewRow[];
  summary: ReconPreviewSummary;
  commitReadyRows: CommitReadyPaymentRow[];
}

function toCandidate(
  a: DbCustomerWithArrears["arrears"][number]
): ReconCandidateArrear {
  return {
    arrearsId: a.arrearsId,
    blAwal: a.blAwal,
    blAkhir: a.blAkhir,
    lbr: a.lbr,
    total: a.total,
    stage: a.stage,
    officerName: a.officerName,
    hasOfficerPaidClaim: a.hasOfficerPaidClaim,
    latestReportStatus: a.latestReportStatus,
    latestReviewStatus: a.latestReviewStatus,
  };
}

/**
 * Cocokkan seluruh baris hasil parsing terhadap tabel payments, customers, dan arrears.
 * Acuan lunas HANYA arrears.paid_at IS NOT NULL (Asumsi #8: klaim petugas 'sudah_bayar'
 * hanya ditampilkan sebagai indikator read-only, tidak otomatis dianggap lunas).
 */
export async function matchParsedPaymentRows(options: {
  parsedRows: ParsedPaymentRow[];
  manualArrearsSelections?: Record<string, number>;
}): Promise<MatchPaymentRowsResult> {
  const { parsedRows, manualArrearsSelections = {} } = options;

  // Kumpulkan dedupeKey & idpel unik dari baris valid secara struktur
  const dedupeKeys = new Set<string>();
  const idpels = new Set<string>();
  for (const row of parsedRows) {
    if (row.errors.length === 0 && row.dedupeKey) {
      dedupeKeys.add(row.dedupeKey);
      idpels.add(row.idpel);
    }
  }

  // 1. Cek dedupe_key yang sudah tersimpan di tabel payments
  const existingPaymentsByKey = new Map<
    string,
    { id: number; approvedAt: Date | null }
  >();
  if (dedupeKeys.size > 0) {
    const existingRes = await pool.query<{
      id: string | number;
      dedupe_key: string;
      approved_at: Date | null;
    }>(
      `SELECT id, dedupe_key, approved_at
       FROM payments
       WHERE dedupe_key = ANY($1::text[])`,
      [Array.from(dedupeKeys)]
    );
    for (const r of existingRes.rows) {
      existingPaymentsByKey.set(r.dedupe_key, {
        id: Number(r.id),
        approvedAt: r.approved_at,
      });
    }
  }

  // 2. Muat pelanggan aktif & seluruh tunggakannya (+ indikator klaim sudah_bayar read-only)
  const customerMap = new Map<string, DbCustomerWithArrears>();
  if (idpels.size > 0) {
    const custRes = await pool.query<{
      customer_id: string | number;
      idpel: string;
      customer_name: string;
      arrears_id: string | number | null;
      bl_awal: string | null;
      bl_akhir: string | null;
      lbr: number | null;
      total: string | number | null;
      stage: Stage | null;
      paid_at: Date | null;
      officer_name: string | null;
      has_officer_paid_claim: boolean | null;
      latest_report_status: FieldStatus | null;
      latest_review_status: ReviewStatus | null;
    }>(
      `SELECT
        c.id AS customer_id,
        c.idpel,
        c.name AS customer_name,
        a.id AS arrears_id,
        a.bl_awal,
        a.bl_akhir,
        a.lbr,
        a.total,
        a.stage,
        a.paid_at,
        u_off.name AS officer_name,
        CASE WHEN a.id IS NULL THEN FALSE
          ELSE EXISTS (
            SELECT 1 FROM reports r_claim
            WHERE r_claim.arrears_id = a.id AND r_claim.status = 'sudah_bayar'
          )
        END AS has_officer_paid_claim,
        lr.status AS latest_report_status,
        lr.review_status AS latest_review_status
       FROM customers c
       LEFT JOIN arrears a ON a.customer_id = c.id
       LEFT JOIN users u_off ON u_off.id = a.officer_id
       LEFT JOIN LATERAL (
         SELECT r.status, r.review_status
         FROM reports r
         WHERE r.arrears_id = a.id
         ORDER BY r.captured_at DESC, r.received_at DESC, r.id DESC
         LIMIT 1
       ) lr ON a.id IS NOT NULL
       WHERE c.deleted_at IS NULL
         AND c.idpel = ANY($1::varchar[])
       ORDER BY c.id ASC, a.bl_akhir DESC, a.id DESC`,
      [Array.from(idpels)]
    );

    for (const r of custRes.rows) {
      let entry = customerMap.get(r.idpel);
      if (!entry) {
        entry = {
          customerId: Number(r.customer_id),
          idpel: r.idpel,
          customerName: r.customer_name,
          arrears: [],
        };
        customerMap.set(r.idpel, entry);
      }
      if (r.arrears_id !== null) {
        entry.arrears.push({
          arrearsId: Number(r.arrears_id),
          blAwal: (r.bl_awal ?? "").trim(),
          blAkhir: (r.bl_akhir ?? "").trim(),
          lbr: Number(r.lbr ?? 1),
          total: Number(r.total ?? 0),
          stage: r.stage ?? "pratul",
          paidAt: r.paid_at,
          officerName: r.officer_name ?? "—",
          hasOfficerPaidClaim: Boolean(r.has_officer_paid_claim),
          latestReportStatus: r.latest_report_status,
          latestReviewStatus: r.latest_review_status,
        });
      }
    }
  }

  const seenInFile = new Map<string, number>();
  const previewRows: ReconPreviewRow[] = [];
  const commitReadyRows: CommitReadyPaymentRow[] = [];

  const summary: ReconPreviewSummary = {
    totalRows: parsedRows.length,
    cocok: 0,
    selisih: 0,
    tidakDitemukan: 0,
    perluPilihPeriode: 0,
    sudahLunas: 0,
    duplikat: 0,
    invalid: 0,
    siapSimpan: 0,
    totalNominalSiapSimpan: 0,
  };

  for (const row of parsedRows) {
    // A. Baris invalid dari parser
    if (row.errors.length > 0 || !row.dedupeKey || row.amount === null || !row.paidAtUtc) {
      summary.invalid++;
      previewRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        amount: row.amount,
        paidAt: row.paidAtUtc ? row.paidAtUtc.toISOString() : null,
        externalRef: row.externalRef,
        blAkhir: row.blAkhir,
        dedupeKey: row.dedupeKey,
        status: "invalid",
        customerId: null,
        customerName: null,
        arrearsId: null,
        matchedBlAkhir: null,
        expectedAmount: null,
        diffAmount: null,
        existingPaidAt: null,
        hasOfficerPaidClaim: false,
        latestReportStatus: null,
        latestReviewStatus: null,
        candidateArrears: [],
        reason: row.errors.join(" "),
        errors: row.errors,
      });
      continue;
    }

    // B. Cek duplikat terhadap DB payments (idempotensi re-upload)
    const existingDbPayment = existingPaymentsByKey.get(row.dedupeKey);
    if (existingDbPayment) {
      summary.duplikat++;
      const cust = customerMap.get(row.idpel);
      previewRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        amount: row.amount,
        paidAt: row.paidAtUtc.toISOString(),
        externalRef: row.externalRef,
        blAkhir: row.blAkhir,
        dedupeKey: row.dedupeKey,
        status: "duplikat",
        customerId: cust?.customerId ?? null,
        customerName: cust?.customerName ?? null,
        arrearsId: null,
        matchedBlAkhir: null,
        expectedAmount: null,
        diffAmount: null,
        existingPaidAt: null,
        hasOfficerPaidClaim: false,
        latestReportStatus: null,
        latestReviewStatus: null,
        candidateArrears: [],
        reason: existingDbPayment.approvedAt
          ? `Sudah tersimpan & disetujui sebelumnya (Payment #${existingDbPayment.id}, ${formatWibCompact(existingDbPayment.approvedAt)}).`
          : `Sudah tersimpan di daftar rekonsiliasi (Payment #${existingDbPayment.id}, menunggu persetujuan).`,
        errors: [],
      });
      continue;
    }

    // C. Cek duplikat di dalam file yang sama
    const firstSeenRow = seenInFile.get(row.dedupeKey);
    if (firstSeenRow !== undefined) {
      summary.duplikat++;
      const cust = customerMap.get(row.idpel);
      previewRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        amount: row.amount,
        paidAt: row.paidAtUtc.toISOString(),
        externalRef: row.externalRef,
        blAkhir: row.blAkhir,
        dedupeKey: row.dedupeKey,
        status: "duplikat",
        customerId: cust?.customerId ?? null,
        customerName: cust?.customerName ?? null,
        arrearsId: null,
        matchedBlAkhir: null,
        expectedAmount: null,
        diffAmount: null,
        existingPaidAt: null,
        hasOfficerPaidClaim: false,
        latestReportStatus: null,
        latestReviewStatus: null,
        candidateArrears: [],
        reason: `Duplikat dari baris ke-${firstSeenRow} dalam file yang sama (kunci dedupe identik).`,
        errors: [],
      });
      continue;
    }
    seenInFile.set(row.dedupeKey, row.rowNumber);

    // D. Cocokkan terhadap customers & arrears
    const customer = customerMap.get(row.idpel);
    if (!customer || customer.arrears.length === 0) {
      summary.tidakDitemukan++;
      summary.siapSimpan++;
      summary.totalNominalSiapSimpan += row.amount;

      const reason = !customer
        ? "IDPEL tidak ditemukan pada data pelanggan aktif."
        : "Pelanggan ditemukan tetapi tidak memiliki catatan tunggakan.";

      previewRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        amount: row.amount,
        paidAt: row.paidAtUtc.toISOString(),
        externalRef: row.externalRef,
        blAkhir: row.blAkhir,
        dedupeKey: row.dedupeKey,
        status: "tidak_ditemukan",
        customerId: customer?.customerId ?? null,
        customerName: customer?.customerName ?? null,
        arrearsId: null,
        matchedBlAkhir: null,
        expectedAmount: null,
        diffAmount: null,
        existingPaidAt: null,
        hasOfficerPaidClaim: false,
        latestReportStatus: null,
        latestReviewStatus: null,
        candidateArrears: [],
        reason,
        errors: [],
      });

      commitReadyRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        blAkhir: row.blAkhir,
        externalRef: row.externalRef,
        dedupeKey: row.dedupeKey,
        amount: row.amount,
        paidAtUtc: row.paidAtUtc,
        arrearsId: null,
        matchStatus: "tidak_ditemukan",
        matchNote: reason,
      });
      continue;
    }

    const unpaidArrears = customer.arrears.filter((a) => a.paidAt === null);
    const paidArrears = customer.arrears.filter((a) => a.paidAt !== null);

    // Jika file menyebut BL Akhir yang secara eksplisit sudah lunas -> sudah_lunas
    if (row.blAkhir) {
      const exactPaidByPeriod = paidArrears.find(
        (a) => a.blAkhir === row.blAkhir
      );
      if (exactPaidByPeriod) {
        summary.sudahLunas++;
        previewRows.push({
          rowNumber: row.rowNumber,
          idpel: row.idpel,
          amount: row.amount,
          paidAt: row.paidAtUtc.toISOString(),
          externalRef: row.externalRef,
          blAkhir: row.blAkhir,
          dedupeKey: row.dedupeKey,
          status: "sudah_lunas",
          customerId: customer.customerId,
          customerName: customer.customerName,
          arrearsId: exactPaidByPeriod.arrearsId,
          matchedBlAkhir: exactPaidByPeriod.blAkhir,
          expectedAmount: exactPaidByPeriod.total,
          diffAmount: row.amount - exactPaidByPeriod.total,
          existingPaidAt: exactPaidByPeriod.paidAt
            ? exactPaidByPeriod.paidAt.toISOString()
            : null,
          hasOfficerPaidClaim: exactPaidByPeriod.hasOfficerPaidClaim,
          latestReportStatus: exactPaidByPeriod.latestReportStatus,
          latestReviewStatus: exactPaidByPeriod.latestReviewStatus,
          candidateArrears: [],
          reason: `Tunggakan periode ${exactPaidByPeriod.blAkhir} sudah tercatat lunas (${formatWibCompact(exactPaidByPeriod.paidAt)}).`,
          errors: [],
        });
        continue;
      }
    }

    // Jika seluruh tunggakan pelanggan sudah paid_at IS NOT NULL -> sudah_lunas
    if (unpaidArrears.length === 0) {
      summary.sudahLunas++;
      const latestPaid = paidArrears[0];
      previewRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        amount: row.amount,
        paidAt: row.paidAtUtc.toISOString(),
        externalRef: row.externalRef,
        blAkhir: row.blAkhir,
        dedupeKey: row.dedupeKey,
        status: "sudah_lunas",
        customerId: customer.customerId,
        customerName: customer.customerName,
        arrearsId: latestPaid?.arrearsId ?? null,
        matchedBlAkhir: latestPaid?.blAkhir ?? null,
        expectedAmount: latestPaid?.total ?? null,
        diffAmount:
          latestPaid !== undefined ? row.amount - latestPaid.total : null,
        existingPaidAt: latestPaid?.paidAt
          ? latestPaid.paidAt.toISOString()
          : null,
        hasOfficerPaidClaim: latestPaid?.hasOfficerPaidClaim ?? false,
        latestReportStatus: latestPaid?.latestReportStatus ?? null,
        latestReviewStatus: latestPaid?.latestReviewStatus ?? null,
        candidateArrears: [],
        reason: `Seluruh tunggakan pelanggan ini sudah berstatus lunas (terakhir ${formatWibCompact(latestPaid?.paidAt)}).`,
        errors: [],
      });
      continue;
    }

    // Pilih target arrear belum lunas
    let target: DbCustomerWithArrears["arrears"][number] | null = null;
    let selectionHint = "";

    const manualSelectedId = manualArrearsSelections[row.dedupeKey];
    if (manualSelectedId !== undefined) {
      const manualTarget = unpaidArrears.find(
        (a) => a.arrearsId === manualSelectedId
      );
      if (manualTarget) {
        target = manualTarget;
        selectionHint = `Periode ${manualTarget.blAkhir} dipilih manual.`;
      }
    }

    if (!target) {
      if (unpaidArrears.length === 1) {
        target = unpaidArrears[0];
      } else {
        // Multi-periode belum lunas: 1) cocokkan ke BL Akhir, 2) cocokkan nominal tepat
        if (row.blAkhir) {
          const byPeriod = unpaidArrears.find((a) => a.blAkhir === row.blAkhir);
          if (byPeriod) {
            target = byPeriod;
            selectionHint = `Cocok periode BL Akhir ${byPeriod.blAkhir}.`;
          }
        }

        if (!target) {
          const exactAmountMatches = unpaidArrears.filter(
            (a) => a.total === row.amount
          );
          if (exactAmountMatches.length === 1) {
            target = exactAmountMatches[0];
            selectionHint = `Dipilih otomatis ke periode ${target.blAkhir} berdasarkan nominal tepat.`;
          }
        }
      }
    }

    // Masih ambigu (multi-periode tanpa kecocokan tunggal) -> perlu_pilih_periode
    if (!target) {
      summary.perluPilihPeriode++;
      summary.siapSimpan++;
      summary.totalNominalSiapSimpan += row.amount;

      const reason = `Pelanggan memiliki ${unpaidArrears.length} periode tunggakan belum lunas. Pilih periode target sebelum menyetujui.`;
      const anyClaim = unpaidArrears.some((a) => a.hasOfficerPaidClaim);

      previewRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        amount: row.amount,
        paidAt: row.paidAtUtc.toISOString(),
        externalRef: row.externalRef,
        blAkhir: row.blAkhir,
        dedupeKey: row.dedupeKey,
        status: "perlu_pilih_periode",
        customerId: customer.customerId,
        customerName: customer.customerName,
        arrearsId: null,
        matchedBlAkhir: null,
        expectedAmount: null,
        diffAmount: null,
        existingPaidAt: null,
        hasOfficerPaidClaim: anyClaim,
        latestReportStatus: unpaidArrears[0]?.latestReportStatus ?? null,
        latestReviewStatus: unpaidArrears[0]?.latestReviewStatus ?? null,
        candidateArrears: unpaidArrears.map(toCandidate),
        reason,
        errors: [],
      });

      commitReadyRows.push({
        rowNumber: row.rowNumber,
        idpel: row.idpel,
        blAkhir: row.blAkhir,
        externalRef: row.externalRef,
        dedupeKey: row.dedupeKey,
        amount: row.amount,
        paidAtUtc: row.paidAtUtc,
        arrearsId: null,
        matchStatus: "perlu_pilih_periode",
        matchNote: reason,
      });
      continue;
    }

    // Bandingkan nominal bayar terhadap arrears.total
    const diff = row.amount - target.total;
    const matchStatus: PaymentMatchStatus = diff === 0 ? "cocok" : "selisih";

    if (matchStatus === "cocok") {
      summary.cocok++;
    } else {
      summary.selisih++;
    }
    summary.siapSimpan++;
    summary.totalNominalSiapSimpan += row.amount;

    const reason =
      matchStatus === "cocok"
        ? selectionHint
          ? `Nominal cocok dengan tagihan periode ${target.blAkhir}. ${selectionHint}`
          : `Nominal cocok dengan tagihan periode ${target.blAkhir} (${formatRupiah(target.total)}).`
        : `Selisih ${diff > 0 ? "+" : ""}${formatRupiah(diff)} terhadap tagihan periode ${target.blAkhir} (${formatRupiah(target.total)}).${selectionHint ? ` ${selectionHint}` : ""}`;

    previewRows.push({
      rowNumber: row.rowNumber,
      idpel: row.idpel,
      amount: row.amount,
      paidAt: row.paidAtUtc.toISOString(),
      externalRef: row.externalRef,
      blAkhir: row.blAkhir,
      dedupeKey: row.dedupeKey,
      status: matchStatus,
      customerId: customer.customerId,
      customerName: customer.customerName,
      arrearsId: target.arrearsId,
      matchedBlAkhir: target.blAkhir,
      expectedAmount: target.total,
      diffAmount: diff,
      existingPaidAt: null,
      hasOfficerPaidClaim: target.hasOfficerPaidClaim,
      latestReportStatus: target.latestReportStatus,
      latestReviewStatus: target.latestReviewStatus,
      candidateArrears:
        unpaidArrears.length > 1 ? unpaidArrears.map(toCandidate) : [],
      reason,
      errors: [],
    });

    commitReadyRows.push({
      rowNumber: row.rowNumber,
      idpel: row.idpel,
      blAkhir: row.blAkhir ?? target.blAkhir,
      externalRef: row.externalRef,
      dedupeKey: row.dedupeKey,
      amount: row.amount,
      paidAtUtc: row.paidAtUtc,
      arrearsId: target.arrearsId,
      matchStatus,
      matchNote: reason,
    });
  }

  return {
    rows: previewRows,
    summary,
    commitReadyRows,
  };
}
