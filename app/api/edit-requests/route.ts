import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import {
  parseEditRequestsListParams,
  queryEditRequestsList,
} from "@/lib/approvals/queries";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const url = new URL(request.url);
    const params = parseEditRequestsListParams(url.searchParams);
    const result = await queryEditRequestsList(guard.session.user, params);

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Gagal memuat daftar permintaan izin edit:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat daftar permintaan izin edit." },
      { status: 500 }
    );
  }
}
