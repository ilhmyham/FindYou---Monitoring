import { pool } from "@/db";
import {
  fieldStatusEnum,
  reviewStatusEnum,
  type FieldStatus,
  type ReviewStatus,
  type Stage,
} from "@/db/schema";
import type { AuthenticatedUser } from "@/lib/auth/session";
import {
  FIELD_STATUS_META,
  REVIEW_STATUS_META,
} from "@/lib/domain/constants";
import { ARREARS_EXTRA_COLUMNS } from "@/lib/imports/constants";
import { formatWibCompact, getWibDayBoundsUtc } from "@/lib/time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_REGEX = /^\d{6}$/;
const FIELD_STATUS_SET = new Set<string>(fieldStatusEnum.enumValues);
const REVIEW_STATUS_SET = new Set<string>(reviewStatusEnum.enumValues);

export type QaScope = "mine" | "all";

export interface QaFilterParams {
  q?: string | null;
  kodeBaca?: string | null;
  firstInputFrom?: string | null;
  firstInputTo?: string | null;
  officerId?: string | null;
  coordinatorId?: string | null;
  stage?: string | null;
  kategori?: string | null;
  status?: string | null;
  reviewStatus?: string | null;
  period?: string | null;
  scope?: string | null;
  cursor?: string | null;
  limit?: string | null;
}

export interface QaRowItem {
  arrearsId: number;
  customerId: number;
  idpel: string;
  noRbm: string | null;
  gardu: string | null;
  kodeBaca: string | null;
  hariBaca: string | null;
  officerId: number;
  petugas: string;
  officerUsername: string;
  coordinatorId: number | null;
  kodir: string | null;
  namaPelanggan: string;
  alamat: string | null;
  gol: string | null;
  trf: string | null;
  daya: number | null;
  blAwal: string;
  blAkhir: string;
  lbr: number;
  rptag: number;
  rpbk: number;
  total: number;
  latitude: number | null;
  longitude: number | null;
  coordinateSource: "tagged" | "source" | "none";
  cluster2: string | null;
  cluster3: string | null;
  paidAt: string | null;
  tglBayar: string | null;
  status: string;
  latestReportId: string | null;
  latestReportStatus: FieldStatus | null;
  latestReviewStatus: ReviewStatus | null;
  latestReportCapturedAt: string | null;
  stage: Stage;
  firstInputAt: string | null;
  kategori: string | null;
  extra: Record<string, string>;
}

export interface BuiltQaWhere {
  whereSql: string;
  values: unknown[];
  needsReportJoin: boolean;
  searchMode: "none" | "last5" | "exact12" | "text";
  effectiveScope: QaScope;
  appliedSummary: Record<string, string | number | null>;
}

export function parseQaParams(searchParams: URLSearchParams): QaFilterParams {
  return {
    q: searchParams.get("q"),
    kodeBaca: searchParams.get("kodeBaca"),
    firstInputFrom: searchParams.get("firstInputFrom"),
    firstInputTo: searchParams.get("firstInputTo"),
    officerId: searchParams.get("officerId"),
    coordinatorId: searchParams.get("coordinatorId"),
    stage: searchParams.get("stage"),
    kategori: searchParams.get("kategori"),
    status: searchParams.get("status"),
    reviewStatus: searchParams.get("reviewStatus"),
    period: searchParams.get("period"),
    scope: searchParams.get("scope"),
    cursor: searchParams.get("cursor"),
    limit: searchParams.get("limit"),
  };
}

/**
 * Format kolom STATUS sistem (bukan #N/A) untuk tampilan QA & ekspor Excel 37 kolom.
 */
export function formatQaSystemStatus(params: {
  paidAt: Date | string | null;
  latestReportStatus: FieldStatus | null;
  latestReviewStatus: ReviewStatus | null;
}): string {
  const parts: string[] = [];
  if (params.paidAt) {
    parts.push("Lunas");
  }
  if (params.latestReportStatus) {
    const fieldLabel = FIELD_STATUS_META[params.latestReportStatus].label;
    const reviewLabel = params.latestReviewStatus
      ? REVIEW_STATUS_META[params.latestReviewStatus].label
      : null;
    parts.push(reviewLabel ? `${fieldLabel} (${reviewLabel})` : fieldLabel);
  }
  if (parts.length === 0) {
    return "Belum Dikunjungi";
  }
  return parts.join(" - ");
}

/**
 * Normalisasi objek JSONB arrears.extra menjadi 11 kolom standar PRD Bagian 6.3.
 */
export function normalizeArrearsExtra(
  rawExtra: Record<string, unknown> | null | undefined
): Record<string, string> {
  const result: Record<string, string> = {};
  const normalizedLookup = new Map<string, string>();

  if (rawExtra && typeof rawExtra === "object") {
    for (const [k, v] of Object.entries(rawExtra)) {
      if (v === null || v === undefined) continue;
      const strVal = String(v).trim();
      if (!strVal) continue;
      normalizedLookup.set(k.trim().toUpperCase(), strVal);
    }
  }

  for (const col of ARREARS_EXTRA_COLUMNS) {
    result[col] = normalizedLookup.get(col.toUpperCase()) ?? "";
  }
  return result;
}

export function buildQaWhereClause(
  actor: AuthenticatedUser,
  rawParams: QaFilterParams
): BuiltQaWhere {
  const q = rawParams.q?.trim() ?? "";
  const kodeBaca = rawParams.kodeBaca?.trim() ?? "";
  const firstInputFrom = rawParams.firstInputFrom?.trim() ?? "";
  const firstInputTo = rawParams.firstInputTo?.trim() ?? "";
  const officerIdRaw = rawParams.officerId?.trim() ?? "";
  const coordinatorIdRaw = rawParams.coordinatorId?.trim() ?? "";
  const stage = rawParams.stage?.trim() ?? "";
  const kategori = rawParams.kategori?.trim() ?? "";
  const status = rawParams.status?.trim() ?? "";
  const reviewStatus = rawParams.reviewStatus?.trim() ?? "";
  const period = rawParams.period?.trim() ?? "";

  // Koordinator default scope=mine, boleh beralih ke scope=all (read-only)
  const rawScope = rawParams.scope?.trim();
  const effectiveScope: QaScope =
    actor.role === "koordinator"
      ? rawScope === "all"
        ? "all"
        : "mine"
      : "all";

  const whereClauses: string[] = ["c.deleted_at IS NULL"];
  const values: unknown[] = [];

  const addParam = (val: unknown): string => {
    values.push(val);
    return `$${values.length}`;
  };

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
      const pName = addParam(`%${q}%`);
      const pPrefix = addParam(`${q}%`);
      whereClauses.push(`(c.name ILIKE ${pName} OR c.idpel ILIKE ${pPrefix})`);
    }
  }

  if (kodeBaca && kodeBaca !== "all") {
    const p = addParam(kodeBaca);
    whereClauses.push(`c.kode_baca = ${p}`);
  }

  if (firstInputFrom && DATE_REGEX.test(firstInputFrom)) {
    const { startUtc } = getWibDayBoundsUtc(firstInputFrom);
    const p = addParam(startUtc.toISOString());
    whereClauses.push(`a.first_input_at >= ${p}::timestamptz`);
  }

  if (firstInputTo && DATE_REGEX.test(firstInputTo)) {
    const { endUtc } = getWibDayBoundsUtc(firstInputTo);
    const p = addParam(endUtc.toISOString());
    whereClauses.push(`a.first_input_at <= ${p}::timestamptz`);
  }

  if (officerIdRaw && officerIdRaw !== "all") {
    const officerId = Number(officerIdRaw);
    if (Number.isInteger(officerId) && officerId > 0) {
      const p = addParam(officerId);
      whereClauses.push(`a.officer_id = ${p}`);
    }
  }

  // Terapkan filter koordinator/scope
  if (actor.role === "koordinator" && effectiveScope === "mine") {
    const p = addParam(actor.id);
    whereClauses.push(`u_off.coordinator_id = ${p}`);
  } else if (coordinatorIdRaw && coordinatorIdRaw !== "all") {
    if (coordinatorIdRaw === "mine" && actor.role === "koordinator") {
      const p = addParam(actor.id);
      whereClauses.push(`u_off.coordinator_id = ${p}`);
    } else {
      const coordId = Number(coordinatorIdRaw);
      if (Number.isInteger(coordId) && coordId > 0) {
        const p = addParam(coordId);
        whereClauses.push(`u_off.coordinator_id = ${p}`);
      }
    }
  }

  if (stage === "pratul" || stage === "tul") {
    const p = addParam(stage);
    whereClauses.push(`a.stage = ${p}::stage`);
  }

  if (kategori && kategori !== "all") {
    const p = addParam(kategori);
    whereClauses.push(`a.kategori = ${p}`);
  }

  if (period && period !== "all" && PERIOD_REGEX.test(period)) {
    const p = addParam(period);
    whereClauses.push(`trim(a.bl_akhir) = ${p}`);
  }

  let needsReportJoin = false;
  if (status === "belum_dikunjungi") {
    needsReportJoin = true;
    whereClauses.push(`lr.id IS NULL`);
  } else if (status === "paid" || status === "lunas") {
    whereClauses.push(`a.paid_at IS NOT NULL`);
  } else if (FIELD_STATUS_SET.has(status)) {
    needsReportJoin = true;
    const p = addParam(status);
    whereClauses.push(`lr.status = ${p}::field_status`);
  }

  if (REVIEW_STATUS_SET.has(reviewStatus)) {
    needsReportJoin = true;
    const p = addParam(reviewStatus);
    whereClauses.push(`lr.review_status = ${p}::review_status`);
  }

  return {
    whereSql: whereClauses.join(" AND "),
    values,
    needsReportJoin,
    searchMode,
    effectiveScope,
    appliedSummary: {
      q: q || null,
      kodeBaca: kodeBaca && kodeBaca !== "all" ? kodeBaca : null,
      firstInputFrom: firstInputFrom || null,
      firstInputTo: firstInputTo || null,
      officerId: officerIdRaw && officerIdRaw !== "all" ? Number(officerIdRaw) : null,
      coordinatorId:
        actor.role === "koordinator" && effectiveScope === "mine"
          ? actor.id
          : coordinatorIdRaw && coordinatorIdRaw !== "all"
            ? Number(coordinatorIdRaw) || null
            : null,
      stage: stage === "pratul" || stage === "tul" ? stage : null,
      kategori: kategori && kategori !== "all" ? kategori : null,
      status: status && status !== "all" ? status : null,
      reviewStatus: REVIEW_STATUS_SET.has(reviewStatus) ? reviewStatus : null,
      period: period && period !== "all" ? period : null,
      scope: effectiveScope,
    },
  };
}

export const QA_LATERAL_REPORT_SQL = `
  LEFT JOIN LATERAL (
    SELECT r.id, r.status, r.review_status, r.captured_at
    FROM reports r
    WHERE r.arrears_id = a.id
    ORDER BY r.captured_at DESC, r.received_at DESC, r.id DESC
    LIMIT 1
  ) lr ON TRUE
`;

interface RawQaRow {
  arrears_id: string | number;
  customer_id: string | number;
  idpel: string;
  no_rbm: string | null;
  gardu: string | null;
  kode_baca: string | null;
  hari_baca: string | null;
  officer_id: string | number;
  officer_name: string;
  officer_username: string;
  coordinator_id: string | number | null;
  coordinator_name: string | null;
  customer_name: string;
  address: string | null;
  gol: string | null;
  tarif: string | null;
  daya: number | null;
  bl_awal: string;
  bl_akhir: string;
  lbr: number;
  rptag: string | number;
  rpbk: string | number;
  total: string | number;
  source_lat: number | null;
  source_lng: number | null;
  tagged_lat: number | null;
  tagged_lng: number | null;
  cluster_2: string | null;
  cluster_3: string | null;
  paid_at: Date | null;
  stage: Stage;
  first_input_at: Date | null;
  kategori: string | null;
  extra: Record<string, unknown> | null;
  latest_report_id: string | null;
  latest_report_status: FieldStatus | null;
  latest_review_status: ReviewStatus | null;
  latest_report_captured_at: Date | null;
}

export function mapRawQaRow(row: RawQaRow): QaRowItem {
  let latitude: number | null = null;
  let longitude: number | null = null;
  let coordinateSource: "tagged" | "source" | "none" = "none";

  if (row.tagged_lat !== null && row.tagged_lng !== null) {
    latitude = Number(row.tagged_lat);
    longitude = Number(row.tagged_lng);
    coordinateSource = "tagged";
  } else if (row.source_lat !== null && row.source_lng !== null) {
    latitude = Number(row.source_lat);
    longitude = Number(row.source_lng);
    coordinateSource = "source";
  }

  return {
    arrearsId: Number(row.arrears_id),
    customerId: Number(row.customer_id),
    idpel: row.idpel,
    noRbm: row.no_rbm,
    gardu: row.gardu,
    kodeBaca: row.kode_baca,
    hariBaca: row.hari_baca,
    officerId: Number(row.officer_id),
    petugas: row.officer_name,
    officerUsername: row.officer_username,
    coordinatorId:
      row.coordinator_id !== null ? Number(row.coordinator_id) : null,
    kodir: row.coordinator_name,
    namaPelanggan: row.customer_name,
    alamat: row.address,
    gol: row.gol,
    trf: row.tarif,
    daya: row.daya !== null ? Number(row.daya) : null,
    blAwal: row.bl_awal.trim(),
    blAkhir: row.bl_akhir.trim(),
    lbr: Number(row.lbr),
    rptag: Number(row.rptag),
    rpbk: Number(row.rpbk),
    total: Number(row.total),
    latitude,
    longitude,
    coordinateSource,
    cluster2: row.cluster_2,
    cluster3: row.cluster_3,
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    tglBayar: row.paid_at ? formatWibCompact(row.paid_at) : null,
    status: formatQaSystemStatus({
      paidAt: row.paid_at,
      latestReportStatus: row.latest_report_status,
      latestReviewStatus: row.latest_review_status,
    }),
    latestReportId: row.latest_report_id,
    latestReportStatus: row.latest_report_status,
    latestReviewStatus: row.latest_review_status,
    latestReportCapturedAt: row.latest_report_captured_at
      ? row.latest_report_captured_at.toISOString()
      : null,
    stage: row.stage,
    firstInputAt: row.first_input_at ? row.first_input_at.toISOString() : null,
    kategori: row.kategori,
    extra: normalizeArrearsExtra(row.extra),
  };
}

export const QA_SELECT_COLUMNS_SQL = `
  a.id AS arrears_id,
  c.id AS customer_id,
  c.idpel,
  c.no_rbm,
  c.gardu,
  c.kode_baca,
  c.hari_baca,
  u_off.id AS officer_id,
  u_off.name AS officer_name,
  u_off.username AS officer_username,
  u_off.coordinator_id,
  u_coord.name AS coordinator_name,
  c.name AS customer_name,
  c.address,
  c.gol,
  c.tarif,
  c.daya,
  a.bl_awal,
  a.bl_akhir,
  a.lbr,
  a.rptag,
  a.rpbk,
  a.total,
  c.source_lat,
  c.source_lng,
  c.tagged_lat,
  c.tagged_lng,
  a.cluster_2,
  a.cluster_3,
  a.paid_at,
  a.stage,
  a.first_input_at,
  a.kategori,
  a.extra,
  lr.id AS latest_report_id,
  lr.status AS latest_report_status,
  lr.review_status AS latest_review_status,
  lr.captured_at AS latest_report_captured_at
`;

/**
 * Query cursor/keyset pagination untuk Tabel QA (deterministik berdasarkan arrears.id ASC).
 */
export async function queryQaPage(
  actor: AuthenticatedUser,
  rawParams: QaFilterParams
) {
  const built = buildQaWhereClause(actor, rawParams);

  const rawLimit = Number(rawParams.limit ?? "100");
  const limit = Number.isInteger(rawLimit)
    ? Math.min(500, Math.max(20, rawLimit))
    : 100;

  const rawCursor = rawParams.cursor?.trim() ?? "";
  let cursorId: number | null = null;
  if (rawCursor) {
    const parsed = Number(rawCursor);
    if (Number.isInteger(parsed) && parsed > 0) {
      cursorId = parsed;
    }
  }

  const countSql = `
    SELECT COUNT(*)::int AS total
    FROM arrears a
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    ${built.needsReportJoin ? QA_LATERAL_REPORT_SQL : ""}
    WHERE ${built.whereSql}
  `;

  const dataValues = [...built.values];
  let cursorCondition = "";
  if (cursorId !== null) {
    dataValues.push(cursorId);
    cursorCondition = ` AND a.id > $${dataValues.length}`;
  }
  dataValues.push(limit + 1);
  const limitPlaceholder = `$${dataValues.length}`;

  const dataSql = `
    SELECT ${QA_SELECT_COLUMNS_SQL}
    FROM arrears a
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
    ${QA_LATERAL_REPORT_SQL}
    WHERE ${built.whereSql}${cursorCondition}
    ORDER BY a.id ASC
    LIMIT ${limitPlaceholder}
  `;

  const [countRes, dataRes] = await Promise.all([
    pool.query<{ total: number }>(countSql, built.values),
    pool.query<RawQaRow>(dataSql, dataValues),
  ]);

  const totalFiltered = Number(countRes.rows[0]?.total ?? 0);
  const hasMore = dataRes.rows.length > limit;
  const pageRows = hasMore ? dataRes.rows.slice(0, limit) : dataRes.rows;
  const items = pageRows.map(mapRawQaRow);
  const nextCursor =
    hasMore && items.length > 0
      ? String(items[items.length - 1].arrearsId)
      : null;

  return {
    data: items,
    totalFiltered,
    nextCursor,
    hasMore,
    meta: {
      fetchedAt: new Date().toISOString(),
      searchMode: built.searchMode,
      scope: built.effectiveScope,
      limit,
    },
  };
}

/**
 * Generator batch keyset untuk ekspor Excel 10.000+ baris secara streaming/hemat memori.
 */
export async function* iterateQaExportBatches(
  actor: AuthenticatedUser,
  rawParams: QaFilterParams,
  batchSize = 1000
): AsyncGenerator<QaRowItem[], { totalExported: number; built: BuiltQaWhere }> {
  const built = buildQaWhereClause(actor, rawParams);
  let lastId = 0;
  let totalExported = 0;

  while (true) {
    const queryValues = [...built.values, lastId, batchSize];
    const lastIdPlaceholder = `$${built.values.length + 1}`;
    const limitPlaceholder = `$${built.values.length + 2}`;

    const sql = `
      SELECT ${QA_SELECT_COLUMNS_SQL}
      FROM arrears a
      INNER JOIN customers c ON c.id = a.customer_id
      INNER JOIN users u_off ON u_off.id = a.officer_id
      LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
      ${QA_LATERAL_REPORT_SQL}
      WHERE ${built.whereSql} AND a.id > ${lastIdPlaceholder}
      ORDER BY a.id ASC
      LIMIT ${limitPlaceholder}
    `;

    const res = await pool.query<RawQaRow>(sql, queryValues);
    if (res.rows.length === 0) {
      break;
    }

    const mapped = res.rows.map(mapRawQaRow);
    totalExported += mapped.length;
    lastId = mapped[mapped.length - 1].arrearsId;

    yield mapped;

    if (res.rows.length < batchSize) {
      break;
    }
  }

  return { totalExported, built };
}
