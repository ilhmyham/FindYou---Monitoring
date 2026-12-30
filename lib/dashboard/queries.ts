import { asc, eq } from "drizzle-orm";
import { db, pool } from "@/db";
import { users, type AnomalyType, type FieldStatus } from "@/db/schema";
import { formatAnomalySummary } from "@/lib/anomalies/format";
import type { AuthenticatedUser } from "@/lib/auth/session";
import { FIELD_STATUS_META } from "@/lib/domain/constants";
import { formatWibDateId } from "@/lib/format";
import { getOperationalSettings } from "@/lib/settings/config";
import { getWibDateString, getWibDayBoundsUtc } from "@/lib/time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_REGEX = /^\d{6}$/;

export type DashboardScope = "mine" | "all";

export interface DashboardQueryParams {
  period?: string | null;
  scope?: string | null;
  coordinatorId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface DashboardStageRow {
  stage: "pratul" | "tul";
  label: string;
  totalPelanggan: number;
  totalRupiah: number;
  sudahDikunjungi: number;
  belumDikunjungi: number;
  persenDikunjungi: number;
  lunas: number;
  rupiahLunas: number;
}

export interface DashboardStatusSlice {
  key: "belum_dikunjungi" | FieldStatus;
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface DashboardCoordinatorPerf {
  coordinatorId: number | null;
  coordinatorName: string;
  coordinatorUsername: string | null;
  officerCount: number;
  totalPelanggan: number;
  totalRupiah: number;
  sudahDikunjungi: number;
  persenRealisasi: number;
  lunas: number;
  rupiahLunas: number;
  pratulCount: number;
  tulCount: number;
}

export interface DashboardOfficerPerf {
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string;
  totalPelanggan: number;
  totalRupiah: number;
  sudahDikunjungi: number;
  persenRealisasi: number;
  lunas: number;
  rupiahLunas: number;
}

export interface DashboardRecentAnomaly {
  id: number;
  type: AnomalyType;
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorName: string | null;
  startedAt: string;
  handledAt: string | null;
  summary: string;
}

export interface DashboardPayload {
  kpi: {
    totalPelanggan: number;
    totalRupiahTunggakan: number;
    sudahDikunjungi: number;
    belumDikunjungi: number;
    persenDikunjungi: number;
    lunas: number;
    rupiahLunas: number;
    persenLunas: number;
    persenRupiahLunas: number;
  };
  stageComparison: DashboardStageRow[];
  statusDistribution: DashboardStatusSlice[];
  coordinatorPerformance: DashboardCoordinatorPerf[];
  officerPerformance: DashboardOfficerPerf[];
  recentAnomalies: DashboardRecentAnomaly[];
  operationalMetrics: {
    evidenceRadiusM: number;
    totalReportsWithPhoto: number;
    validEvidenceCount: number;
    validEvidencePct: number | null;
    coordinateCoverageCount: number;
    coordinateCoveragePct: number;
    unhandledAnomaliesCount: number;
    totalAnomaliesCount: number;
    attendanceDateLabel: string;
    attendanceCheckedInCount: number;
    activeOfficersCount: number;
  };
  filters: {
    availablePeriods: string[];
    coordinators: Array<{
      id: number;
      name: string;
      username: string;
    }>;
    applied: {
      period: string;
      scope: DashboardScope;
      coordinatorId: number | null;
      dateFrom: string | null;
      dateTo: string | null;
    };
  };
  meta: {
    generatedAt: string;
    currentUserRole: AuthenticatedUser["role"];
    currentUserId: number;
  };
}

const STATUS_SLICE_CONFIG: Array<{
  key: "belum_dikunjungi" | FieldStatus;
  label: string;
  color: string;
}> = [
  { key: "belum_dikunjungi", label: "Belum Ada Laporan", color: "#94A3B8" },
  { key: "janji_bayar", label: FIELD_STATUS_META.janji_bayar.label, color: "#2563EB" },
  { key: "sudah_bayar", label: FIELD_STATUS_META.sudah_bayar.label, color: "#16A34A" },
  { key: "rumah_kosong", label: FIELD_STATUS_META.rumah_kosong.label, color: "#64748B" },
  { key: "menolak", label: FIELD_STATUS_META.menolak.label, color: "#EA580C" },
  { key: "tidak_ditemukan", label: FIELD_STATUS_META.tidak_ditemukan.label, color: "#475569" },
  { key: "padam", label: FIELD_STATUS_META.padam.label, color: "#D97706" },
  { key: "copot_mcb", label: FIELD_STATUS_META.copot_mcb.label, color: "#DC2626" },
  { key: "bongkar", label: FIELD_STATUS_META.bongkar.label, color: "#991B1B" },
];

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function parseDashboardParams(
  searchParams: URLSearchParams
): DashboardQueryParams {
  return {
    period: searchParams.get("period"),
    scope: searchParams.get("scope"),
    coordinatorId: searchParams.get("coordinatorId"),
    dateFrom: searchParams.get("dateFrom"),
    dateTo: searchParams.get("dateTo"),
  };
}

export async function queryDashboardData(
  actor: AuthenticatedUser,
  rawParams: DashboardQueryParams = {}
): Promise<DashboardPayload> {
  const [periodsRes, coordinatorsRows, anomalyConfig] = await Promise.all([
    pool.query<{ bl_akhir: string }>(
      `SELECT DISTINCT trim(bl_akhir) AS bl_akhir FROM arrears ORDER BY trim(bl_akhir) DESC`
    ),
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
      })
      .from(users)
      .where(eq(users.role, "koordinator"))
      .orderBy(asc(users.name)),
    getOperationalSettings(),
  ]);

  const availablePeriods = periodsRes.rows.map((r: { bl_akhir: string }) => r.bl_akhir);
  const rawPeriod = rawParams.period?.trim() ?? "";
  let selectedPeriod = "all";
  if (rawPeriod === "all") {
    selectedPeriod = "all";
  } else if (PERIOD_REGEX.test(rawPeriod)) {
    selectedPeriod = rawPeriod;
  } else if (availablePeriods.length > 0) {
    selectedPeriod = availablePeriods[0];
  }

  // Otorisasi scope: koordinator default "mine", boleh beralih ke "all" (read-only)
  const rawScope = rawParams.scope?.trim();
  let scope: DashboardScope =
    actor.role === "koordinator"
      ? rawScope === "all"
        ? "all"
        : "mine"
      : "all";

  let effectiveCoordinatorId: number | null = null;
  if (actor.role === "koordinator") {
    if (scope === "mine") {
      effectiveCoordinatorId = actor.id;
    } else {
      const parsedCoord = Number(rawParams.coordinatorId?.trim() ?? "");
      if (Number.isInteger(parsedCoord) && parsedCoord > 0) {
        effectiveCoordinatorId = parsedCoord;
      }
    }
  } else {
    scope = "all";
    const parsedCoord = Number(rawParams.coordinatorId?.trim() ?? "");
    if (Number.isInteger(parsedCoord) && parsedCoord > 0) {
      effectiveCoordinatorId = parsedCoord;
    }
  }

  const dateFromRaw = rawParams.dateFrom?.trim() ?? "";
  const dateToRaw = rawParams.dateTo?.trim() ?? "";
  const dateFrom = DATE_REGEX.test(dateFromRaw) ? dateFromRaw : null;
  const dateTo = DATE_REGEX.test(dateToRaw) ? dateToRaw : null;

  // Bangun WHERE untuk tabel arrears
  const arrearsWhere: string[] = ["c.deleted_at IS NULL"];
  const arrearsValues: unknown[] = [];
  const addArrearsParam = (val: unknown): string => {
    arrearsValues.push(val);
    return `$${arrearsValues.length}`;
  };

  if (selectedPeriod !== "all") {
    const p = addArrearsParam(selectedPeriod);
    arrearsWhere.push(`trim(a.bl_akhir) = ${p}`);
  }

  if (effectiveCoordinatorId !== null) {
    const p = addArrearsParam(effectiveCoordinatorId);
    arrearsWhere.push(`u_off.coordinator_id = ${p}`);
  }

  const arrearsWhereSql = arrearsWhere.join(" AND ");

  const lateralReportSql = `
    LEFT JOIN LATERAL (
      SELECT r.id, r.status, r.review_status, r.distance_m, r.captured_at
      FROM reports r
      WHERE r.arrears_id = a.id
      ORDER BY r.captured_at DESC, r.received_at DESC, r.id DESC
      LIMIT 1
    ) lr ON TRUE
  `;

  // 1. KPI + Stage Comparison + Coordinate Coverage (single efficient scan)
  const stageAndKpiSql = `
    SELECT
      a.stage,
      COUNT(*)::int AS total_pelanggan,
      COALESCE(SUM(a.total), 0)::bigint AS total_rupiah,
      COUNT(*) FILTER (WHERE a.first_input_at IS NOT NULL OR lr.id IS NOT NULL)::int AS sudah_dikunjungi,
      COUNT(*) FILTER (WHERE a.paid_at IS NOT NULL)::int AS lunas,
      COALESCE(SUM(a.total) FILTER (WHERE a.paid_at IS NOT NULL), 0)::bigint AS rupiah_lunas,
      COUNT(*) FILTER (
        WHERE (c.tagged_lat IS NOT NULL AND c.tagged_lng IS NOT NULL)
           OR (c.source_lat IS NOT NULL AND c.source_lng IS NOT NULL)
      )::int AS with_coordinate
    FROM arrears a
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    ${lateralReportSql}
    WHERE ${arrearsWhereSql}
    GROUP BY a.stage
  `;

  // 2. Status Distribution (Donut Chart)
  const statusDistSql = `
    SELECT
      COALESCE(lr.status::text, 'belum_dikunjungi') AS status_key,
      COUNT(*)::int AS cnt
    FROM arrears a
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    ${lateralReportSql}
    WHERE ${arrearsWhereSql}
    GROUP BY 1
  `;

  // 3 & 4. Kinerja per Koordinator & per Petugas
  // Mulai dari daftar petugas aktif (plus petugas nonaktif yang masih punya tunggakan di filter)
  // agar jumlah petugas di Kinerja per Koordinator dan baris di Kinerja per Petugas selalu konsisten
  // dengan jumlah petugas aktif (mis. termasuk petugas aktif yang belum menerima pembagian arrears).
  const perfValues = [...arrearsValues];
  let perfOfficerCoordFilter = "";
  if (effectiveCoordinatorId !== null) {
    perfValues.push(effectiveCoordinatorId);
    perfOfficerCoordFilter = ` AND u_off.coordinator_id = $${perfValues.length}`;
  }

  const officerAggCte = `
    WITH officer_agg AS (
      SELECT
        a.officer_id,
        COUNT(*)::int AS total_pelanggan,
        COALESCE(SUM(a.total), 0)::bigint AS total_rupiah,
        COUNT(*) FILTER (WHERE a.first_input_at IS NOT NULL OR lr.id IS NOT NULL)::int AS sudah_dikunjungi,
        COUNT(*) FILTER (WHERE a.paid_at IS NOT NULL)::int AS lunas,
        COALESCE(SUM(a.total) FILTER (WHERE a.paid_at IS NOT NULL), 0)::bigint AS rupiah_lunas,
        COUNT(*) FILTER (WHERE a.stage = 'pratul')::int AS pratul_count,
        COUNT(*) FILTER (WHERE a.stage = 'tul')::int AS tul_count
      FROM arrears a
      INNER JOIN customers c ON c.id = a.customer_id
      INNER JOIN users u_off ON u_off.id = a.officer_id
      ${lateralReportSql}
      WHERE ${arrearsWhereSql}
      GROUP BY a.officer_id
    ),
    scoped_officers AS (
      SELECT
        u_off.id AS officer_id,
        u_off.name AS officer_name,
        u_off.username AS officer_username,
        u_off.coordinator_id,
        COALESCE(oa.total_pelanggan, 0)::int AS total_pelanggan,
        COALESCE(oa.total_rupiah, 0)::bigint AS total_rupiah,
        COALESCE(oa.sudah_dikunjungi, 0)::int AS sudah_dikunjungi,
        COALESCE(oa.lunas, 0)::int AS lunas,
        COALESCE(oa.rupiah_lunas, 0)::bigint AS rupiah_lunas,
        COALESCE(oa.pratul_count, 0)::int AS pratul_count,
        COALESCE(oa.tul_count, 0)::int AS tul_count
      FROM users u_off
      LEFT JOIN officer_agg oa ON oa.officer_id = u_off.id
      WHERE u_off.role = 'petugas'
        AND (
          (u_off.is_active = TRUE AND u_off.deleted_at IS NULL)
          OR oa.officer_id IS NOT NULL
        )${perfOfficerCoordFilter}
    )
  `;

  const coordPerfSql = `
    ${officerAggCte}
    SELECT
      so.coordinator_id,
      COALESCE(u_coord.name, 'Tanpa Koordinator') AS coordinator_name,
      u_coord.username AS coordinator_username,
      COUNT(so.officer_id)::int AS officer_count,
      COALESCE(SUM(so.total_pelanggan), 0)::int AS total_pelanggan,
      COALESCE(SUM(so.total_rupiah), 0)::bigint AS total_rupiah,
      COALESCE(SUM(so.sudah_dikunjungi), 0)::int AS sudah_dikunjungi,
      COALESCE(SUM(so.lunas), 0)::int AS lunas,
      COALESCE(SUM(so.rupiah_lunas), 0)::bigint AS rupiah_lunas,
      COALESCE(SUM(so.pratul_count), 0)::int AS pratul_count,
      COALESCE(SUM(so.tul_count), 0)::int AS tul_count
    FROM scoped_officers so
    LEFT JOIN users u_coord ON u_coord.id = so.coordinator_id
    GROUP BY so.coordinator_id, u_coord.name, u_coord.username
    ORDER BY total_rupiah DESC, coordinator_name ASC
  `;

  const officerPerfSql = `
    ${officerAggCte}
    SELECT
      so.officer_id,
      so.officer_name,
      so.officer_username,
      so.coordinator_id,
      COALESCE(u_coord.name, '—') AS coordinator_name,
      so.total_pelanggan,
      so.total_rupiah,
      so.sudah_dikunjungi,
      so.lunas,
      so.rupiah_lunas
    FROM scoped_officers so
    LEFT JOIN users u_coord ON u_coord.id = so.coordinator_id
    ORDER BY so.sudah_dikunjungi DESC, so.total_rupiah DESC, so.officer_name ASC
  `;

  // 5. Statistik bukti valid (laporan berfoto dalam radius <= evidenceRadiusM)
  const evidenceWhere: string[] = [
    "c.deleted_at IS NULL",
    "EXISTS (SELECT 1 FROM report_photos rp WHERE rp.report_id = r.id)",
  ];
  const evidenceValues: unknown[] = [anomalyConfig.proofDistanceM];
  const addEvidenceParam = (val: unknown): string => {
    evidenceValues.push(val);
    return `$${evidenceValues.length}`;
  };

  if (selectedPeriod !== "all") {
    const p = addEvidenceParam(selectedPeriod);
    evidenceWhere.push(`trim(a.bl_akhir) = ${p}`);
  }
  if (effectiveCoordinatorId !== null) {
    const p = addEvidenceParam(effectiveCoordinatorId);
    evidenceWhere.push(`u_off.coordinator_id = ${p}`);
  }
  if (dateFrom) {
    const p = addEvidenceParam(getWibDayBoundsUtc(dateFrom).startUtc.toISOString());
    evidenceWhere.push(`r.captured_at >= ${p}::timestamptz`);
  }
  if (dateTo) {
    const p = addEvidenceParam(getWibDayBoundsUtc(dateTo).endUtc.toISOString());
    evidenceWhere.push(`r.captured_at <= ${p}::timestamptz`);
  }

  const evidenceSql = `
    SELECT
      COUNT(*)::int AS total_with_photo,
      COUNT(*) FILTER (WHERE r.distance_m IS NOT NULL AND r.distance_m <= $1)::int AS valid_within_radius
    FROM reports r
    INNER JOIN arrears a ON a.id = r.arrears_id
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    WHERE ${evidenceWhere.join(" AND ")}
  `;

  // 6. Anomali terbaru (belum ditangani diprioritaskan) + hitungan
  const anomalyWhere: string[] = ["1=1"];
  const anomalyValues: unknown[] = [];
  const addAnomalyParam = (val: unknown): string => {
    anomalyValues.push(val);
    return `$${anomalyValues.length}`;
  };

  if (effectiveCoordinatorId !== null) {
    const p = addAnomalyParam(effectiveCoordinatorId);
    anomalyWhere.push(`u_off.coordinator_id = ${p}`);
  }
  if (dateFrom) {
    const p = addAnomalyParam(getWibDayBoundsUtc(dateFrom).startUtc.toISOString());
    anomalyWhere.push(`an.started_at >= ${p}::timestamptz`);
  }
  if (dateTo) {
    const p = addAnomalyParam(getWibDayBoundsUtc(dateTo).endUtc.toISOString());
    anomalyWhere.push(`an.started_at <= ${p}::timestamptz`);
  }

  const anomalyWhereSql = anomalyWhere.join(" AND ");

  const recentAnomaliesSql = `
    SELECT
      an.id,
      an.type,
      an.officer_id,
      u_off.name AS officer_name,
      u_off.username AS officer_username,
      u_coord.name AS coordinator_name,
      an.started_at,
      an.handled_at,
      an.detail
    FROM anomalies an
    INNER JOIN users u_off ON u_off.id = an.officer_id
    LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
    WHERE ${anomalyWhereSql}
    ORDER BY (an.handled_at IS NULL) DESC, an.started_at DESC, an.id DESC
    LIMIT 8
  `;

  const anomalyCountsSql = `
    SELECT
      COUNT(*)::int AS total_count,
      COUNT(*) FILTER (WHERE an.handled_at IS NULL)::int AS unhandled_count
    FROM anomalies an
    INNER JOIN users u_off ON u_off.id = an.officer_id
    WHERE ${anomalyWhereSql}
  `;

  // 7. Ringkasan kehadiran (work_date WIB sesuai dateFrom/dateTo atau hari ini WIB)
  const todayWib = getWibDateString();
  const attFrom = dateFrom ?? dateTo ?? todayWib;
  const attTo = dateTo ?? dateFrom ?? todayWib;
  const attendanceDateLabel =
    attFrom === attTo
      ? formatWibDateId(attFrom)
      : `${formatWibDateId(attFrom)} s.d. ${formatWibDateId(attTo)}`;

  const officerCountWhere: string[] = [
    "u.role = 'petugas'",
    "u.is_active = TRUE",
    "u.deleted_at IS NULL",
  ];
  const officerCountValues: unknown[] = [];
  if (effectiveCoordinatorId !== null) {
    officerCountValues.push(effectiveCoordinatorId);
    officerCountWhere.push(`u.coordinator_id = $${officerCountValues.length}`);
  }

  const attendanceValues: unknown[] = [attFrom, attTo];
  const attendanceWhere: string[] = [
    "att.work_date >= $1::date",
    "att.work_date <= $2::date",
  ];
  if (effectiveCoordinatorId !== null) {
    attendanceValues.push(effectiveCoordinatorId);
    attendanceWhere.push(`u.coordinator_id = $${attendanceValues.length}`);
  }

  const [
    stageRes,
    statusDistRes,
    coordPerfRes,
    officerPerfRes,
    evidenceRes,
    recentAnomaliesRes,
    anomalyCountsRes,
    activeOfficersRes,
    attendanceRes,
  ] = await Promise.all([
    pool.query<{
      stage: "pratul" | "tul";
      total_pelanggan: number;
      total_rupiah: string;
      sudah_dikunjungi: number;
      lunas: number;
      rupiah_lunas: string;
      with_coordinate: number;
    }>(stageAndKpiSql, arrearsValues),
    pool.query<{ status_key: string; cnt: number }>(statusDistSql, arrearsValues),
    pool.query<{
      coordinator_id: string | number | null;
      coordinator_name: string;
      coordinator_username: string | null;
      officer_count: number;
      total_pelanggan: number;
      total_rupiah: string;
      sudah_dikunjungi: number;
      lunas: number;
      rupiah_lunas: string;
      pratul_count: number;
      tul_count: number;
    }>(coordPerfSql, perfValues),
    pool.query<{
      officer_id: string | number;
      officer_name: string;
      officer_username: string;
      coordinator_id: string | number | null;
      coordinator_name: string;
      total_pelanggan: number;
      total_rupiah: string;
      sudah_dikunjungi: number;
      lunas: number;
      rupiah_lunas: string;
    }>(officerPerfSql, perfValues),
    pool.query<{ total_with_photo: number; valid_within_radius: number }>(
      evidenceSql,
      evidenceValues
    ),
    pool.query<{
      id: string | number;
      type: AnomalyType;
      officer_id: string | number;
      officer_name: string;
      officer_username: string;
      coordinator_name: string | null;
      started_at: Date;
      handled_at: Date | null;
      detail: Record<string, unknown> | null;
    }>(recentAnomaliesSql, anomalyValues),
    pool.query<{ total_count: number; unhandled_count: number }>(
      anomalyCountsSql,
      anomalyValues
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM users u WHERE ${officerCountWhere.join(" AND ")}`,
      officerCountValues
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT att.officer_id)::int AS cnt
       FROM attendances att
       INNER JOIN users u ON u.id = att.officer_id
       WHERE ${attendanceWhere.join(" AND ")}`,
      attendanceValues
    ),
  ]);

  // Rangkum Pratul vs TUL dan KPI total
  const stageMap = new Map<"pratul" | "tul", DashboardStageRow>();
  let withCoordinateTotal = 0;

  for (const row of stageRes.rows) {
    const totalPelanggan = Number(row.total_pelanggan);
    const totalRupiah = Number(row.total_rupiah);
    const sudahDikunjungi = Number(row.sudah_dikunjungi);
    const lunas = Number(row.lunas);
    const rupiahLunas = Number(row.rupiah_lunas);
    withCoordinateTotal += Number(row.with_coordinate);

    stageMap.set(row.stage, {
      stage: row.stage,
      label: row.stage === "pratul" ? "Pratul" : "TUL",
      totalPelanggan,
      totalRupiah,
      sudahDikunjungi,
      belumDikunjungi: Math.max(0, totalPelanggan - sudahDikunjungi),
      persenDikunjungi: pct(sudahDikunjungi, totalPelanggan),
      lunas,
      rupiahLunas,
    });
  }

  const makeEmptyStage = (stage: "pratul" | "tul"): DashboardStageRow => ({
    stage,
    label: stage === "pratul" ? "Pratul" : "TUL",
    totalPelanggan: 0,
    totalRupiah: 0,
    sudahDikunjungi: 0,
    belumDikunjungi: 0,
    persenDikunjungi: 0,
    lunas: 0,
    rupiahLunas: 0,
  });

  const pratulRow = stageMap.get("pratul") ?? makeEmptyStage("pratul");
  const tulRow = stageMap.get("tul") ?? makeEmptyStage("tul");
  const stageComparison = [pratulRow, tulRow];

  const totalPelanggan = pratulRow.totalPelanggan + tulRow.totalPelanggan;
  const totalRupiahTunggakan = pratulRow.totalRupiah + tulRow.totalRupiah;
  const sudahDikunjungi = pratulRow.sudahDikunjungi + tulRow.sudahDikunjungi;
  const lunas = pratulRow.lunas + tulRow.lunas;
  const rupiahLunas = pratulRow.rupiahLunas + tulRow.rupiahLunas;

  // Distribusi status donut chart
  const statusCountMap = new Map<string, number>();
  for (const row of statusDistRes.rows) {
    statusCountMap.set(row.status_key, Number(row.cnt));
  }

  const statusDistribution: DashboardStatusSlice[] = STATUS_SLICE_CONFIG.map(
    (item) => {
      const cnt = statusCountMap.get(item.key) ?? 0;
      return {
        key: item.key,
        label: item.label,
        count: cnt,
        percentage: pct(cnt, totalPelanggan),
        color: item.color,
      };
    }
  );

  // Kinerja Koordinator & Petugas
  const coordinatorPerformance: DashboardCoordinatorPerf[] =
    coordPerfRes.rows.map((row) => {
      const totalPel = Number(row.total_pelanggan);
      const visited = Number(row.sudah_dikunjungi);
      return {
        coordinatorId:
          row.coordinator_id !== null ? Number(row.coordinator_id) : null,
        coordinatorName: row.coordinator_name,
        coordinatorUsername: row.coordinator_username,
        officerCount: Number(row.officer_count),
        totalPelanggan: totalPel,
        totalRupiah: Number(row.total_rupiah),
        sudahDikunjungi: visited,
        persenRealisasi: pct(visited, totalPel),
        lunas: Number(row.lunas),
        rupiahLunas: Number(row.rupiah_lunas),
        pratulCount: Number(row.pratul_count),
        tulCount: Number(row.tul_count),
      };
    });

  const officerPerformance: DashboardOfficerPerf[] = officerPerfRes.rows.map(
    (row) => {
      const totalPel = Number(row.total_pelanggan);
      const visited = Number(row.sudah_dikunjungi);
      return {
        officerId: Number(row.officer_id),
        officerName: row.officer_name,
        officerUsername: row.officer_username,
        coordinatorId:
          row.coordinator_id !== null ? Number(row.coordinator_id) : null,
        coordinatorName: row.coordinator_name,
        totalPelanggan: totalPel,
        totalRupiah: Number(row.total_rupiah),
        sudahDikunjungi: visited,
        persenRealisasi: pct(visited, totalPel),
        lunas: Number(row.lunas),
        rupiahLunas: Number(row.rupiah_lunas),
      };
    }
  );

  const recentAnomalies: DashboardRecentAnomaly[] = recentAnomaliesRes.rows.map(
    (row) => ({
      id: Number(row.id),
      type: row.type,
      officerId: Number(row.officer_id),
      officerName: row.officer_name,
      officerUsername: row.officer_username,
      coordinatorName: row.coordinator_name,
      startedAt: row.started_at.toISOString(),
      handledAt: row.handled_at ? row.handled_at.toISOString() : null,
      summary: formatAnomalySummary(row.type, row.detail),
    })
  );

  const totalReportsWithPhoto = Number(
    evidenceRes.rows[0]?.total_with_photo ?? 0
  );
  const validEvidenceCount = Number(
    evidenceRes.rows[0]?.valid_within_radius ?? 0
  );

  return {
    kpi: {
      totalPelanggan,
      totalRupiahTunggakan,
      sudahDikunjungi,
      belumDikunjungi: Math.max(0, totalPelanggan - sudahDikunjungi),
      persenDikunjungi: pct(sudahDikunjungi, totalPelanggan),
      lunas,
      rupiahLunas,
      persenLunas: pct(lunas, totalPelanggan),
      persenRupiahLunas: pct(rupiahLunas, totalRupiahTunggakan),
    },
    stageComparison,
    statusDistribution,
    coordinatorPerformance,
    officerPerformance,
    recentAnomalies,
    operationalMetrics: {
      evidenceRadiusM: anomalyConfig.proofDistanceM,
      totalReportsWithPhoto,
      validEvidenceCount,
      validEvidencePct:
        totalReportsWithPhoto > 0
          ? pct(validEvidenceCount, totalReportsWithPhoto)
          : null,
      coordinateCoverageCount: withCoordinateTotal,
      coordinateCoveragePct: pct(withCoordinateTotal, totalPelanggan),
      unhandledAnomaliesCount: Number(
        anomalyCountsRes.rows[0]?.unhandled_count ?? 0
      ),
      totalAnomaliesCount: Number(anomalyCountsRes.rows[0]?.total_count ?? 0),
      attendanceDateLabel,
      attendanceCheckedInCount: Number(attendanceRes.rows[0]?.cnt ?? 0),
      activeOfficersCount: Number(activeOfficersRes.rows[0]?.cnt ?? 0),
    },
    filters: {
      availablePeriods,
      coordinators: coordinatorsRows,
      applied: {
        period: selectedPeriod,
        scope,
        coordinatorId: effectiveCoordinatorId,
        dateFrom,
        dateTo,
      },
    },
    meta: {
      generatedAt: new Date().toISOString(),
      currentUserRole: actor.role,
      currentUserId: actor.id,
    },
  };
}
