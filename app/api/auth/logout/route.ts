import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  clearWebSessionCookie,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await revokeSessionByToken(token);
    }
    await clearWebSessionCookie();
    return NextResponse.json({ message: "Berhasil keluar." });
  } catch (error) {
    console.error("Error saat logout:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat keluar dari sistem." },
      { status: 500 }
    );
  }
}
