import { count, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { importBatches, users } from "@/db/schema";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";

export const runtime = "nodejs";

const ALLOWED_PAGE_SIZES = [10, 25, 50, 100];

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "10") || 10;
  const pageSize = ALLOWED_PAGE_SIZES.includes(rawPageSize) ? rawPageSize : 10;

  const [{ total }] = await db
    .select({ total: count() })
    .from(importBatches);

  const rows = await db
    .select({
      id: importBatches.id,
      fileName: importBatches.fileName,
      rowCount: importBatches.rowCount,
      createdAt: importBatches.createdAt,
      uploadedBy: importBatches.uploadedBy,
      uploadedByName: users.name,
      uploadedByUsername: users.username,
      uploadedByRole: users.role,
    })
    .from(importBatches)
    .innerJoin(users, eq(importBatches.uploadedBy, users.id))
    .orderBy(desc(importBatches.createdAt), desc(importBatches.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return NextResponse.json({
    data: rows,
    pagination: {
      page,
      pageSize,
      total: Number(total),
      totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)),
    },
  });
}
