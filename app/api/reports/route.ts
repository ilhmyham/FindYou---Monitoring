import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import {
  parseReportsListParams,
  queryReportsList,
} from "@/lib/approvals/queries";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const url = new URL(request.url);
    const params = parseReportsListParams(url.searchParams);
    const result = await queryReportsList(guard.session.user, params);

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Gagal memuat daftar laporan pengesahan:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat daftar laporan lapangan." },
      { status: 500 }
    );
  }
}
