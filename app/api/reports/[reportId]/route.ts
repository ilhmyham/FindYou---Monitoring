import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { getReportDetailById } from "@/lib/approvals/queries";
import { UUID_REGEX } from "@/lib/mobile/validation";

export async function GET(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { reportId: rawId } = await context.params;
  const reportId = rawId.toLowerCase();

  if (!UUID_REGEX.test(reportId)) {
    return NextResponse.json(
      { error: "Parameter ID laporan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const detail = await getReportDetailById(guard.session.user, reportId);
    if (!detail) {
      return NextResponse.json(
        { error: "Laporan lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { data: detail },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat detail laporan pengesahan:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat detail laporan." },
      { status: 500 }
    );
  }
}
