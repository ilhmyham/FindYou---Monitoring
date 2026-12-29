import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, pool } from "@/db";
import {
  arrears,
  auditLogs,
  customers,
  fieldStatusEnum,
  importBatches,
  reportPhotos,
  reports,
  users,
  type FieldStatus,
  type ReviewStatus,
  type Stage,
  type UserRole,
} from "@/db/schema";
import type { AuditAction } from "@/lib/audit";
import type { AuthenticatedUser } from "@/lib/auth/session";
import { decryptNik, maskNik } from "@/lib/crypto/nik";
import { getWibDayBoundsUtc } from "@/lib/time";

export const ALLOWED_PAGE_SIZES = [25, 50, 100] as const;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_REGEX = /^\d{6}$/;
const FIELD_STATUS_SET = new Set<string>(fieldStatusEnum.enumValues);

export type CustomerSortBy = "total" | "idpel";
export type SortDir = "asc" | "desc";

export interface CustomerArrearsListParams {
  q?: string;
  kodeBaca?: string;
  firstInputFrom?: string;
  firstInputTo?: string;
  firstInputDate?: string;
  officerId?: string;
  coordinatorId?: string;
  stage?: string;
  kategori?: string;
  period?: string;
  status?: string;
  paid?: string;
  sortBy?: string;
  sortDir?: string;
  page?: string;
  pageSize?: string;
}

export interface CustomerArrearsListItem {
  arrearsId: number;
  customerId: number;
  idpel: string;
  customerName: string;
  address: string | null;
  kodeBaca: string | null;
  tarif: string | null;
  daya: number | null;
  blAwal: string;
  blAkhir: string;
  lbr: number;
  rptag: number;
  rpbk: number;
  total: number;
  kategori: string | null;
  stage: Stage;
  firstInputAt: string | null;
  paidAt: string | null;
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  latestReport: {
    id: string;
    status: FieldStatus;
    reviewStatus: ReviewStatus;
    capturedAt: string;
  } | null;
  isOwnedByTeam: boolean;
  canReassign: boolean;
  coordinateSource: "tagged" | "source" | "none";
}

export function canManageArrearsByCoordinator(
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

export function safeMaskEncryptedNik(nikEncrypted: string | null): string {
  if (!nikEncrypted) return "—";
  try {
    const plain = decryptNik(nikEncrypted);
    return maskNik(plain);
  } catch {
    return "••••••••••••••••";
  }
}

export async function canActorUnmaskCustomerNik(
  actor: Pick<AuthenticatedUser, "id" | "role">,
  customerId: number
): Promise<boolean> {
  if (actor.role === "superuser" || actor.role === "admin") {
    return true;
  }
  if (actor.role !== "koordinator") {
    return false;
  }

  const owned = await db
    .select({ id: arrears.id })
    .from(arrears)
    .innerJoin(users, eq(arrears.officerId, users.id))
    .where(
      and(eq(arrears.customerId, customerId), eq(users.coordinatorId, actor.id))
    )
    .limit(1);

  return owned.length > 0;
}

export function parseListParams(searchParams: URLSearchParams): CustomerArrearsListParams {
  return {
    q: searchParams.get("q") ?? undefined,
    kodeBaca: searchParams.get("kodeBaca") ?? undefined,
    firstInputFrom: searchParams.get("firstInputFrom") ?? undefined,
    firstInputTo: searchParams.get("firstInputTo") ?? undefined,
    firstInputDate: searchParams.get("firstInputDate") ?? undefined,
    officerId: searchParams.get("officerId") ?? undefined,
    coordinatorId: searchParams.get("coordinatorId") ?? undefined,
    stage: searchParams.get("stage") ?? undefined,
    kategori: searchParams.get("kategori") ?? undefined,
    period: searchParams.get("period") ?? undefined,
    status: searchParams.get("status") ?? undefined,
    paid: searchParams.get("paid") ?? undefined,
    sortBy: searchParams.get("sortBy") ?? undefined,
    sortDir: searchParams.get("sortDir") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    pageSize: searchParams.get("pageSize") ?? undefined,
  };
}

/**
 * Query utama daftar tunggakan pelanggan (1 baris = 1 baris arrears).
 * Pencarian 5 digit angka menggunakan ekspresi persis `right(c.idpel, 5) = $N`
 * agar PostgreSQL dapat memakai indeks ekspresi `idx_idpel_last5`.
 */
export async function queryCustomerArrearsList(
  actor: AuthenticatedUser,
  rawParams: CustomerArrearsListParams
) {
  const q = rawParams.q?.trim() ?? "";
  const kodeBaca = rawParams.kodeBaca?.trim() ?? "";
  const singleDate = rawParams.firstInputDate?.trim() ?? "";
  const firstInputFrom = (rawParams.firstInputFrom?.trim() || singleDate) ?? "";
  const firstInputTo = (rawParams.firstInputTo?.trim() || singleDate) ?? "";
  const officerIdRaw = rawParams.officerId?.trim() ?? "";
  const coordinatorIdRaw = rawParams.coordinatorId?.trim() ?? "";
  const stage = rawParams.stage?.trim() ?? "";
  const kategori = rawParams.kategori?.trim() ?? "";
  const period = rawParams.period?.trim() ?? "";
  const status = rawParams.status?.trim() ?? "";
  const paid = rawParams.paid?.trim() ?? "";

  const sortBy: CustomerSortBy = rawParams.sortBy === "idpel" ? "idpel" : "total";
  const defaultDir: SortDir = sortBy === "idpel" ? "asc" : "desc";
  const sortDir: SortDir =
    rawParams.sortDir === "asc" || rawParams.sortDir === "desc"
      ? rawParams.sortDir
      : defaultDir;

  const page = Math.max(1, Number(rawParams.page ?? "1") || 1);
  const rawPageSize = Number(rawParams.pageSize ?? "25") || 25;
  const pageSize = (ALLOWED_PAGE_SIZES as readonly number[]).includes(rawPageSize)
    ? rawPageSize
    : 25;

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

  if (coordinatorIdRaw && coordinatorIdRaw !== "all") {
    if (coordinatorIdRaw === "mine" && actor.role === "koordinator") {
      const p = addParam(actor.id);
      whereClauses.push(`u_off.coordinator_id = ${p}`);
    } else {
      const coordinatorId = Number(coordinatorIdRaw);
      if (Number.isInteger(coordinatorId) && coordinatorId > 0) {
        const p = addParam(coordinatorId);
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
    whereClauses.push(`a.bl_akhir = ${p}`);
  }

  let needsReportJoinInCount = false;
  if (status === "belum_dikunjungi") {
    needsReportJoinInCount = true;
    whereClauses.push(`lr.id IS NULL`);
  } else if (FIELD_STATUS_SET.has(status)) {
    needsReportJoinInCount = true;
    const p = addParam(status);
    whereClauses.push(`lr.status = ${p}::field_status`);
  }

  if (paid === "paid" || paid === "lunas") {
    whereClauses.push(`a.paid_at IS NOT NULL`);
  } else if (paid === "unpaid" || paid === "belum_lunas") {
    whereClauses.push(`a.paid_at IS NULL`);
  }

  const whereSql = whereClauses.join(" AND ");

  const lateralReportSql = `
    LEFT JOIN LATERAL (
      SELECT r.id, r.status, r.review_status, r.captured_at
      FROM reports r
      WHERE r.arrears_id = a.id
      ORDER BY r.captured_at DESC, r.received_at DESC, r.id DESC
      LIMIT 1
    ) lr ON TRUE
  `;

  const countSql = `
    SELECT COUNT(*)::int AS total
    FROM arrears a
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    ${needsReportJoinInCount ? lateralReportSql : ""}
    WHERE ${whereSql}
  `;

  const dirSql = sortDir === "asc" ? "ASC" : "DESC";
  const orderBySql =
    sortBy === "idpel"
      ? `c.idpel ${dirSql}, a.bl_akhir DESC, a.id ASC`
      : `a.total ${dirSql}, a.id ASC`;

  const limitParam = `$${values.length + 1}`;
  const offsetParam = `$${values.length + 2}`;

  const dataSql = `
    SELECT
      a.id AS arrears_id,
      c.id AS customer_id,
      c.idpel,
      c.name AS customer_name,
      c.address,
      c.kode_baca,
      c.tarif,
      c.daya,
      c.source_lat,
      c.source_lng,
      c.tagged_lat,
      c.tagged_lng,
      a.bl_awal,
      a.bl_akhir,
      a.lbr,
      a.rptag,
      a.rpbk,
      a.total,
      a.kategori,
      a.stage,
      a.first_input_at,
      a.paid_at,
      u_off.id AS officer_id,
      u_off.name AS officer_name,
      u_off.username AS officer_username,
      u_off.coordinator_id,
      u_coord.name AS coordinator_name,
      lr.id AS latest_report_id,
      lr.status AS latest_report_status,
      lr.review_status AS latest_report_review_status,
      lr.captured_at AS latest_report_captured_at
    FROM arrears a
    INNER JOIN customers c ON c.id = a.customer_id
    INNER JOIN users u_off ON u_off.id = a.officer_id
    LEFT JOIN users u_coord ON u_coord.id = u_off.coordinator_id
    ${lateralReportSql}
    WHERE ${whereSql}
    ORDER BY ${orderBySql}
    LIMIT ${limitParam}
    OFFSET ${offsetParam}
  `;

  const offset = (page - 1) * pageSize;

  const [countResult, dataResult] = await Promise.all([
    pool.query<{ total: number }>(countSql, values),
    pool.query<{
      arrears_id: string | number;
      customer_id: string | number;
      idpel: string;
      customer_name: string;
      address: string | null;
      kode_baca: string | null;
      tarif: string | null;
      daya: number | null;
      source_lat: number | null;
      source_lng: number | null;
      tagged_lat: number | null;
      tagged_lng: number | null;
      bl_awal: string;
      bl_akhir: string;
      lbr: number;
      rptag: string | number;
      rpbk: string | number;
      total: string | number;
      kategori: string | null;
      stage: Stage;
      first_input_at: Date | null;
      paid_at: Date | null;
      officer_id: string | number;
      officer_name: string;
      officer_username: string;
      coordinator_id: string | number | null;
      coordinator_name: string | null;
      latest_report_id: string | null;
      latest_report_status: FieldStatus | null;
      latest_report_review_status: ReviewStatus | null;
      latest_report_captured_at: Date | null;
    }>(dataSql, [...values, pageSize, offset]),
  ]);

  const total = Number(countResult.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const items: CustomerArrearsListItem[] = dataResult.rows.map((row) => {
    const coordId = row.coordinator_id !== null ? Number(row.coordinator_id) : null;
    const isOwnedByTeam = canManageArrearsByCoordinator(actor, coordId);

    let coordinateSource: "tagged" | "source" | "none" = "none";
    if (row.tagged_lat !== null && row.tagged_lng !== null) {
      coordinateSource = "tagged";
    } else if (row.source_lat !== null && row.source_lng !== null) {
      coordinateSource = "source";
    }

    return {
      arrearsId: Number(row.arrears_id),
      customerId: Number(row.customer_id),
      idpel: row.idpel,
      customerName: row.customer_name,
      address: row.address,
      kodeBaca: row.kode_baca,
      tarif: row.tarif,
      daya: row.daya,
      blAwal: row.bl_awal.trim(),
      blAkhir: row.bl_akhir.trim(),
      lbr: Number(row.lbr),
      rptag: Number(row.rptag),
      rpbk: Number(row.rpbk),
      total: Number(row.total),
      kategori: row.kategori,
      stage: row.stage,
      firstInputAt: row.first_input_at ? row.first_input_at.toISOString() : null,
      paidAt: row.paid_at ? row.paid_at.toISOString() : null,
      officerId: Number(row.officer_id),
      officerName: row.officer_name,
      officerUsername: row.officer_username,
      coordinatorId: coordId,
      coordinatorName: row.coordinator_name,
      latestReport:
        row.latest_report_id &&
        row.latest_report_status &&
        row.latest_report_review_status &&
        row.latest_report_captured_at
          ? {
              id: row.latest_report_id,
              status: row.latest_report_status,
              reviewStatus: row.latest_report_review_status,
              capturedAt: row.latest_report_captured_at.toISOString(),
            }
          : null,
      isOwnedByTeam,
      canReassign: isOwnedByTeam,
      coordinateSource,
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
    meta: {
      fetchedAt: new Date().toISOString(),
      searchMode,
      sortBy,
      sortDir,
      currentUserId: actor.id,
      currentUserRole: actor.role,
    },
  };
}

/**
 * Mengambil opsi filter aktif secara terpisah agar polling 10 detik tetap ringan.
 */
export async function queryCustomerFilterOptions() {
  const [officers, coordinators, kodeBacaRes, kategoriRes, periodsRes] =
    await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
          coordinatorId: users.coordinatorId,
          isActive: users.isActive,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.role, "petugas"))
        .orderBy(asc(users.name)),
      db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
          isActive: users.isActive,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.role, "koordinator"))
        .orderBy(asc(users.name)),
      pool.query<{ kode_baca: string }>(
        `SELECT DISTINCT kode_baca FROM customers WHERE deleted_at IS NULL AND kode_baca IS NOT NULL AND kode_baca <> '' ORDER BY kode_baca ASC`
      ),
      pool.query<{ kategori: string }>(
        `SELECT DISTINCT kategori FROM arrears WHERE kategori IS NOT NULL AND kategori <> '' ORDER BY kategori ASC`
      ),
      pool.query<{ bl_akhir: string }>(
        `SELECT DISTINCT trim(bl_akhir) AS bl_akhir FROM arrears ORDER BY trim(bl_akhir) DESC`
      ),
    ]);

  return {
    officers: officers.map((o) => ({
      id: o.id,
      name: o.name,
      username: o.username,
      coordinatorId: o.coordinatorId,
      isActive: o.isActive && o.deletedAt === null,
    })),
    coordinators: coordinators.map((c) => ({
      id: c.id,
      name: c.name,
      username: c.username,
      isActive: c.isActive && c.deletedAt === null,
    })),
    kodeBacaList: kodeBacaRes.rows.map((r) => r.kode_baca),
    kategoriList: kategoriRes.rows.map((r) => r.kategori),
    periods: periodsRes.rows.map((r) => r.bl_akhir),
  };
}

/**
 * Ambil profil lengkap pelanggan, tunggakan lintas periode, laporan + foto,
 * petugas tujuan pemindahan sesuai role, dan ringkasan audit (khusus superuser/admin).
 */
export async function getCustomerDetail(
  actor: AuthenticatedUser,
  customerId: number
) {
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
      taggedAt: customers.taggedAt,
      nikEncrypted: customers.nikEncrypted,
      phone1: customers.phone1,
      phone2: customers.phone2,
      deletedAt: customers.deletedAt,
    })
    .from(customers)
    .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)))
    .limit(1);

  if (!customer) {
    return null;
  }

  const officerUser = alias(users, "officer_user");
  const coordinatorUser = alias(users, "coordinator_user");

  const arrearsRows = await db
    .select({
      id: arrears.id,
      batchId: arrears.batchId,
      batchFileName: importBatches.fileName,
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
      officerId: officerUser.id,
      officerName: officerUser.name,
      officerUsername: officerUser.username,
      officerIsActive: officerUser.isActive,
      officerDeletedAt: officerUser.deletedAt,
      coordinatorId: officerUser.coordinatorId,
      coordinatorName: coordinatorUser.name,
    })
    .from(arrears)
    .innerJoin(importBatches, eq(arrears.batchId, importBatches.id))
    .innerJoin(officerUser, eq(arrears.officerId, officerUser.id))
    .leftJoin(coordinatorUser, eq(officerUser.coordinatorId, coordinatorUser.id))
    .where(eq(arrears.customerId, customer.id))
    .orderBy(desc(arrears.blAkhir), desc(arrears.id));

  const arrearsIds = arrearsRows.map((a) => a.id);
  const arrearsPeriodById = new Map<number, string>(
    arrearsRows.map((a) => [a.id, a.blAkhir.trim()])
  );

  // Tentukan izin unmask NIK dari baris arrears yang sudah diambil
  const canUnmaskNik =
    actor.role === "superuser" ||
    actor.role === "admin" ||
    (actor.role === "koordinator" &&
      arrearsRows.some((a) => a.coordinatorId === actor.id));

  // Ambil daftar petugas aktif yang diizinkan untuk dialog Pindahkan Petugas
  const reassignConditions = [
    eq(users.role, "petugas"),
    eq(users.isActive, true),
    isNull(users.deletedAt),
  ];
  if (actor.role === "koordinator") {
    reassignConditions.push(eq(users.coordinatorId, actor.id));
  }

  const reassignCoord = alias(users, "reassign_coord");
  const reassignableOfficers = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      coordinatorId: users.coordinatorId,
      coordinatorName: reassignCoord.name,
    })
    .from(users)
    .leftJoin(reassignCoord, eq(users.coordinatorId, reassignCoord.id))
    .where(and(...reassignConditions))
    .orderBy(asc(users.name));

  // Ambil riwayat laporan & foto (bila ada)
  const reporterUser = alias(users, "reporter_user");
  const reviewerUser = alias(users, "reviewer_user");

  const reportRows =
    arrearsIds.length > 0
      ? await db
          .select({
            id: reports.id,
            arrearsId: reports.arrearsId,
            officerId: reports.officerId,
            officerName: reporterUser.name,
            stage: reports.stage,
            status: reports.status,
            submittedPhone1: reports.submittedPhone1,
            submittedPhone2: reports.submittedPhone2,
            note: reports.note,
            latitude: reports.latitude,
            longitude: reports.longitude,
            distanceM: reports.distanceM,
            capturedAt: reports.capturedAt,
            receivedAt: reports.receivedAt,
            reviewStatus: reports.reviewStatus,
            reviewedBy: reports.reviewedBy,
            reviewerName: reviewerUser.name,
            reviewedAt: reports.reviewedAt,
            reviewNote: reports.reviewNote,
          })
          .from(reports)
          .innerJoin(reporterUser, eq(reports.officerId, reporterUser.id))
          .leftJoin(reviewerUser, eq(reports.reviewedBy, reviewerUser.id))
          .where(inArray(reports.arrearsId, arrearsIds))
          .orderBy(desc(reports.capturedAt), desc(reports.receivedAt))
      : [];

  const reportIds = reportRows.map((r) => r.id);
  const photoRows =
    reportIds.length > 0
      ? await db
          .select({
            reportId: reportPhotos.reportId,
            slot: reportPhotos.slot,
            latitude: reportPhotos.latitude,
            longitude: reportPhotos.longitude,
            capturedAt: reportPhotos.capturedAt,
          })
          .from(reportPhotos)
          .where(inArray(reportPhotos.reportId, reportIds))
          .orderBy(asc(reportPhotos.slot))
      : [];

  const photosByReport = new Map<
    string,
    Array<{
      reportId: string;
      slot: number;
      url: string;
      latitude: number;
      longitude: number;
      capturedAt: string;
    }>
  >();

  for (const photo of photoRows) {
    const list = photosByReport.get(photo.reportId) ?? [];
    list.push({
      reportId: photo.reportId,
      slot: photo.slot,
      url: `/api/reports/${photo.reportId}/photos/${photo.slot}`,
      latitude: photo.latitude,
      longitude: photo.longitude,
      capturedAt: photo.capturedAt.toISOString(),
    });
    photosByReport.set(photo.reportId, list);
  }

  // Ringkasan audit logs khusus superuser & admin
  let customerAuditLogs: Array<{
    id: number;
    actorName: string;
    actorUsername: string;
    actorRole: UserRole;
    action: AuditAction;
    entity: string;
    entityId: string;
    beforeData: Record<string, unknown> | null;
    afterData: Record<string, unknown> | null;
    createdAt: string;
  }> | null = null;

  if (actor.role === "superuser" || actor.role === "admin") {
    const entityFilters = [
      and(
        eq(auditLogs.entity, "customers"),
        eq(auditLogs.entityId, String(customer.id))
      ),
    ];
    if (arrearsIds.length > 0) {
      entityFilters.push(
        and(
          eq(auditLogs.entity, "arrears"),
          inArray(
            auditLogs.entityId,
            arrearsIds.map((id) => String(id))
          )
        )
      );
    }
    if (reportIds.length > 0) {
      entityFilters.push(
        and(
          eq(auditLogs.entity, "reports"),
          inArray(auditLogs.entityId, reportIds)
        )
      );
    }

    const logRows = await db
      .select({
        id: auditLogs.id,
        actorName: users.name,
        actorUsername: users.username,
        actorRole: users.role,
        action: auditLogs.action,
        entity: auditLogs.entity,
        entityId: auditLogs.entityId,
        beforeData: auditLogs.beforeData,
        afterData: auditLogs.afterData,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .innerJoin(users, eq(auditLogs.actorId, users.id))
      .where(or(...entityFilters))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(30);

    customerAuditLogs = logRows.map((l) => ({
      id: l.id,
      actorName: l.actorName,
      actorUsername: l.actorUsername,
      actorRole: l.actorRole,
      action: l.action as AuditAction,
      entity: l.entity,
      entityId: l.entityId,
      beforeData: l.beforeData,
      afterData: l.afterData,
      createdAt: l.createdAt.toISOString(),
    }));
  }

  const hasTagged = customer.taggedLat !== null && customer.taggedLng !== null;
  const hasSource = customer.sourceLat !== null && customer.sourceLng !== null;
  const activeCoordinate = hasTagged
    ? {
        lat: customer.taggedLat as number,
        lng: customer.taggedLng as number,
        source: "tagged" as const,
        taggedAt: customer.taggedAt ? customer.taggedAt.toISOString() : null,
      }
    : hasSource
      ? {
          lat: customer.sourceLat as number,
          lng: customer.sourceLng as number,
          source: "source" as const,
          taggedAt: null,
        }
      : null;

  return {
    customer: {
      id: customer.id,
      idpel: customer.idpel,
      name: customer.name,
      address: customer.address,
      gol: customer.gol,
      tarif: customer.tarif,
      daya: customer.daya,
      noRbm: customer.noRbm,
      gardu: customer.gardu,
      kodeBaca: customer.kodeBaca,
      hariBaca: customer.hariBaca,
      sourceLat: customer.sourceLat,
      sourceLng: customer.sourceLng,
      taggedLat: customer.taggedLat,
      taggedLng: customer.taggedLng,
      taggedAt: customer.taggedAt ? customer.taggedAt.toISOString() : null,
      activeCoordinate,
      phone1: customer.phone1,
      phone2: customer.phone2,
      hasNik: Boolean(customer.nikEncrypted),
      maskedNik: safeMaskEncryptedNik(customer.nikEncrypted),
      canUnmaskNik,
    },
    arrears: arrearsRows.map((a) => {
      const isOwnedByTeam = canManageArrearsByCoordinator(actor, a.coordinatorId);
      return {
        id: a.id,
        batchId: a.batchId,
        batchFileName: a.batchFileName,
        blAwal: a.blAwal.trim(),
        blAkhir: a.blAkhir.trim(),
        lbr: a.lbr,
        rptag: a.rptag,
        rpbk: a.rpbk,
        total: a.total,
        cluster2: a.cluster2,
        cluster3: a.cluster3,
        kategori: a.kategori,
        stage: a.stage,
        firstInputAt: a.firstInputAt ? a.firstInputAt.toISOString() : null,
        paidAt: a.paidAt ? a.paidAt.toISOString() : null,
        officerId: a.officerId,
        officerName: a.officerName,
        officerUsername: a.officerUsername,
        officerIsActive: a.officerIsActive && a.officerDeletedAt === null,
        coordinatorId: a.coordinatorId,
        coordinatorName: a.coordinatorName,
        isOwnedByTeam,
        canReassign: isOwnedByTeam,
      };
    }),
    reassignableOfficers,
    reports: reportRows.map((r) => ({
      id: r.id,
      arrearsId: r.arrearsId,
      blAkhir: arrearsPeriodById.get(r.arrearsId) ?? null,
      officerId: r.officerId,
      officerName: r.officerName,
      stage: r.stage,
      status: r.status,
      submittedPhone1: r.submittedPhone1,
      submittedPhone2: r.submittedPhone2,
      note: r.note,
      latitude: r.latitude,
      longitude: r.longitude,
      distanceM: r.distanceM,
      capturedAt: r.capturedAt.toISOString(),
      receivedAt: r.receivedAt.toISOString(),
      reviewStatus: r.reviewStatus,
      reviewedBy: r.reviewedBy,
      reviewerName: r.reviewerName,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      reviewNote: r.reviewNote,
      photos: photosByReport.get(r.id) ?? [],
    })),
    auditLogs: customerAuditLogs,
    meta: {
      currentUserId: actor.id,
      currentUserRole: actor.role,
    },
  };
}
