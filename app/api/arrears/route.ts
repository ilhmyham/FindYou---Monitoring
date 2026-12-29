import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import {
  parseListParams,
  queryCustomerArrearsList,
} from "@/lib/customers/queries";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseListParams(searchParams);
    const result = await queryCustomerArrearsList(guard.session.user, params);

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Gagal memuat daftar tunggakan:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat daftar tunggakan." },
      { status: 500 }
    );
  }
}
