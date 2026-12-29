import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { getCustomerDetail } from "@/lib/customers/queries";

function parseId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { id: rawId } = await context.params;
  const customerId = parseId(rawId);
  if (!customerId) {
    return NextResponse.json(
      { error: "ID pelanggan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const detail = await getCustomerDetail(guard.session.user, customerId);
    if (!detail) {
      return NextResponse.json(
        { error: "Data pelanggan tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { data: detail },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat detail pelanggan:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat detail pelanggan." },
      { status: 500 }
    );
  }
}
