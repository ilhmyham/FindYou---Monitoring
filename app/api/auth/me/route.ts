import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/guards";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, { channels: ["web"] });
  if (!guard.ok) return guard.response;

  return NextResponse.json({
    user: guard.session.user,
  });
}
