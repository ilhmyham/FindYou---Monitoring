import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { queryCustomerFilterOptions } from "@/lib/customers/queries";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const filters = await queryCustomerFilterOptions();
    return NextResponse.json(
      { data: filters },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat opsi filter pelanggan:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat opsi filter pelanggan." },
      { status: 500 }
    );
  }
}
