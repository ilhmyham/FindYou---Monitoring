import { NextResponse } from "next/server";
import { requireMobileSession } from "@/lib/auth/guards";
import { revokeSessionByToken } from "@/lib/auth/session";

export async function POST(request: Request) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  try {
    await revokeSessionByToken(guard.token);
    return NextResponse.json({ message: "Berhasil keluar dari sesi mobile." });
  } catch (error) {
    console.error("Error saat mobile logout:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mencabut sesi mobile." },
      { status: 500 }
    );
  }
}
