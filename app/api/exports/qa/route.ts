import { NextResponse } from "next/server";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { createQaExcelWebStream } from "@/lib/qa/export-excel";
import { parseQaParams } from "@/lib/qa/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildFilenameTimestampWib(): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}`;
}

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseQaParams(searchParams);
    const stream = createQaExcelWebStream(guard.session.user, params);
    const filename = `rekap-qa-pln-${buildFilenameTimestampWib()}.xlsx`;

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[GET /api/exports/qa]", err);
    return NextResponse.json(
      { error: "Gagal mengekspor data QA ke berkas Excel." },
      { status: 500 }
    );
  }
}
