import { NextResponse } from "next/server";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import { queryReconciliationList } from "@/lib/reconciliation/queries";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  try {
    const result = await queryReconciliationList({
      q: searchParams.get("q"),
      approvalStatus: searchParams.get("approvalStatus"),
      matchStatus: searchParams.get("matchStatus"),
      dateFrom: searchParams.get("dateFrom"),
      dateTo: searchParams.get("dateTo"),
      page: searchParams.get("page"),
      pageSize: searchParams.get("pageSize"),
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("[Reconciliation GET] Gagal memuat daftar rekonsiliasi:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar rekonsiliasi pembayaran." },
      { status: 500 }
    );
  }
}
