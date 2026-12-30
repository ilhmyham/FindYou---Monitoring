import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  anomalies,
  attendances,
  locationPoints,
  offices,
  users,
} from "@/db/schema";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { getOperationalSettings } from "@/lib/settings/config";
import { getWibDateString, getWibDayBoundsUtc } from "@/lib/time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_PAGE_SIZES = [25, 50, 100];

function parsePositiveInt(raw: string | null): number | null {
  if (!raw || raw.trim() === "" || raw === "all") return null;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n <= 0) return Number.NaN;
  return n;
}

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const user = guard.session.user;
  const url = new URL(request.url);
  const todayWib = getWibDateString();

  const allDates =
    url.searchParams.get("allDates") === "true" ||
    url.searchParams.get("allDates") === "1";

  const rawDateFrom = url.searchParams.get("dateFrom")?.trim() || "";
  const rawDateTo = url.searchParams.get("dateTo")?.trim() || "";

  let dateFrom: string | null = null;
  let dateTo: string | null = null;

  if (!allDates) {
    dateFrom = rawDateFrom || todayWib;
    dateTo = rawDateTo || dateFrom;
    if (!DATE_REGEX.test(dateFrom) || !DATE_REGEX.test(dateTo)) {
      return NextResponse.json(
        { error: "Format dateFrom dan dateTo harus YYYY-MM-DD (WIB)." },
        { status: 400 }
      );
    }
    if (dateFrom > dateTo) {
      return NextResponse.json(
        { error: "Tanggal awal (dateFrom) tidak boleh lebih besar dari dateTo." },
        { status: 400 }
      );
    }
  }

  const rawScope = url.searchParams.get("scope")?.trim();
  const scope: "mine" | "all" =
    user.role === "koordinator"
      ? rawScope === "all"
        ? "all"
        : "mine"
      : "all";

  const requestedCoordinatorId = parsePositiveInt(
    url.searchParams.get("coordinatorId")
  );
  if (Number.isNaN(requestedCoordinatorId)) {
    return NextResponse.json(
      { error: "Parameter coordinatorId tidak valid." },
      { status: 400 }
    );
  }

  const requestedOfficerId = parsePositiveInt(
    url.searchParams.get("officerId")
  );
  if (Number.isNaN(requestedOfficerId)) {
    return NextResponse.json(
      { error: "Parameter officerId tidak valid." },
      { status: 400 }
    );
  }

  const rawStatus = url.searchParams.get("status")?.trim() || "all";
  if (!["all", "hadir", "belum_pulang", "tidak_absen"].includes(rawStatus)) {
    return NextResponse.json(
      {
        error:
          "Parameter status tidak valid (pilih all, hadir, belum_pulang, atau tidak_absen).",
      },
      { status: 400 }
    );
  }

  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(url.searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = VALID_PAGE_SIZES.includes(rawPageSize) ? rawPageSize : 25;

  const effectiveCoordinatorId =
    user.role === "koordinator" && scope === "mine"
      ? user.id
      : requestedCoordinatorId;

  const singleDate =
    !allDates && dateFrom && dateTo && dateFrom === dateTo ? dateFrom : null;

  try {
    const [config, coordinatorRows, officeRows] = await Promise.all([
      getOperationalSettings(),
      db
        .select({ id: users.id, name: users.name, username: users.username })
        .from(users)
        .where(eq(users.role, "koordinator")),
      db
        .select({
          id: offices.id,
          name: offices.name,
          latitude: offices.latitude,
          longitude: offices.longitude,
          radiusM: offices.radiusM,
        })
        .from(offices),
    ]);

    const coordinatorMap = new Map(coordinatorRows.map((c) => [c.id, c]));
    const officeMap = new Map(officeRows.map((o) => [o.id, o]));

    // Kondisi query tabel attendances
    const baseConditions = [eq(users.role, "petugas")];
    if (dateFrom) baseConditions.push(gte(attendances.workDate, dateFrom));
    if (dateTo) baseConditions.push(lte(attendances.workDate, dateTo));
    if (effectiveCoordinatorId !== null) {
      baseConditions.push(eq(users.coordinatorId, effectiveCoordinatorId));
    }
    if (requestedOfficerId !== null) {
      baseConditions.push(eq(attendances.officerId, requestedOfficerId));
    }

    const filteredConditions = [...baseConditions];
    if (rawStatus === "belum_pulang") {
      filteredConditions.push(isNull(attendances.checkOutAt));
    }

    // Ringkasan hitungan untuk bar stat (mengikuti filter tanggal & tim, tanpa status)
    const [summaryRow] = await db
      .select({
        totalRecords: count(),
        stillOnDuty: sql<number>`count(*) filter (where ${attendances.checkOutAt} is null)`,
        checkedOut: sql<number>`count(*) filter (where ${attendances.checkOutAt} is not null)`,
      })
      .from(attendances)
      .innerJoin(users, eq(attendances.officerId, users.id))
      .where(and(...baseConditions));

    // Daftar petugas aktif yang belum absen pada tanggal tunggal
    let absentOfficers: Array<{
      officerId: number;
      officerName: string;
      officerUsername: string;
      coordinatorId: number | null;
      coordinatorName: string | null;
      officeId: number | null;
      officeName: string | null;
      isOwnedByTeam: boolean;
    }> = [];

    if (singleDate) {
      const activeOfficerConds = [
        eq(users.role, "petugas"),
        eq(users.isActive, true),
        isNull(users.deletedAt),
      ];
      if (effectiveCoordinatorId !== null) {
        activeOfficerConds.push(eq(users.coordinatorId, effectiveCoordinatorId));
      }
      if (requestedOfficerId !== null) {
        activeOfficerConds.push(eq(users.id, requestedOfficerId));
      }

      const [activeOfficers, checkedInRows] = await Promise.all([
        db
          .select({
            id: users.id,
            name: users.name,
            username: users.username,
            coordinatorId: users.coordinatorId,
            officeId: users.officeId,
          })
          .from(users)
          .where(and(...activeOfficerConds))
          .orderBy(asc(users.name), asc(users.id)),
        db
          .select({ officerId: attendances.officerId })
          .from(attendances)
          .where(eq(attendances.workDate, singleDate)),
      ]);

      const checkedInSet = new Set(checkedInRows.map((r) => r.officerId));
      absentOfficers = activeOfficers
        .filter((o) => !checkedInSet.has(o.id))
        .map((o) => {
          const coord = o.coordinatorId
            ? coordinatorMap.get(o.coordinatorId)
            : null;
          const office = o.officeId ? officeMap.get(o.officeId) : null;
          return {
            officerId: o.id,
            officerName: o.name,
            officerUsername: o.username,
            coordinatorId: o.coordinatorId,
            coordinatorName: coord?.name ?? null,
            officeId: o.officeId,
            officeName: office?.name ?? null,
            isOwnedByTeam:
              user.role !== "koordinator" || o.coordinatorId === user.id,
          };
        });
    }

    // Jika status=tidak_absen, baris absensi kosong (fokus ke daftar absentOfficers)
    if (rawStatus === "tidak_absen") {
      return NextResponse.json(
        {
          data: [],
          pagination: {
            page: 1,
            pageSize,
            total: 0,
            totalPages: 1,
          },
          dateFrom,
          dateTo,
          allDates,
          singleDate,
          scope,
          absentOfficers,
          summary: {
            totalRecords: Number(summaryRow?.totalRecords ?? 0),
            stillOnDuty: Number(summaryRow?.stillOnDuty ?? 0),
            checkedOut: Number(summaryRow?.checkedOut ?? 0),
            absentCount: absentOfficers.length,
          },
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const [{ total }] = await db
      .select({ total: count() })
      .from(attendances)
      .innerJoin(users, eq(attendances.officerId, users.id))
      .where(and(...filteredConditions));

    const totalNum = Number(total);
    const totalPages = Math.max(1, Math.ceil(totalNum / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = await db
      .select({
        id: attendances.id,
        workDate: attendances.workDate,
        checkInAt: attendances.checkInAt,
        checkOutAt: attendances.checkOutAt,
        latitude: attendances.latitude,
        longitude: attendances.longitude,
        distanceM: attendances.distanceM,
        officerId: attendances.officerId,
        officerName: users.name,
        officerUsername: users.username,
        coordinatorId: users.coordinatorId,
        officeId: users.officeId,
      })
      .from(attendances)
      .innerJoin(users, eq(attendances.officerId, users.id))
      .where(and(...filteredConditions))
      .orderBy(
        desc(attendances.workDate),
        desc(attendances.checkInAt),
        desc(attendances.id)
      )
      .limit(pageSize)
      .offset(offset);

    const attendanceIds = rows.map((r) => r.id);
    const pointStatsMap = new Map<
      number,
      { count: number; firstAt: string | null; lastAt: string | null }
    >();

    if (attendanceIds.length > 0) {
      const pointStats = await db
        .select({
          attendanceId: locationPoints.attendanceId,
          ptCount: count(),
          firstAt: sql<Date | null>`min(${locationPoints.recordedAt})`,
          lastAt: sql<Date | null>`max(${locationPoints.recordedAt})`,
        })
        .from(locationPoints)
        .where(
          and(
            inArray(locationPoints.attendanceId, attendanceIds),
            eq(locationPoints.isMock, false)
          )
        )
        .groupBy(locationPoints.attendanceId);

      for (const ps of pointStats) {
        pointStatsMap.set(ps.attendanceId, {
          count: Number(ps.ptCount),
          firstAt: ps.firstAt ? new Date(ps.firstAt).toISOString() : null,
          lastAt: ps.lastAt ? new Date(ps.lastAt).toISOString() : null,
        });
      }
    }

    // Hitung jumlah anomali pada workDate yang sama untuk baris-baris di halaman ini
    const anomalyCountKey = (officerId: number, workDate: string) =>
      `${officerId}:${workDate}`;
    const anomalyCountMap = new Map<string, number>();

    if (rows.length > 0) {
      const uniqueOfficerIds = Array.from(new Set(rows.map((r) => r.officerId)));
      const workDates = rows.map((r) => r.workDate).sort();
      const minBound = getWibDayBoundsUtc(workDates[0]).startUtc;
      const maxBound = getWibDayBoundsUtc(workDates[workDates.length - 1]).endUtc;

      const anomalyRows = await db
        .select({
          officerId: anomalies.officerId,
          startedAt: anomalies.startedAt,
        })
        .from(anomalies)
        .where(
          and(
            inArray(anomalies.officerId, uniqueOfficerIds),
            gte(anomalies.startedAt, minBound),
            lte(anomalies.startedAt, maxBound)
          )
        );

      for (const an of anomalyRows) {
        const key = anomalyCountKey(an.officerId, getWibDateString(an.startedAt));
        anomalyCountMap.set(key, (anomalyCountMap.get(key) ?? 0) + 1);
      }
    }

    const items = rows.map((row) => {
      const office = row.officeId ? officeMap.get(row.officeId) : null;
      const coordinator = row.coordinatorId
        ? coordinatorMap.get(row.coordinatorId)
        : null;
      const allowedRadiusM =
        office && office.radiusM > 0 ? office.radiusM : config.attendanceRadiusM;
      const isOwnedByTeam =
        user.role !== "koordinator" || row.coordinatorId === user.id;
      const canViewPhoto = isOwnedByTeam;
      const ptStats = pointStatsMap.get(row.id) ?? {
        count: 0,
        firstAt: null,
        lastAt: null,
      };

      return {
        id: row.id,
        workDate: row.workDate,
        officerId: row.officerId,
        officerName: row.officerName,
        officerUsername: row.officerUsername,
        coordinatorId: row.coordinatorId,
        coordinatorName: coordinator?.name ?? null,
        officeId: row.officeId,
        officeName: office?.name ?? null,
        officeLatitude: office?.latitude ?? null,
        officeLongitude: office?.longitude ?? null,
        officeRadiusM: allowedRadiusM,
        checkInAt: row.checkInAt.toISOString(),
        checkOutAt: row.checkOutAt ? row.checkOutAt.toISOString() : null,
        latitude: row.latitude,
        longitude: row.longitude,
        distanceM: row.distanceM,
        isOutsideRadius: row.distanceM > allowedRadiusM,
        attendanceStatus: row.checkOutAt ? "sudah_pulang" : "belum_pulang",
        isOwnedByTeam,
        canViewPhoto,
        photoUrl: canViewPhoto ? `/api/attendance/${row.id}/photo` : null,
        locationPointCount: ptStats.count,
        firstPointAt: ptStats.firstAt,
        lastPointAt: ptStats.lastAt,
        anomaliesCount:
          anomalyCountMap.get(anomalyCountKey(row.officerId, row.workDate)) ?? 0,
      };
    });

    return NextResponse.json(
      {
        data: items,
        pagination: {
          page: safePage,
          pageSize,
          total: totalNum,
          totalPages,
        },
        dateFrom,
        dateTo,
        allDates,
        singleDate,
        scope,
        absentOfficers,
        summary: {
          totalRecords: Number(summaryRow?.totalRecords ?? 0),
          stillOnDuty: Number(summaryRow?.stillOnDuty ?? 0),
          checkedOut: Number(summaryRow?.checkedOut ?? 0),
          absentCount: absentOfficers.length,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat data absensi:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat data absensi." },
      { status: 500 }
    );
  }
}
