import { NextResponse } from "next/server";
import { z } from "zod";
import { runAnomalyCheck } from "@/lib/anomalies/detector";
import { writeAuditLog } from "@/lib/audit";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";

const scanBodySchema = z.object({
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format date harus YYYY-MM-DD (WIB).")
    .optional(),
  nowIso: z.string().trim().min(1).optional(),
});

export async function POST(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const rawText = await request.text();
    let parsedBody: z.infer<typeof scanBodySchema> = {};

    if (rawText.trim() !== "") {
      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        return NextResponse.json(
          { error: "Payload JSON tidak valid." },
          { status: 400 }
        );
      }
      const parsed = scanBodySchema.safeParse(json);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error:
              parsed.error.issues[0]?.message ??
              "Parameter pemindaian anomali tidak valid.",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }
      parsedBody = parsed.data;
    }

    let referenceNow = new Date();
    if (parsedBody.nowIso) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json(
          {
            error:
              "Parameter simulasi nowIso tidak diizinkan pada lingkungan produksi.",
          },
          { status: 400 }
        );
      }
      const parsedDate = new Date(parsedBody.nowIso);
      if (Number.isNaN(parsedDate.getTime())) {
        return NextResponse.json(
          { error: "Format nowIso tidak valid (gunakan ISO-8601 UTC)." },
          { status: 400 }
        );
      }
      referenceNow = parsedDate;
    }

    const result = await runAnomalyCheck({
      workDate: parsedBody.date,
      now: referenceNow,
    });

    await writeAuditLog({
      actorId: guard.session.user.id,
      action: "create",
      entity: "anomaly_scans",
      entityId: result.workDate,
      afterData: {
        workDate: result.workDate,
        checkedAt: result.checkedAt,
        simulatedNow: Boolean(parsedBody.nowIso),
        officersScanned: result.officersScanned,
        openAttendancesScanned: result.openAttendancesScanned,
        totalDetected: result.totalDetected,
        totalInserted: result.totalInserted,
        totalSkippedDuplicates: result.totalSkippedDuplicates,
        byType: result.byType,
      },
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    console.error("Gagal menjalankan pemindaian anomali:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menjalankan pemeriksaan anomali." },
      { status: 500 }
    );
  }
}
