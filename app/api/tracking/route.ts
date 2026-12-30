import { and, asc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  anomalies,
  arrears,
  attendances,
  customers,
  locationPoints,
  offices,
  users,
} from "@/db/schema";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { resolveCustomerCoordinate } from "@/lib/mobile/geo";
import { getOperationalSettings } from "@/lib/settings/config";
import { getWibDateString, getWibDayBoundsUtc } from "@/lib/time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CUSTOMER_POINTS = 150;
const MAX_ROUTE_POINTS_PER_OFFICER_ALL = 500;
const MAX_ROUTE_POINTS_SELECTED = 2000;

export type TrackingStatus =
  | "online"
  | "sinyal_hilang"
  | "belum_absen"
  | "sudah_pulang";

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
  const now = new Date();
  const todayWib = getWibDateString(now);

  const rawDate = url.searchParams.get("date")?.trim() || todayWib;
  if (!DATE_REGEX.test(rawDate)) {
    return NextResponse.json(
      { error: "Parameter date harus berformat YYYY-MM-DD (WIB)." },
      { status: 400 }
    );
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

  const includeCustomerPoints =
    url.searchParams.get("includeCustomerPoints") === "true" ||
    url.searchParams.get("includeCustomerPoints") === "1";

  // Jika koordinator dalam mode `mine`, paksa coordinatorId = user.id
  const effectiveCoordinatorId =
    user.role === "koordinator" && scope === "mine"
      ? user.id
      : requestedCoordinatorId;

  try {
    const { startUtc, endUtc } = getWibDayBoundsUtc(rawDate);
    const [config, officeRows, coordinatorRows] = await Promise.all([
      getOperationalSettings(),
      db
        .select({
          id: offices.id,
          name: offices.name,
          latitude: offices.latitude,
          longitude: offices.longitude,
          radiusM: offices.radiusM,
        })
        .from(offices)
        .orderBy(asc(offices.name)),
      db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
        })
        .from(users)
        .where(eq(users.role, "koordinator")),
    ]);

    const officeMap = new Map(officeRows.map((o) => [o.id, o]));
    const coordinatorMap = new Map(coordinatorRows.map((c) => [c.id, c]));

    const officerConditions = [
      eq(users.role, "petugas"),
      eq(users.isActive, true),
      isNull(users.deletedAt),
    ];
    if (effectiveCoordinatorId !== null) {
      officerConditions.push(eq(users.coordinatorId, effectiveCoordinatorId));
    }
    if (requestedOfficerId !== null) {
      officerConditions.push(eq(users.id, requestedOfficerId));
    }

    const officerRows = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        coordinatorId: users.coordinatorId,
        officeId: users.officeId,
      })
      .from(users)
      .where(and(...officerConditions))
      .orderBy(asc(users.name), asc(users.id));

    const officerIds = officerRows.map((o) => o.id);

    const attendanceByOfficerId = new Map<
      number,
      {
        id: number;
        officerId: number;
        workDate: string;
        checkInAt: Date;
        checkOutAt: Date | null;
        latitude: number;
        longitude: number;
        distanceM: number;
      }
    >();

    const pointsByAttendanceId = new Map<
      number,
      Array<{
        id: number;
        latitude: number;
        longitude: number;
        accuracyM: number | null;
        recordedAt: Date;
      }>
    >();

    const activeAnomaliesByOfficerId = new Map<number, number>();

    if (officerIds.length > 0) {
      const [dayAttendances, dayAnomalies] = await Promise.all([
        db
          .select({
            id: attendances.id,
            officerId: attendances.officerId,
            workDate: attendances.workDate,
            checkInAt: attendances.checkInAt,
            checkOutAt: attendances.checkOutAt,
            latitude: attendances.latitude,
            longitude: attendances.longitude,
            distanceM: attendances.distanceM,
          })
          .from(attendances)
          .where(
            and(
              eq(attendances.workDate, rawDate),
              inArray(attendances.officerId, officerIds)
            )
          ),
        db
          .select({
            officerId: anomalies.officerId,
          })
          .from(anomalies)
          .where(
            and(
              inArray(anomalies.officerId, officerIds),
              isNull(anomalies.handledAt),
              gte(anomalies.startedAt, startUtc),
              lte(anomalies.startedAt, endUtc)
            )
          ),
      ]);

      for (const att of dayAttendances) {
        attendanceByOfficerId.set(att.officerId, att);
      }

      for (const an of dayAnomalies) {
        activeAnomaliesByOfficerId.set(
          an.officerId,
          (activeAnomaliesByOfficerId.get(an.officerId) ?? 0) + 1
        );
      }

      const attendanceIds = dayAttendances.map((a) => a.id);
      if (attendanceIds.length > 0) {
        const rawPoints = await db
          .select({
            id: locationPoints.id,
            attendanceId: locationPoints.attendanceId,
            latitude: locationPoints.latitude,
            longitude: locationPoints.longitude,
            accuracyM: locationPoints.accuracyM,
            recordedAt: locationPoints.recordedAt,
          })
          .from(locationPoints)
          .where(
            and(
              inArray(locationPoints.attendanceId, attendanceIds),
              eq(locationPoints.isMock, false)
            )
          )
          .orderBy(
            asc(locationPoints.attendanceId),
            asc(locationPoints.recordedAt),
            asc(locationPoints.id)
          );

        for (const pt of rawPoints) {
          const list = pointsByAttendanceId.get(pt.attendanceId) ?? [];
          list.push(pt);
          pointsByAttendanceId.set(pt.attendanceId, list);
        }
      }
    }

    const signalLostMs = config.signalLostMinutes * 60_000;
    const maxRoutePoints =
      requestedOfficerId !== null
        ? MAX_ROUTE_POINTS_SELECTED
        : MAX_ROUTE_POINTS_PER_OFFICER_ALL;

    const summary = {
      total: officerRows.length,
      online: 0,
      sinyalHilang: 0,
      belumAbsen: 0,
      sudahPulang: 0,
    };

    const trackedOfficers = officerRows.map((officer) => {
      const office = officer.officeId ? officeMap.get(officer.officeId) : null;
      const coordinator = officer.coordinatorId
        ? coordinatorMap.get(officer.coordinatorId)
        : null;
      const att = attendanceByOfficerId.get(officer.id) ?? null;
      const allPoints = att ? pointsByAttendanceId.get(att.id) ?? [] : [];
      const latestPoint =
        allPoints.length > 0 ? allPoints[allPoints.length - 1] : null;

      let lastPosition: {
        latitude: number;
        longitude: number;
        accuracyM: number | null;
        recordedAt: string;
        source: "location_points" | "attendance";
      } | null = null;

      if (latestPoint) {
        lastPosition = {
          latitude: latestPoint.latitude,
          longitude: latestPoint.longitude,
          accuracyM: latestPoint.accuracyM,
          recordedAt: latestPoint.recordedAt.toISOString(),
          source: "location_points",
        };
      } else if (att) {
        lastPosition = {
          latitude: att.latitude,
          longitude: att.longitude,
          accuracyM: null,
          recordedAt: att.checkInAt.toISOString(),
          source: "attendance",
        };
      }

      let trackingStatus: TrackingStatus = "belum_absen";
      let minutesSinceLastPoint: number | null = null;

      if (!att) {
        trackingStatus = "belum_absen";
        summary.belumAbsen++;
      } else if (att.checkOutAt !== null) {
        trackingStatus = "sudah_pulang";
        summary.sudahPulang++;
        const refMs = latestPoint
          ? latestPoint.recordedAt.getTime()
          : att.checkInAt.getTime();
        minutesSinceLastPoint = Math.max(
          0,
          Math.round((now.getTime() - refMs) / 60_000)
        );
      } else {
        const refMs = latestPoint
          ? latestPoint.recordedAt.getTime()
          : att.checkInAt.getTime();
        const elapsedMs = now.getTime() - refMs;
        minutesSinceLastPoint = Math.max(0, Math.round(elapsedMs / 60_000));
        if (elapsedMs > signalLostMs) {
          trackingStatus = "sinyal_hilang";
          summary.sinyalHilang++;
        } else {
          trackingStatus = "online";
          summary.online++;
        }
      }

      const slicedPoints =
        allPoints.length > maxRoutePoints
          ? allPoints.slice(allPoints.length - maxRoutePoints)
          : allPoints;

      const isOwnedByTeam =
        user.role !== "koordinator" || officer.coordinatorId === user.id;

      return {
        officerId: officer.id,
        officerName: officer.name,
        officerUsername: officer.username,
        coordinatorId: officer.coordinatorId,
        coordinatorName: coordinator?.name ?? null,
        officeId: officer.officeId,
        officeName: office?.name ?? null,
        officeLatitude: office?.latitude ?? null,
        officeLongitude: office?.longitude ?? null,
        officeRadiusM: office?.radiusM ?? config.attendanceRadiusM,
        isOwnedByTeam,
        trackingStatus,
        minutesSinceLastPoint,
        activeAnomaliesCount: activeAnomaliesByOfficerId.get(officer.id) ?? 0,
        pointCount: allPoints.length,
        attendance: att
          ? {
              id: att.id,
              workDate: att.workDate,
              checkInAt: att.checkInAt.toISOString(),
              checkOutAt: att.checkOutAt ? att.checkOutAt.toISOString() : null,
              latitude: att.latitude,
              longitude: att.longitude,
              distanceM: att.distanceM,
            }
          : null,
        lastPosition,
        routePoints: slicedPoints.map((pt) => ({
          id: pt.id,
          latitude: pt.latitude,
          longitude: pt.longitude,
          accuracyM: pt.accuracyM,
          recordedAt: pt.recordedAt.toISOString(),
        })),
      };
    });

    // Opsional ringan: titik pelanggan terkait petugas yang tampil
    let customerPoints: Array<{
      customerId: number;
      idpel: string;
      name: string;
      officerId: number;
      stage: "pratul" | "tul";
      total: number;
      latitude: number;
      longitude: number;
      coordSource: "tagged" | "source";
    }> = [];

    if (includeCustomerPoints && officerIds.length > 0) {
      const custRows = await db
        .select({
          customerId: customers.id,
          idpel: customers.idpel,
          name: customers.name,
          sourceLat: customers.sourceLat,
          sourceLng: customers.sourceLng,
          taggedLat: customers.taggedLat,
          taggedLng: customers.taggedLng,
          taggedAt: customers.taggedAt,
          officerId: arrears.officerId,
          stage: arrears.stage,
          total: arrears.total,
        })
        .from(arrears)
        .innerJoin(customers, eq(arrears.customerId, customers.id))
        .where(
          and(
            inArray(arrears.officerId, officerIds),
            isNull(customers.deletedAt),
            or(
              and(
                gte(customers.taggedLat, -90),
                lte(customers.taggedLat, 90)
              ),
              and(
                gte(customers.sourceLat, -90),
                lte(customers.sourceLat, 90)
              )
            )
          )
        )
        .limit(MAX_CUSTOMER_POINTS);

      const seenCustomerIds = new Set<number>();
      customerPoints = [];
      for (const row of custRows) {
        if (seenCustomerIds.has(row.customerId)) continue;
        const coord = resolveCustomerCoordinate({
          taggedLat: row.taggedLat,
          taggedLng: row.taggedLng,
          taggedAt: row.taggedAt,
          sourceLat: row.sourceLat,
          sourceLng: row.sourceLng,
        });
        if (!coord) continue;
        seenCustomerIds.add(row.customerId);
        customerPoints.push({
          customerId: row.customerId,
          idpel: row.idpel,
          name: row.name,
          officerId: row.officerId,
          stage: row.stage,
          total: row.total,
          latitude: coord.latitude,
          longitude: coord.longitude,
          coordSource: coord.source,
        });
      }
    }

    return NextResponse.json(
      {
        date: rawDate,
        scope,
        generatedAt: now.toISOString(),
        thresholds: {
          signalLostMinutes: config.signalLostMinutes,
          idleMinutes: config.idleMinutes,
          idleRadiusM: config.idleRadiusM,
        },
        offices: officeRows,
        summary,
        officers: trackedOfficers,
        customerPoints,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat data tracking petugas:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat data peta & tracking." },
      { status: 500 }
    );
  }
}
