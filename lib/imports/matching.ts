import { and, asc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { officerAliases, users } from "@/db/schema";
import type { ActiveOfficerOption } from "@/lib/imports/constants";
import { normalizePersonKey } from "@/lib/imports/parser";

/**
 * Ambil semua akun petugas yang aktif (tidak soft-deleted) beserta nama koordinatornya,
 * serta map alias petugas dari tabel officer_aliases.
 */
export async function loadOfficerMatchingContext(): Promise<{
  activeOfficers: ActiveOfficerOption[];
  aliasMap: Map<string, number>;
}> {
  const coordinators = alias(users, "coordinators");

  const [officerRows, aliasRows] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        coordinatorId: users.coordinatorId,
        coordinatorName: coordinators.name,
        coordinatorUsername: coordinators.username,
      })
      .from(users)
      .leftJoin(coordinators, eq(users.coordinatorId, coordinators.id))
      .where(
        and(
          eq(users.role, "petugas"),
          eq(users.isActive, true),
          isNull(users.deletedAt)
        )
      )
      .orderBy(asc(users.name)),
    db
      .select({
        alias: officerAliases.alias,
        userId: officerAliases.userId,
      })
      .from(officerAliases),
  ]);

  const activeOfficerIds = new Set(officerRows.map((o) => o.id));
  const aliasMap = new Map<string, number>();

  for (const row of aliasRows) {
    if (!activeOfficerIds.has(row.userId)) continue;
    const key = normalizePersonKey(row.alias);
    if (key) {
      aliasMap.set(key, row.userId);
    }
  }

  return {
    activeOfficers: officerRows,
    aliasMap,
  };
}
