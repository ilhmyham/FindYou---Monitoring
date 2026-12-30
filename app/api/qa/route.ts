import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { parseQaParams, queryQaPage } from "@/lib/qa/queries";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseQaParams(searchParams);
    const result = await queryQaPage(guard.session.user, params);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[GET /api/qa]", err);
    return NextResponse.json(
      { error: "Gagal memuat data Tabel QA." },
      { status: 500 }
    );
  }
}
