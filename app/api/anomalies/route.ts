import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  anomalies,
  anomalyTypeEnum,
  users,
  type AnomalyType,
} from "@/db/schema";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { getWibDayBoundsUtc } from "@/lib/time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_PAGE_SIZES = [25, 50, 100];
const VALID_ANOMALY_TYPES = new Set<string>(anomalyTypeEnum.enumValues);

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

  const rawType = url.searchParams.get("type")?.trim() || "all";
  if (rawType !== "all" && !VALID_ANOMALY_TYPES.has(rawType)) {
    return NextResponse.json(
      { error: "Parameter type anomali tidak valid." },
      { status: 400 }
    );
  }

  const rawStatus = url.searchParams.get("status")?.trim() || "semua";
  if (!["semua", "belum_ditangani", "sudah_ditangani"].includes(rawStatus)) {
    return NextResponse.json(
      {
        error:
          "Parameter status tidak valid (pilih semua, belum_ditangani, atau sudah_ditangani).",
      },
      { status: 400 }
    );
  }

  const rawDateFrom = url.searchParams.get("dateFrom")?.trim() || "";
  const rawDateTo = url.searchParams.get("dateTo")?.trim() || "";
  if (rawDateFrom && !DATE_REGEX.test(rawDateFrom)) {
    return NextResponse.json(
      { error: "Format dateFrom harus YYYY-MM-DD (WIB)." },
      { status: 400 }
    );
  }
  if (rawDateTo && !DATE_REGEX.test(rawDateTo)) {
    return NextResponse.json(
      { error: "Format dateTo harus YYYY-MM-DD (WIB)." },
      { status: 400 }
    );
  }
  if (rawDateFrom && rawDateTo && rawDateFrom > rawDateTo) {
    return NextResponse.json(
      { error: "dateFrom tidak boleh lebih besar dari dateTo." },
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

  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(url.searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = VALID_PAGE_SIZES.includes(rawPageSize) ? rawPageSize : 25;

  const effectiveCoordinatorId =
    user.role === "koordinator" && scope === "mine"
      ? user.id
      : requestedCoordinatorId;

  try {
    // Kondisi dasar (tanpa filter type & status) untuk kartu ringkasan hitungan
    const baseConditions = [];
    if (effectiveCoordinatorId !== null) {
      baseConditions.push(eq(users.coordinatorId, effectiveCoordinatorId));
    }
    if (requestedOfficerId !== null) {
      baseConditions.push(eq(anomalies.officerId, requestedOfficerId));
    }
    if (rawDateFrom) {
      baseConditions.push(
        gte(anomalies.startedAt, getWibDayBoundsUtc(rawDateFrom).startUtc)
      );
    }
    if (rawDateTo) {
      baseConditions.push(
        lte(anomalies.startedAt, getWibDayBoundsUtc(rawDateTo).endUtc)
      );
    }

    const baseWhere =
      baseConditions.length > 0 ? and(...baseConditions) : undefined;

    const listConditions = [...baseConditions];
    if (rawType !== "all") {
      listConditions.push(eq(anomalies.type, rawType as AnomalyType));
    }
    if (rawStatus === "belum_ditangani") {
      listConditions.push(isNull(anomalies.handledAt));
    } else if (rawStatus === "sudah_ditangani") {
      listConditions.push(isNotNull(anomalies.handledAt));
    }

    const listWhere =
      listConditions.length > 0 ? and(...listConditions) : undefined;

    const [typeAggRows, [{ total }], coordinatorRows] = await Promise.all([
      db
        .select({
          type: anomalies.type,
          totalCount: count(),
          unhandledCount: sql<number>`count(*) filter (where ${anomalies.handledAt} is null)`,
        })
        .from(anomalies)
        .innerJoin(users, eq(anomalies.officerId, users.id))
        .where(baseWhere)
        .groupBy(anomalies.type),
      db
        .select({ total: count() })
        .from(anomalies)
        .innerJoin(users, eq(anomalies.officerId, users.id))
        .where(listWhere),
      db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.role, "koordinator")),
    ]);

    const countsByType = Object.fromEntries(
      anomalyTypeEnum.enumValues.map((t) => [t, { total: 0, unhandled: 0 }])
    ) as Record<AnomalyType, { total: number; unhandled: number }>;

    let totalAll = 0;
    let totalUnhandled = 0;
    for (const row of typeAggRows) {
      const tCount = Number(row.totalCount);
      const uCount = Number(row.unhandledCount);
      countsByType[row.type] = { total: tCount, unhandled: uCount };
      totalAll += tCount;
      totalUnhandled += uCount;
    }

    const totalNum = Number(total);
    const totalPages = Math.max(1, Math.ceil(totalNum / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = await db
      .select({
        id: anomalies.id,
        officerId: anomalies.officerId,
        officerName: users.name,
        officerUsername: users.username,
        coordinatorId: users.coordinatorId,
        type: anomalies.type,
        startedAt: anomalies.startedAt,
        detail: anomalies.detail,
        handledBy: anomalies.handledBy,
        handledAt: anomalies.handledAt,
        note: anomalies.note,
      })
      .from(anomalies)
      .innerJoin(users, eq(anomalies.officerId, users.id))
      .where(listWhere)
      .orderBy(desc(anomalies.startedAt), desc(anomalies.id))
      .limit(pageSize)
      .offset(offset);

    const handlerIds = Array.from(
      new Set(
        rows
          .map((r) => r.handledBy)
          .filter((id): id is number => id !== null && id !== undefined)
      )
    );

    const handlerMap = new Map<number, string>();
    if (handlerIds.length > 0) {
      const handlerRows = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, handlerIds));
      for (const h of handlerRows) {
        handlerMap.set(h.id, h.name);
      }
    }

    const coordinatorMap = new Map(coordinatorRows.map((c) => [c.id, c.name]));

    const items = rows.map((row) => {
      const isOwnedByTeam =
        user.role !== "koordinator" || row.coordinatorId === user.id;
      const isHandled = row.handledAt !== null;
      return {
        id: row.id,
        officerId: row.officerId,
        officerName: row.officerName,
        officerUsername: row.officerUsername,
        coordinatorId: row.coordinatorId,
        coordinatorName: row.coordinatorId
          ? coordinatorMap.get(row.coordinatorId) ?? null
          : null,
        type: row.type,
        startedAt: row.startedAt.toISOString(),
        detail: row.detail ?? {},
        handledBy: row.handledBy,
        handlerName: row.handledBy ? handlerMap.get(row.handledBy) ?? null : null,
        handledAt: row.handledAt ? row.handledAt.toISOString() : null,
        note: row.note,
        isHandled,
        isOwnedByTeam,
        canHandle: !isHandled && isOwnedByTeam,
      };
    });

    return NextResponse.json(
      {
        data: items,
        countsByType,
        statusCounts: {
          unhandled: totalUnhandled,
          handled: Math.max(0, totalAll - totalUnhandled),
          total: totalAll,
        },
        scope,
        pagination: {
          page: safePage,
          pageSize,
          total: totalNum,
          totalPages,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat daftar anomali:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat data anomali." },
      { status: 500 }
    );
  }
}
