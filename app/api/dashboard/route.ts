import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import {
  parseDashboardParams,
  queryDashboardData,
} from "@/lib/dashboard/queries";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseDashboardParams(searchParams);
    const data = await queryDashboardData(guard.session.user, params);
    return NextResponse.json({ data });
  } catch (err) {
    console.error("[GET /api/dashboard]", err);
    return NextResponse.json(
      { error: "Gagal memuat data ringkasan dashboard." },
      { status: 500 }
    );
  }
}
