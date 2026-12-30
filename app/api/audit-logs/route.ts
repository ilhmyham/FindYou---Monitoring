import { and, asc, count, desc, eq, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import { getWibDayBoundsUtc } from "@/lib/time";

const ALLOWED_PAGE_SIZES = [25, 50, 100];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const actorIdParam = searchParams.get("actorId")?.trim();
  const actionParam = searchParams.get("action")?.trim();
  const entityParam = searchParams.get("entity")?.trim();
  const dateFrom = searchParams.get("dateFrom")?.trim();
  const dateTo = searchParams.get("dateTo")?.trim();
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = ALLOWED_PAGE_SIZES.includes(rawPageSize) ? rawPageSize : 25;

  const conditions = [];

  if (actorIdParam && actorIdParam !== "all") {
    const actorId = Number(actorIdParam);
    if (Number.isInteger(actorId) && actorId > 0) {
      conditions.push(eq(auditLogs.actorId, actorId));
    }
  }

  if (
    actionParam === "create" ||
    actionParam === "update" ||
    actionParam === "delete" ||
    actionParam === "read" ||
    actionParam === "unmask" ||
    actionParam === "export"
  ) {
    conditions.push(eq(auditLogs.action, actionParam));
  }

  if (entityParam && entityParam !== "all") {
    conditions.push(eq(auditLogs.entity, entityParam));
  }

  if (dateFrom && DATE_REGEX.test(dateFrom)) {
    const { startUtc } = getWibDayBoundsUtc(dateFrom);
    conditions.push(gte(auditLogs.createdAt, startUtc));
  }

  if (dateTo && DATE_REGEX.test(dateTo)) {
    const { endUtc } = getWibDayBoundsUtc(dateTo);
    conditions.push(lte(auditLogs.createdAt, endUtc));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [{ total }] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(whereClause);

  const rows = await db
    .select({
      id: auditLogs.id,
      actorId: auditLogs.actorId,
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
    .where(whereClause)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const actors = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
    })
    .from(users)
    .orderBy(asc(users.name));

  const entityRows = await db
    .selectDistinct({ entity: auditLogs.entity })
    .from(auditLogs)
    .orderBy(asc(auditLogs.entity));

  return NextResponse.json({
    data: rows,
    pagination: {
      page,
      pageSize,
      total: Number(total),
      totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)),
    },
    filters: {
      actors,
      entities: entityRows.map((r) => r.entity),
    },
  });
}
