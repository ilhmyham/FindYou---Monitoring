import { pool } from "@/db";
import type {
  FieldStatus,
  PaymentMatchStatus,
  ReviewStatus,
  Stage,
} from "@/db/schema";
import {
  RECON_PAGE_SIZES,
  type ReconCandidateArrear,
  type ReconListSummary,
  type ReconPaymentItem,
} from "@/lib/reconciliation/constants";
import { getWibDayBoundsUtc } from "@/lib/time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MATCH_STATUS_SET = new Set<string>([
  "cocok",
  "selisih",
  "tidak_ditemukan",
  "perlu_pilih_periode",
]);

export interface ReconListQueryParams {
  q?: string | null;
  approvalStatus?: string | null;
  matchStatus?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  page?: string | null;
  pageSize?: string | null;
}

interface RawPaymentRow {
  id: string | number;
  arrears_id: string | number | null;
  idpel: string | null;
  bl_akhir: string | null;
  external_ref: string | null;
  dedupe_key: string;
  amount: string | number;
  paid_at: Date;
  source_file: string;
  match_status: PaymentMatchStatus;
  match_note: string | null;
  created_at: Date;
  uploaded_by: string | number | null;
  uploaded_by_name: string | null;
  approved_by: string | number | null;
  approved_by_name: string | null;
  approved_at: Date | null;
  customer_id: string | number | null;
  customer_name: string | null;
  officer_name: string | null;
  arrear_bl_awal: string | null;
  arrear_bl_akhir: string | null;
  arrear_total: string | number | null;
  arrear_paid_at: Date | null;
  arrear_stage: Stage | null;
  has_officer_paid_claim: boolean | null;
  latest_report_status: FieldStatus | null;
  latest_review_status: ReviewStatus | null;
}

export async function queryReconciliationList(
  rawParams: ReconListQueryParams
): Promise<{
  data: ReconPaymentItem[];
  summary: ReconListSummary;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  meta: {
    searchMode: "none" | "last5" | "exact12" | "text";
  };
}> {
  const q = rawParams.q?.trim() ?? "";
  const approvalStatus = rawParams.approvalStatus?.trim() ?? "all";
  const matchStatus = rawParams.matchStatus?.trim() ?? "all";
  const dateFrom = rawParams.dateFrom?.trim() ?? "";
  const dateTo = rawParams.dateTo?.trim() ?? "";

  const page = Math.max(1, Number(rawParams.page ?? "1") || 1);
  const rawPageSize = Number(rawParams.pageSize ?? "25") || 25;
  const pageSize = (RECON_PAGE_SIZES as readonly number[]).includes(rawPageSize)
    ? rawPageSize
    : 25;

  // Base WHERE untuk ringkasan metrik (terapkan pencarian & rentang tanggal WIB)
  const baseClauses: string[] = ["1=1"];
  const baseValues: unknown[] = [];
  const addBase = (val: unknown): string => {
    baseValues.push(val);
    return `$${baseValues.length}`;
  };

  let searchMode: "none" | "last5" | "exact12" | "text" = "none";
  if (q) {
    if (/^\d{5}$/.test(q)) {
      searchMode = "last5";
      const p = addBase(q);
      // Wajib memakai right(idpel, 5) = $1 untuk index ekspresi
      baseClauses.push(`right(p.idpel, 5) = ${p}`);
    } else if (/^\d{12}$/.test(q)) {
      searchMode = "exact12";
      const p = addBase(q);
      baseClauses.push(`p.idpel = ${p}`);
    } else {
      searchMode = "text";
      const pLike = addBase(`%${q}%`);
      baseClauses.push(
        `(p.idpel ILIKE ${pLike} OR c.name ILIKE ${pLike} OR p.external_ref ILIKE ${pLike} OR p.source_file ILIKE ${pLike})`
      );
    }
  }

  if (dateFrom && DATE_REGEX.test(dateFrom)) {
    const { startUtc } = getWibDayBoundsUtc(dateFrom);
    const p = addBase(startUtc.toISOString());
    baseClauses.push(`p.paid_at >= ${p}::timestamptz`);
  }

  if (dateTo && DATE_REGEX.test(dateTo)) {
    const { endUtc } = getWibDayBoundsUtc(dateTo);
    const p = addBase(endUtc.toISOString());
    baseClauses.push(`p.paid_at <= ${p}::timestamptz`);
  }

  // Full WHERE untuk tabel (tambahkan filter approvalStatus & matchStatus)
  const listClauses = [...baseClauses];
  const listValues = [...baseValues];
  const addList = (val: unknown): string => {
    listValues.push(val);
    return `$${listValues.length}`;
  };

  if (approvalStatus === "menunggu_persetujuan") {
    listClauses.push("p.approved_at IS NULL");
  } else if (approvalStatus === "disetujui") {
    listClauses.push("p.approved_at IS NOT NULL");
  }

  if (MATCH_STATUS_SET.has(matchStatus)) {
    const p = addList(matchStatus);
    listClauses.push(`p.match_status = ${p}::payment_match_status`);
  }

  const baseWhereSql = baseClauses.join(" AND ");
  const listWhereSql = listClauses.join(" AND ");

  const summarySql = `
    SELECT
      COUNT(*)::int AS total_baris,
      COUNT(*) FILTER (WHERE p.match_status = 'cocok')::int AS cocok,
      COUNT(*) FILTER (WHERE p.match_status = 'selisih')::int AS selisih,
      COUNT(*) FILTER (WHERE p.match_status = 'tidak_ditemukan')::int AS tidak_ditemukan,
      COUNT(*) FILTER (WHERE p.match_status = 'perlu_pilih_periode')::int AS perlu_pilih_periode,
      COUNT(*) FILTER (WHERE p.approved_at IS NULL)::int AS menunggu_persetujuan,
      COUNT(*) FILTER (WHERE p.approved_at IS NOT NULL)::int AS disetujui,
      COALESCE(SUM(p.amount) FILTER (WHERE p.approved_at IS NOT NULL), 0)::bigint AS total_nominal_disetujui,
      COALESCE(SUM(p.amount) FILTER (WHERE p.approved_at IS NULL), 0)::bigint AS total_nominal_menunggu
    FROM payments p
    LEFT JOIN arrears a ON a.id = p.arrears_id
    LEFT JOIN customers c ON c.id = a.customer_id OR (a.id IS NULL AND c.idpel = p.idpel AND c.deleted_at IS NULL)
    WHERE ${baseWhereSql}
  `;

  const countSql = `
    SELECT COUNT(*)::int AS total
    FROM payments p
    LEFT JOIN arrears a ON a.id = p.arrears_id
    LEFT JOIN customers c ON c.id = a.customer_id OR (a.id IS NULL AND c.idpel = p.idpel AND c.deleted_at IS NULL)
    WHERE ${listWhereSql}
  `;

  const limitIdx = listValues.length + 1;
  const offsetIdx = listValues.length + 2;
  const dataValues = [...listValues, pageSize, (page - 1) * pageSize];

  const dataSql = `
    SELECT
      p.id,
      p.arrears_id,
      p.idpel,
      p.bl_akhir,
      p.external_ref,
      p.dedupe_key,
      p.amount,
      p.paid_at,
      p.source_file,
      p.match_status,
      p.match_note,
      p.created_at,
      p.uploaded_by,
      u_up.name AS uploaded_by_name,
      p.approved_by,
      u_app.name AS approved_by_name,
      p.approved_at,
      c.id AS customer_id,
      c.name AS customer_name,
      u_off.name AS officer_name,
      a.bl_awal AS arrear_bl_awal,
      a.bl_akhir AS arrear_bl_akhir,
      a.total AS arrear_total,
      a.paid_at AS arrear_paid_at,
      a.stage AS arrear_stage,
      CASE WHEN a.id IS NULL THEN FALSE
        ELSE EXISTS (
          SELECT 1 FROM reports r_claim
          WHERE r_claim.arrears_id = a.id AND r_claim.status = 'sudah_bayar'
        )
      END AS has_officer_paid_claim,
      lr.status AS latest_report_status,
      lr.review_status AS latest_review_status
    FROM payments p
    LEFT JOIN arrears a ON a.id = p.arrears_id
    LEFT JOIN customers c ON c.id = a.customer_id OR (a.id IS NULL AND c.idpel = p.idpel AND c.deleted_at IS NULL)
    LEFT JOIN users u_off ON u_off.id = a.officer_id
    LEFT JOIN users u_up ON u_up.id = p.uploaded_by
    LEFT JOIN users u_app ON u_app.id = p.approved_by
    LEFT JOIN LATERAL (
      SELECT r.status, r.review_status
      FROM reports r
      WHERE r.arrears_id = a.id
      ORDER BY r.captured_at DESC, r.received_at DESC, r.id DESC
      LIMIT 1
    ) lr ON a.id IS NOT NULL
    WHERE ${listWhereSql}
    ORDER BY (p.approved_at IS NULL) DESC, p.paid_at DESC, p.id DESC
    LIMIT $${limitIdx} OFFSET $${offsetIdx}
  `;

  const [summaryRes, countRes, dataRes] = await Promise.all([
    pool.query<{
      total_baris: number;
      cocok: number;
      selisih: number;
      tidak_ditemukan: number;
      perlu_pilih_periode: number;
      menunggu_persetujuan: number;
      disetujui: number;
      total_nominal_disetujui: string;
      total_nominal_menunggu: string;
    }>(summarySql, baseValues),
    pool.query<{ total: number }>(countSql, listValues),
    pool.query<RawPaymentRow>(dataSql, dataValues),
  ]);

  // Untuk baris belum disetujui yang belum punya arrearsId (atau multi-periode), ambil kandidat tunggakan belum lunas
  const customerIdsNeedingCandidates = new Set<number>();
  for (const row of dataRes.rows) {
    if (
      row.approved_at === null &&
      row.customer_id !== null &&
      (row.arrears_id === null || row.match_status === "perlu_pilih_periode")
    ) {
      customerIdsNeedingCandidates.add(Number(row.customer_id));
    }
  }

  const candidatesByCustomer = new Map<number, ReconCandidateArrear[]>();
  if (customerIdsNeedingCandidates.size > 0) {
    const candRes = await pool.query<{
      customer_id: string | number;
      arrears_id: string | number;
      bl_awal: string;
      bl_akhir: string;
      lbr: number;
      total: string | number;
      stage: Stage;
      officer_name: string;
      has_officer_paid_claim: boolean;
      latest_report_status: FieldStatus | null;
      latest_review_status: ReviewStatus | null;
    }>(
      `SELECT
        a.customer_id,
        a.id AS arrears_id,
        a.bl_awal,
        a.bl_akhir,
        a.lbr,
        a.total,
        a.stage,
        u_off.name AS officer_name,
        EXISTS (
          SELECT 1 FROM reports r_claim
          WHERE r_claim.arrears_id = a.id AND r_claim.status = 'sudah_bayar'
        ) AS has_officer_paid_claim,
        lr.status AS latest_report_status,
        lr.review_status AS latest_review_status
       FROM arrears a
       INNER JOIN users u_off ON u_off.id = a.officer_id
       LEFT JOIN LATERAL (
         SELECT r.status, r.review_status
         FROM reports r
         WHERE r.arrears_id = a.id
         ORDER BY r.captured_at DESC, r.received_at DESC, r.id DESC
         LIMIT 1
       ) lr ON TRUE
       WHERE a.customer_id = ANY($1::bigint[])
         AND a.paid_at IS NULL
       ORDER BY a.bl_akhir DESC, a.id DESC`,
      [Array.from(customerIdsNeedingCandidates)]
    );

    for (const c of candRes.rows) {
      const custId = Number(c.customer_id);
      const list = candidatesByCustomer.get(custId) ?? [];
      list.push({
        arrearsId: Number(c.arrears_id),
        blAwal: c.bl_awal.trim(),
        blAkhir: c.bl_akhir.trim(),
        lbr: Number(c.lbr),
        total: Number(c.total),
        stage: c.stage,
        officerName: c.officer_name,
        hasOfficerPaidClaim: Boolean(c.has_officer_paid_claim),
        latestReportStatus: c.latest_report_status,
        latestReviewStatus: c.latest_review_status,
      });
      candidatesByCustomer.set(custId, list);
    }
  }

  const items: ReconPaymentItem[] = dataRes.rows.map((r) => {
    const amount = Number(r.amount);
    const arrearTotal =
      r.arrear_total !== null ? Number(r.arrear_total) : null;
    const customerId = r.customer_id !== null ? Number(r.customer_id) : null;

    return {
      id: Number(r.id),
      arrearsId: r.arrears_id !== null ? Number(r.arrears_id) : null,
      idpel: r.idpel,
      blAkhir: r.bl_akhir ? r.bl_akhir.trim() : null,
      externalRef: r.external_ref,
      dedupeKey: r.dedupe_key,
      amount,
      paidAt: r.paid_at.toISOString(),
      sourceFile: r.source_file,
      matchStatus: r.match_status,
      matchNote: r.match_note,
      createdAt: r.created_at.toISOString(),
      uploadedBy: r.uploaded_by !== null ? Number(r.uploaded_by) : null,
      uploadedByName: r.uploaded_by_name,
      approvedBy: r.approved_by !== null ? Number(r.approved_by) : null,
      approvedByName: r.approved_by_name,
      approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
      customerId,
      customerName: r.customer_name,
      officerName: r.officer_name,
      arrearBlAwal: r.arrear_bl_awal ? r.arrear_bl_awal.trim() : null,
      arrearBlAkhir: r.arrear_bl_akhir ? r.arrear_bl_akhir.trim() : null,
      arrearTotal,
      arrearPaidAt: r.arrear_paid_at ? r.arrear_paid_at.toISOString() : null,
      arrearStage: r.arrear_stage,
      diffAmount: arrearTotal !== null ? amount - arrearTotal : null,
      hasOfficerPaidClaim: Boolean(r.has_officer_paid_claim),
      latestReportStatus: r.latest_report_status,
      latestReviewStatus: r.latest_review_status,
      candidateArrears:
        customerId !== null && r.approved_at === null
          ? candidatesByCustomer.get(customerId) ?? []
          : [],
    };
  });

  const sumRow = summaryRes.rows[0];
  const total = Number(countRes.rows[0]?.total ?? 0);

  return {
    data: items,
    summary: {
      totalBaris: Number(sumRow?.total_baris ?? 0),
      cocok: Number(sumRow?.cocok ?? 0),
      selisih: Number(sumRow?.selisih ?? 0),
      tidakDitemukan: Number(sumRow?.tidak_ditemukan ?? 0),
      perluPilihPeriode: Number(sumRow?.perlu_pilih_periode ?? 0),
      menungguPersetujuan: Number(sumRow?.menunggu_persetujuan ?? 0),
      disetujui: Number(sumRow?.disetujui ?? 0),
      totalNominalDisetujui: Number(sumRow?.total_nominal_disetujui ?? 0),
      totalNominalMenunggu: Number(sumRow?.total_nominal_menunggu ?? 0),
    },
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    meta: {
      searchMode,
    },
  };
}
