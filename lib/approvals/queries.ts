import { pool } from "@/db";
import type {
  FieldStatus,
  RequestStatus,
  ReviewStatus,
  Stage,
  UserRole,
} from "@/db/schema";
import type { AuthenticatedUser } from "@/lib/auth/session";
import { safeMaskEncryptedNik } from "@/lib/customers/queries";
import { getMobileThresholds } from "@/lib/mobile/settings";
import { getWibDateString, getWibDayBoundsUtc } from "@/lib/time";

export const APPROVAL_PAGE_SIZES = [25, 50, 100] as const;

export type ApprovalScope = "mine" | "all";

export interface ReportPhotoItem {
  slot: number;
  sha256: string;
  url: string;
  latitude: number;
  longitude: number;
  capturedAt: string;
}

export interface ReportComparisonField {
  stage: Stage;
  hasNik: boolean;
  maskedNik: string;
  phone1: string | null;
  phone2: string | null;
}

export interface ReportApprovalItem {
  id: string;
  arrearsId: number;
  customerId: number;
  idpel: string;
  customerName: string;
  customerAddress: string | null;
  kodeBaca: string | null;
  blAwal: string;
  blAkhir: string;
  lbr: number;
  total: number;
  arrearsStage: Stage;
  paidAt: string | null;
  officerId: number;
  officerName: string;
  officerUsername: string;
  officerIsActive: boolean;
  coordinatorId: number | null;
  coordinatorName: string | null;
  stage: Stage;
  status: FieldStatus;
  note: string | null;
  latitude: number;
  longitude: number;
  customerCoordinate: {
    lat: number;
    lng: number;
    source: "tagged" | "source";
  } | null;
  distanceM: number | null;
  evidenceRadiusM: number;
  isFarEvidence: boolean;
  hasBuktiJauhAnomaly: boolean;
  capturedAt: string;
  receivedAt: string;
  reviewStatus: ReviewStatus;
  reviewedBy: number | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  previousRejection: {
    reviewNote: string | null;
    editedAt: string;
  } | null;
  photos: ReportPhotoItem[];
  snapshot: ReportComparisonField;
  masterCustomer: ReportComparisonField;
  willPromote: {
    nik: boolean;
    phone1: boolean;
    phone2: boolean;
  };
  editsTodayRegular: number;
  editsTodayTotal: number;
  maxEditsPerDay: number;
  pendingEditRequestId: number | null;
  isOwnedByTeam: boolean;
  canReview: boolean;
}

export interface EditRequestApprovalItem {
  id: number;
  reportId: string;
  arrearsId: number;
  customerId: number;
  idpel: string;
  customerName: string;
  kodeBaca: string | null;
  blAkhir: string;
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  reason: string;
  status: RequestStatus;
  requestedAt: string | null;
  decidedBy: number | null;
  deciderName: string | null;
  decidedAt: string | null;
  reportStage: Stage;
  reportStatus: FieldStatus;
  reportReviewStatus: ReviewStatus;
  reportCapturedAt: string;
  reportDistanceM: number | null;
  editsTodayRegular: number;
  editsTodayTotal: number;
  maxEditsPerDay: number;
  isOwnedByTeam: boolean;
  canDecide: boolean;
}

export interface ApprovalPendingSummary {
  menunggu: number;
  editRequestsMenunggu: number;
  allMenunggu: number;
  allEditRequestsMenunggu: number;
}

export interface ReportsListParams {
  reviewStatus?: string;
  scope?: string;
  officerId?: string;
  coordinatorId?: string;
  stage?: string;
  anomalyOnly?: string;
  q?: string;
  page?: string;
  pageSize?: string;
}

export interface EditRequestsListParams {
  status?: string;
  scope?: string;
  officerId?: string;
  coordinatorId?: string;
  q?: string;
  page?: string;
  pageSize?: string;
}

/**
 * Aturan otorisasi keputusan (sahkan/tolak laporan & setujui/tolak izin edit):
 * - superuser & admin: boleh untuk semua petugas.
 * - koordinator: HANYA boleh untuk petugas bawahannya sendiri.
 * - petugas: selalu false.
 */
export function canActorDecideForCoordinator(
  actor: Pick<AuthenticatedUser, "id" | "role">,
  officerCoordinatorId: number | null
): boolean {
  if (actor.role === "superuser" || actor.role === "admin") {
    return true;
  }
  if (actor.role === "koordinator") {
    return officerCoordinatorId !== null && officerCoordinatorId === actor.id;
  }
  return false;
}

export function resolveEffectiveScope(
  actor: Pick<AuthenticatedUser, "role">,
  rawScope?: string,
  rawCoordinatorId?: string
): ApprovalScope {
  if (actor.role !== "koordinator") {
    return "all";
  }
  // Jika koordinator secara eksplisit memilih coordinatorId tertentu, izinkan melihatnya
  if (rawCoordinatorId && rawCoordinatorId !== "all" && rawCoordinatorId !== "mine") {
    const parsed = Number(rawCoordinatorId);
    if (Number.isInteger(parsed) && parsed > 0) {
      return "all";
    }
  }
  if (rawScope === "all") {
    return "all";
  }
  return "mine";
}

export async function queryApprovalPendingSummary(
  actor: Pick<AuthenticatedUser, "id" | "role">,
  effectiveScope: ApprovalScope
): Promise<ApprovalPendingSummary> {
  const [allReportsRes, allEditsRes] = await Promise.all([
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM reports r
       INNER JOIN arrears a ON a.id = r.arrears_id
       INNER JOIN customers c ON c.id = a.customer_id
       WHERE c.deleted_at IS NULL AND r.review_status = 'menunggu'`
    ),
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM edit_requests er
       INNER JOIN reports r ON r.id = er.report_id
       INNER JOIN arrears a ON a.id = r.arrears_id
       INNER JOIN customers c ON c.id = a.customer_id
       WHERE c.deleted_at IS NULL AND er.status = 'menunggu'`
    ),
  ]);

  const allMenunggu = Number(allReportsRes.rows[0]?.count ?? 0);
  const allEditRequestsMenunggu = Number(allEditsRes.rows[0]?.count ?? 0);

  if (actor.role !== "koordinator" || effectiveScope === "all") {
    return {
      menunggu: allMenunggu,
      editRequestsMenunggu: allEditRequestsMenunggu,
      allMenunggu,
      allEditRequestsMenunggu,
    };
  }

  const [myReportsRes, myEditsRes] = await Promise.all([
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM reports r
       INNER JOIN arrears a ON a.id = r.arrears_id
       INNER JOIN customers c ON c.id = a.customer_id
       INNER JOIN users u_off ON u_off.id = r.officer_id
       WHERE c.deleted_at IS NULL
         AND r.review_status = 'menunggu'
         AND u_off.coordinator_id = $1`,
      [actor.id]
    ),
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM edit_requests er
       INNER JOIN reports r ON r.id = er.report_id
       INNER JOIN arrears a ON a.id = r.arrears_id
       INNER JOIN customers c ON c.id = a.customer_id
       INNER JOIN users u_off ON u_off.id = r.officer_id
       WHERE c.deleted_at IS NULL
         AND er.status = 'menunggu'
         AND u_off.coordinator_id = $1`,
      [actor.id]
    ),
  ]);

  return {
    menunggu: Number(myReportsRes.rows[0]?.count ?? 0),
    editRequestsMenunggu: Number(myEditsRes.rows[0]?.count ?? 0),
    allMenunggu,
    allEditRequestsMenunggu,
  };
}

interface RawReportRow {
  id: string;
  arrears_id: string | number;
  customer_id: string | number;
  idpel: string;
  customer_name: string;
  customer_address: string | null;
  kode_baca: string | null;
  source_lat: number | null;
  source_lng: number | null;
  tagged_lat: number | null;
  tagged_lng: number | null;
  customer_nik_encrypted: string | null;
  customer_phone_1: string | null;
  customer_phone_2: string | null;
  bl_awal: string;
  bl_akhir: string;
  lbr: number;
  total: string | number;
  arrears_stage: Stage;
  paid_at: Date | null;
  officer_id: string | number;
  officer_name: string;
  officer_username: string;
  officer_is_active: boolean;
  officer_deleted_at: Date | null;
  coordinator_id: string | number | null;
  coordinator_name: string | null;
  stage: Stage;
  status: FieldStatus;
  submitted_nik_encrypted: string | null;
  submitted_phone_1: string | null;
  submitted_phone_2: string | null;
  note: string | null;
  latitude: number;
  longitude: number;
  distance_m: number | null;
  captured_at: Date;
  received_at: Date;
  review_status: ReviewStatus;
  reviewed_by: string | number | null;
  reviewer_name: string | null;
  reviewed_at: Date | null;
  review_note: string | null;
  has_bukti_jauh_anomaly: boolean;
  edits_today_regular: number;
  edits_today_total: number;
  pending_edit_request_id: string | number | null;
}

async function hydrateReportItems(
  actor: Pick<AuthenticatedUser, "id" | "role">,
  rows: RawReportRow[],
  evidenceRadiusM: number,
  maxEditsPerDay: number
): Promise<ReportApprovalItem[]> {
  if (rows.length === 0) return [];

  const reportIds = rows.map((r) => r.id);

  const [photosRes, prevRejectRes] = await Promise.all([
    pool.query<{
      report_id: string;
      slot: number;
      sha256: string;
      latitude: number;
      longitude: number;
      captured_at: Date;
    }>(
      `SELECT report_id, slot, sha256, latitude, longitude, captured_at
       FROM report_photos
       WHERE report_id = ANY($1::uuid[])
       ORDER BY report_id ASC, slot ASC`,
      [reportIds]
    ),
    pool.query<{
      report_id: string;
      review_note: string | null;
      edited_at: Date;
    }>(
      `SELECT DISTINCT ON (report_id)
         report_id,
         before_data->>'reviewNote' AS review_note,
         edited_at
       FROM report_edits
       WHERE report_id = ANY($1::uuid[])
         AND before_data->>'reviewStatus' = 'ditolak'
       ORDER BY report_id ASC, edited_at DESC, id DESC`,
      [reportIds]
    ),
  ]);

  const photosByReport = new Map<string, ReportPhotoItem[]>();
  for (const p of photosRes.rows) {
    const list = photosByReport.get(p.report_id) ?? [];
    list.push({
      slot: Number(p.slot),
      sha256: p.sha256,
      url: `/api/reports/${p.report_id}/photos/${p.slot}`,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      capturedAt: p.captured_at.toISOString(),
    });
    photosByReport.set(p.report_id, list);
  }

  const prevRejectByReport = new Map<
    string,
    { reviewNote: string | null; editedAt: string }
  >();
  for (const pr of prevRejectRes.rows) {
    prevRejectByReport.set(pr.report_id, {
      reviewNote: pr.review_note,
      editedAt: pr.edited_at.toISOString(),
    });
  }

  return rows.map((row) => {
    const coordId =
      row.coordinator_id !== null ? Number(row.coordinator_id) : null;
    const isOwnedByTeam = canActorDecideForCoordinator(actor, coordId);
    const distanceM =
      row.distance_m !== null && row.distance_m !== undefined
        ? Number(row.distance_m)
        : null;
    const hasBuktiJauhAnomaly = Boolean(row.has_bukti_jauh_anomaly);
    const isFarEvidence =
      hasBuktiJauhAnomaly ||
      (distanceM !== null && distanceM > evidenceRadiusM);

    let customerCoordinate: ReportApprovalItem["customerCoordinate"] = null;
    if (row.tagged_lat !== null && row.tagged_lng !== null) {
      customerCoordinate = {
        lat: Number(row.tagged_lat),
        lng: Number(row.tagged_lng),
        source: "tagged",
      };
    } else if (row.source_lat !== null && row.source_lng !== null) {
      customerCoordinate = {
        lat: Number(row.source_lat),
        lng: Number(row.source_lng),
        source: "source",
      };
    }

    const hasSubmittedNik = Boolean(
      row.submitted_nik_encrypted && row.submitted_nik_encrypted.trim() !== ""
    );
    const hasMasterNik = Boolean(
      row.customer_nik_encrypted && row.customer_nik_encrypted.trim() !== ""
    );

    const submittedPhone1 =
      row.submitted_phone_1 && row.submitted_phone_1.trim() !== ""
        ? row.submitted_phone_1.trim()
        : null;
    const submittedPhone2 =
      row.submitted_phone_2 && row.submitted_phone_2.trim() !== ""
        ? row.submitted_phone_2.trim()
        : null;

    return {
      id: row.id,
      arrearsId: Number(row.arrears_id),
      customerId: Number(row.customer_id),
      idpel: row.idpel,
      customerName: row.customer_name,
      customerAddress: row.customer_address,
      kodeBaca: row.kode_baca,
      blAwal: row.bl_awal.trim(),
      blAkhir: row.bl_akhir.trim(),
      lbr: Number(row.lbr),
      total: Number(row.total),
      arrearsStage: row.arrears_stage,
      paidAt: row.paid_at ? row.paid_at.toISOString() : null,
      officerId: Number(row.officer_id),
      officerName: row.officer_name,
      officerUsername: row.officer_username,
      officerIsActive: row.officer_is_active && row.officer_deleted_at === null,
      coordinatorId: coordId,
      coordinatorName: row.coordinator_name,
      stage: row.stage,
      status: row.status,
      note: row.note,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      customerCoordinate,
      distanceM,
      evidenceRadiusM,
      isFarEvidence,
      hasBuktiJauhAnomaly,
      capturedAt: row.captured_at.toISOString(),
      receivedAt: row.received_at.toISOString(),
      reviewStatus: row.review_status,
      reviewedBy: row.reviewed_by !== null ? Number(row.reviewed_by) : null,
      reviewerName: row.reviewer_name,
      reviewedAt: row.reviewed_at ? row.reviewed_at.toISOString() : null,
      reviewNote: row.review_note,
      previousRejection: prevRejectByReport.get(row.id) ?? null,
      photos: photosByReport.get(row.id) ?? [],
      snapshot: {
        stage: row.stage,
        hasNik: hasSubmittedNik,
        maskedNik: safeMaskEncryptedNik(row.submitted_nik_encrypted),
        phone1: submittedPhone1,
        phone2: submittedPhone2,
      },
      masterCustomer: {
        stage: row.arrears_stage,
        hasNik: hasMasterNik,
        maskedNik: safeMaskEncryptedNik(row.customer_nik_encrypted),
        phone1: row.customer_phone_1,
        phone2: row.customer_phone_2,
      },
      willPromote: {
        nik: hasSubmittedNik,
        phone1: submittedPhone1 !== null,
        phone2: submittedPhone2 !== null,
      },
      editsTodayRegular: Number(row.edits_today_regular ?? 0),
      editsTodayTotal: Number(row.edits_today_total ?? 0),
      maxEditsPerDay,
      pendingEditRequestId:
        row.pending_edit_request_id !== null
          ? Number(row.pending_edit_request_id)
          : null,
      isOwnedByTeam,
      canReview: isOwnedByTeam,
    };
  });
}

export function parseReportsListParams(
  searchParams: URLSearchParams
): ReportsListParams {
  return {
    reviewStatus: searchParams.get("reviewStatus") ?? undefined,
    scope: searchParams.get("scope") ?? undefined,
    officerId: searchParams.get("officerId") ?? undefined,
    coordinatorId: searchParams.get("coordinatorId") ?? undefined,
    stage: searchParams.get("stage") ?? undefined,
    anomalyOnly: searchParams.get("anomalyOnly") ?? undefined,
    q: searchParams.get("q") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    pageSize: searchParams.get("pageSize") ?? undefined,
  };
}

export async function queryReportsList(
  actor: AuthenticatedUser,
  rawParams: ReportsListParams
) {
  const thresholds = await getMobileThresholds();
  const { startUtc, endUtc, wibDate } = getWibDayBoundsUtc(getWibDateString());

  const reviewStatusRaw = (rawParams.reviewStatus ?? "menunggu").trim();
  const effectiveScope = resolveEffectiveScope(
    actor,
    rawParams.scope?.trim(),
    rawParams.coordinatorId?.trim()
  );
  const officerIdRaw = rawParams.officerId?.trim() ?? "";
  const coordinatorIdRaw = rawParams.coordinatorId?.trim() ?? "";
  const stage = rawParams.stage?.trim() ?? "";
  const anomalyOnly =
    rawParams.anomalyOnly === "true" || rawParams.anomalyOnly === "1";
  const q = rawParams.q?.trim() ?? "";

  const page = Math.max(1, Number(rawParams.page ?? "1") || 1);
  const rawPageSize = Number(rawParams.pageSize ?? "25") || 25;
  const pageSize = (APPROVAL_PAGE_SIZES as readonly number[]).includes(
    rawPageSize
  )
    ? rawPageSize
    : 25;

  const whereClauses: string[] = ["c.deleted_at IS NULL"];
  const values: unknown[] = [];
  const addParam = (val: unknown): string => {
    values.push(val);
    return `$${values.length}`;
  };

  if (
    reviewStatusRaw === "menunggu" ||
    reviewStatusRaw === "disahkan" ||
    reviewStatusRaw === "ditolak"
  ) {
    const p = addParam(reviewStatusRaw);
    whereClauses.push(`r.review_status = ${p}::review_status`);
  }

  if (actor.role === "koordinator" && effectiveScope === "mine") {
    const p = addParam(actor.id);
    whereClauses.push(`u_off.coordinator_id = ${p}`);
  } else if (coordinatorIdRaw && coordinatorIdRaw !== "all") {
    const cid = Number(coordinatorIdRaw);
    if (Number.isInteger(cid) && cid > 0) {
      const p = addParam(cid);
      whereClauses.push(`u_off.coordinator_id = ${p}`);
    }
  }

  if (officerIdRaw && officerIdRaw !== "all") {
    const oid = Number(officerIdRaw);
    if (Number.isInteger(oid) && oid > 0) {
      const p = addParam(oid);
      whereClauses.push(`r.officer_id = ${p}`);
    }
  }

  if (stage === "pratul" || stage === "tul") {
    const p = addParam(stage);
    whereClauses.push(`r.stage = ${p}::stage`);
  }

  if (anomalyOnly) {
    const pThreshold = addParam(thresholds.evidenceRadiusM);
    whereClauses.push(
      `(r.distance_m > ${pThreshold} OR EXISTS (
        SELECT 1 FROM anomalies an
        WHERE an.type = 'bukti_jauh'
          AND (an.detail->>'reportId' = r.id::text OR an.detail->>'report_id' = r.id::text)
      ))`
    );
  }

  let searchMode: "none" | "last5" | "exact12" | "text" = "none";
  if (q) {
    if (/^\d{5}$/.test(q)) {
      searchMode = "last5";
      const p = addParam(q);
      whereClauses.push(`right(c.idpel, 5) = ${p}`);
    } else if (/^\d{12}$/.test(q)) {
      searchMode = "exact12";
      const p = addParam(q);
      whereClauses.push(`c.idpel = ${p}`);
    } else {
      searchMode = "text";
      const pLike = addParam(`%${q}%`);
      const pPrefix = addParam(`${q}%`);
      whereClauses.push(
        `(c.name ILIKE ${pLike} OR u_off.name ILIKE ${pLike} OR u_off.username ILIKE ${pLike} OR c.idpel ILIKE ${pPrefix})`
      );
    }
  }

  const whereSql = whereClauses.join(" AND ");

  const countSql = `
    SELECT COUNT(*)::int AS total
    FROM reports r
    INNER JOIN arrears a ON a.id = r.arrears_id
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = r.officer_id
    WHERE ${whereSql}
  `;

  const startParam = `$${values.length + 1}`;
  const endParam = `$${values.length + 2}`;
  const limitParam = `$${values.length + 3}`;
  const offsetParam = `$${values.length + 4}`;

  const dataSql = `
    SELECT
      r.id,
      r.arrears_id,
      c.id AS customer_id,
      c.idpel,
      c.name AS customer_name,
      c.address AS customer_address,
      c.kode_baca,
      c.source_lat,
      c.source_lng,
      c.tagged_lat,
      c.tagged_lng,
      c.nik_encrypted AS customer_nik_encrypted,
      c.phone_1 AS customer_phone_1,
      c.phone_2 AS customer_phone_2,
      a.bl_awal,
      a.bl_akhir,
      a.lbr,
      a.total,
      a.stage AS arrears_stage,
      a.paid_at,
      u_off.id AS officer_id,
      u_off.name AS officer_name,
      u_off.username AS officer_username,
      u_off.is_active AS officer_is_active,
      u_off.deleted_at AS officer_deleted_at,
      u_off.coordinator_id,
      u_coord.name AS coordinator_name,
      r.stage,
      r.status,
      r.submitted_nik_encrypted,
      r.submitted_phone_1,
      r.submitted_phone_2,
      r.note,
      r.latitude,
      r.longitude,
      r.distance_m,
      r.captured_at,
      r.received_at,
      r.review_status,
      r.reviewed_by,
      u_rev.name AS reviewer_name,
      r.reviewed_at,
      r.review_note,
      EXISTS (
        SELECT 1 FROM anomalies an
        WHERE an.type = 'bukti_jauh'
          AND (an.detail->>'reportId' = r.id::text OR an.detail->>'report_id' = r.id::text)
      ) AS has_bukti_jauh_anomaly,
      COALESCE(ed.regular_count, 0)::int AS edits_today_regular,
      COALESCE(ed.total_count, 0)::int AS edits_today_total,
      per.id AS pending_edit_request_id
    FROM reports r
    INNER JOIN arrears a ON a.id = r.arrears_id
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = r.officer_id
    LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
    LEFT JOIN users u_rev ON u_rev.id = r.reviewed_by
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE re.request_id IS NULL)::int AS regular_count,
        COUNT(*)::int AS total_count
      FROM report_edits re
      WHERE re.report_id = r.id
        AND re.edited_at >= ${startParam}::timestamptz
        AND re.edited_at <= ${endParam}::timestamptz
    ) ed ON TRUE
    LEFT JOIN LATERAL (
      SELECT er.id
      FROM edit_requests er
      WHERE er.report_id = r.id AND er.status = 'menunggu'
      ORDER BY er.id DESC
      LIMIT 1
    ) per ON TRUE
    WHERE ${whereSql}
    ORDER BY r.received_at DESC, r.captured_at DESC, r.id DESC
    LIMIT ${limitParam}
    OFFSET ${offsetParam}
  `;

  const offset = (page - 1) * pageSize;

  const [countRes, dataRes, summary] = await Promise.all([
    pool.query<{ total: number }>(countSql, values),
    pool.query<RawReportRow>(dataSql, [
      ...values,
      startUtc.toISOString(),
      endUtc.toISOString(),
      pageSize,
      offset,
    ]),
    queryApprovalPendingSummary(actor, effectiveScope),
  ]);

  const total = Number(countRes.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const items = await hydrateReportItems(
    actor,
    dataRes.rows,
    thresholds.evidenceRadiusM,
    thresholds.maxEditsPerDay
  );

  return {
    data: items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
    },
    summary,
    meta: {
      fetchedAt: new Date().toISOString(),
      wibDate,
      scope: effectiveScope,
      searchMode,
      evidenceRadiusM: thresholds.evidenceRadiusM,
      currentUserId: actor.id,
      currentUserRole: actor.role as UserRole,
    },
  };
}

export async function getReportDetailById(
  actor: AuthenticatedUser,
  reportId: string
): Promise<ReportApprovalItem | null> {
  const thresholds = await getMobileThresholds();
  const { startUtc, endUtc } = getWibDayBoundsUtc(getWibDateString());

  const dataRes = await pool.query<RawReportRow>(
    `SELECT
      r.id,
      r.arrears_id,
      c.id AS customer_id,
      c.idpel,
      c.name AS customer_name,
      c.address AS customer_address,
      c.kode_baca,
      c.source_lat,
      c.source_lng,
      c.tagged_lat,
      c.tagged_lng,
      c.nik_encrypted AS customer_nik_encrypted,
      c.phone_1 AS customer_phone_1,
      c.phone_2 AS customer_phone_2,
      a.bl_awal,
      a.bl_akhir,
      a.lbr,
      a.total,
      a.stage AS arrears_stage,
      a.paid_at,
      u_off.id AS officer_id,
      u_off.name AS officer_name,
      u_off.username AS officer_username,
      u_off.is_active AS officer_is_active,
      u_off.deleted_at AS officer_deleted_at,
      u_off.coordinator_id,
      u_coord.name AS coordinator_name,
      r.stage,
      r.status,
      r.submitted_nik_encrypted,
      r.submitted_phone_1,
      r.submitted_phone_2,
      r.note,
      r.latitude,
      r.longitude,
      r.distance_m,
      r.captured_at,
      r.received_at,
      r.review_status,
      r.reviewed_by,
      u_rev.name AS reviewer_name,
      r.reviewed_at,
      r.review_note,
      EXISTS (
        SELECT 1 FROM anomalies an
        WHERE an.type = 'bukti_jauh'
          AND (an.detail->>'reportId' = r.id::text OR an.detail->>'report_id' = r.id::text)
      ) AS has_bukti_jauh_anomaly,
      COALESCE(ed.regular_count, 0)::int AS edits_today_regular,
      COALESCE(ed.total_count, 0)::int AS edits_today_total,
      per.id AS pending_edit_request_id
    FROM reports r
    INNER JOIN arrears a ON a.id = r.arrears_id
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = r.officer_id
    LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
    LEFT JOIN users u_rev ON u_rev.id = r.reviewed_by
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE re.request_id IS NULL)::int AS regular_count,
        COUNT(*)::int AS total_count
      FROM report_edits re
      WHERE re.report_id = r.id
        AND re.edited_at >= $2::timestamptz
        AND re.edited_at <= $3::timestamptz
    ) ed ON TRUE
    LEFT JOIN LATERAL (
      SELECT er.id
      FROM edit_requests er
      WHERE er.report_id = r.id AND er.status = 'menunggu'
      ORDER BY er.id DESC
      LIMIT 1
    ) per ON TRUE
    WHERE r.id = $1::uuid AND c.deleted_at IS NULL
    LIMIT 1`,
    [reportId, startUtc.toISOString(), endUtc.toISOString()]
  );

  if (dataRes.rows.length === 0) return null;

  const items = await hydrateReportItems(
    actor,
    dataRes.rows,
    thresholds.evidenceRadiusM,
    thresholds.maxEditsPerDay
  );
  return items[0] ?? null;
}

export function parseEditRequestsListParams(
  searchParams: URLSearchParams
): EditRequestsListParams {
  return {
    status: searchParams.get("status") ?? undefined,
    scope: searchParams.get("scope") ?? undefined,
    officerId: searchParams.get("officerId") ?? undefined,
    coordinatorId: searchParams.get("coordinatorId") ?? undefined,
    q: searchParams.get("q") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    pageSize: searchParams.get("pageSize") ?? undefined,
  };
}

export async function queryEditRequestsList(
  actor: AuthenticatedUser,
  rawParams: EditRequestsListParams
) {
  const thresholds = await getMobileThresholds();
  const { startUtc, endUtc, wibDate } = getWibDayBoundsUtc(getWibDateString());

  const statusRaw = (rawParams.status ?? "menunggu").trim();
  const effectiveScope = resolveEffectiveScope(
    actor,
    rawParams.scope?.trim(),
    rawParams.coordinatorId?.trim()
  );
  const officerIdRaw = rawParams.officerId?.trim() ?? "";
  const coordinatorIdRaw = rawParams.coordinatorId?.trim() ?? "";
  const q = rawParams.q?.trim() ?? "";

  const page = Math.max(1, Number(rawParams.page ?? "1") || 1);
  const rawPageSize = Number(rawParams.pageSize ?? "25") || 25;
  const pageSize = (APPROVAL_PAGE_SIZES as readonly number[]).includes(
    rawPageSize
  )
    ? rawPageSize
    : 25;

  const whereClauses: string[] = ["c.deleted_at IS NULL"];
  const values: unknown[] = [];
  const addParam = (val: unknown): string => {
    values.push(val);
    return `$${values.length}`;
  };

  if (
    statusRaw === "menunggu" ||
    statusRaw === "disetujui" ||
    statusRaw === "ditolak" ||
    statusRaw === "terpakai"
  ) {
    const p = addParam(statusRaw);
    whereClauses.push(`er.status = ${p}::request_status`);
  }

  if (actor.role === "koordinator" && effectiveScope === "mine") {
    const p = addParam(actor.id);
    whereClauses.push(`u_off.coordinator_id = ${p}`);
  } else if (coordinatorIdRaw && coordinatorIdRaw !== "all") {
    const cid = Number(coordinatorIdRaw);
    if (Number.isInteger(cid) && cid > 0) {
      const p = addParam(cid);
      whereClauses.push(`u_off.coordinator_id = ${p}`);
    }
  }

  if (officerIdRaw && officerIdRaw !== "all") {
    const oid = Number(officerIdRaw);
    if (Number.isInteger(oid) && oid > 0) {
      const p = addParam(oid);
      whereClauses.push(`er.requested_by = ${p}`);
    }
  }

  let searchMode: "none" | "last5" | "exact12" | "text" = "none";
  if (q) {
    if (/^\d{5}$/.test(q)) {
      searchMode = "last5";
      const p = addParam(q);
      whereClauses.push(`right(c.idpel, 5) = ${p}`);
    } else if (/^\d{12}$/.test(q)) {
      searchMode = "exact12";
      const p = addParam(q);
      whereClauses.push(`c.idpel = ${p}`);
    } else {
      searchMode = "text";
      const pLike = addParam(`%${q}%`);
      const pPrefix = addParam(`${q}%`);
      whereClauses.push(
        `(c.name ILIKE ${pLike} OR u_off.name ILIKE ${pLike} OR u_off.username ILIKE ${pLike} OR c.idpel ILIKE ${pPrefix})`
      );
    }
  }

  const whereSql = whereClauses.join(" AND ");

  const countSql = `
    SELECT COUNT(*)::int AS total
    FROM edit_requests er
    INNER JOIN reports r ON r.id = er.report_id
    INNER JOIN arrears a ON a.id = r.arrears_id
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = r.officer_id
    WHERE ${whereSql}
  `;

  const startParam = `$${values.length + 1}`;
  const endParam = `$${values.length + 2}`;
  const limitParam = `$${values.length + 3}`;
  const offsetParam = `$${values.length + 4}`;

  const dataSql = `
    SELECT
      er.id,
      er.report_id,
      r.arrears_id,
      c.id AS customer_id,
      c.idpel,
      c.name AS customer_name,
      c.kode_baca,
      a.bl_akhir,
      u_off.id AS officer_id,
      u_off.name AS officer_name,
      u_off.username AS officer_username,
      u_off.coordinator_id,
      u_coord.name AS coordinator_name,
      er.reason,
      er.status,
      al_create.created_at AS requested_at,
      er.decided_by,
      u_dec.name AS decider_name,
      er.decided_at,
      r.stage AS report_stage,
      r.status AS report_status,
      r.review_status AS report_review_status,
      r.captured_at AS report_captured_at,
      r.distance_m AS report_distance_m,
      COALESCE(ed.regular_count, 0)::int AS edits_today_regular,
      COALESCE(ed.total_count, 0)::int AS edits_today_total
    FROM edit_requests er
    INNER JOIN reports r ON r.id = er.report_id
    INNER JOIN arrears a ON a.id = r.arrears_id
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = r.officer_id
    LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
    LEFT JOIN users u_dec ON u_dec.id = er.decided_by
    LEFT JOIN LATERAL (
      SELECT al.created_at
      FROM audit_logs al
      WHERE al.entity = 'edit_requests'
        AND al.action = 'create'
        AND al.entity_id = er.id::text
      ORDER BY al.id ASC
      LIMIT 1
    ) al_create ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE re.request_id IS NULL)::int AS regular_count,
        COUNT(*)::int AS total_count
      FROM report_edits re
      WHERE re.report_id = er.report_id
        AND re.edited_at >= ${startParam}::timestamptz
        AND re.edited_at <= ${endParam}::timestamptz
    ) ed ON TRUE
    WHERE ${whereSql}
    ORDER BY er.id DESC
    LIMIT ${limitParam}
    OFFSET ${offsetParam}
  `;

  const offset = (page - 1) * pageSize;

  const [countRes, dataRes, summary] = await Promise.all([
    pool.query<{ total: number }>(countSql, values),
    pool.query<{
      id: string | number;
      report_id: string;
      arrears_id: string | number;
      customer_id: string | number;
      idpel: string;
      customer_name: string;
      kode_baca: string | null;
      bl_akhir: string;
      officer_id: string | number;
      officer_name: string;
      officer_username: string;
      coordinator_id: string | number | null;
      coordinator_name: string | null;
      reason: string;
      status: RequestStatus;
      requested_at: Date | null;
      decided_by: string | number | null;
      decider_name: string | null;
      decided_at: Date | null;
      report_stage: Stage;
      report_status: FieldStatus;
      report_review_status: ReviewStatus;
      report_captured_at: Date;
      report_distance_m: number | null;
      edits_today_regular: number;
      edits_today_total: number;
    }>(dataSql, [
      ...values,
      startUtc.toISOString(),
      endUtc.toISOString(),
      pageSize,
      offset,
    ]),
    queryApprovalPendingSummary(actor, effectiveScope),
  ]);

  const total = Number(countRes.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const items: EditRequestApprovalItem[] = dataRes.rows.map((row) => {
    const coordId =
      row.coordinator_id !== null ? Number(row.coordinator_id) : null;
    const isOwnedByTeam = canActorDecideForCoordinator(actor, coordId);

    return {
      id: Number(row.id),
      reportId: row.report_id,
      arrearsId: Number(row.arrears_id),
      customerId: Number(row.customer_id),
      idpel: row.idpel,
      customerName: row.customer_name,
      kodeBaca: row.kode_baca,
      blAkhir: row.bl_akhir.trim(),
      officerId: Number(row.officer_id),
      officerName: row.officer_name,
      officerUsername: row.officer_username,
      coordinatorId: coordId,
      coordinatorName: row.coordinator_name,
      reason: row.reason,
      status: row.status,
      requestedAt: row.requested_at ? row.requested_at.toISOString() : null,
      decidedBy: row.decided_by !== null ? Number(row.decided_by) : null,
      deciderName: row.decider_name,
      decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
      reportStage: row.report_stage,
      reportStatus: row.report_status,
      reportReviewStatus: row.report_review_status,
      reportCapturedAt: row.report_captured_at.toISOString(),
      reportDistanceM:
        row.report_distance_m !== null && row.report_distance_m !== undefined
          ? Number(row.report_distance_m)
          : null,
      editsTodayRegular: Number(row.edits_today_regular ?? 0),
      editsTodayTotal: Number(row.edits_today_total ?? 0),
      maxEditsPerDay: thresholds.maxEditsPerDay,
      isOwnedByTeam,
      canDecide: isOwnedByTeam,
    };
  });

  return {
    data: items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
    },
    summary,
    meta: {
      fetchedAt: new Date().toISOString(),
      wibDate,
      scope: effectiveScope,
      searchMode,
      maxEditsPerDay: thresholds.maxEditsPerDay,
      currentUserId: actor.id,
      currentUserRole: actor.role as UserRole,
    },
  };
}
