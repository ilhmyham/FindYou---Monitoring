import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { offices } from "@/db/schema";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const list = await db
    .select({
      id: offices.id,
      name: offices.name,
      latitude: offices.latitude,
      longitude: offices.longitude,
      radiusM: offices.radiusM,
    })
    .from(offices)
    .orderBy(asc(offices.name));

  return NextResponse.json({ data: list });
}
