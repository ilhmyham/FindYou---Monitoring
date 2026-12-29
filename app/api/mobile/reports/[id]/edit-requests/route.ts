import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { editRequests, reports } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireMobileSession } from "@/lib/auth/guards";
import { UUID_REGEX } from "@/lib/mobile/validation";

const createEditRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Alasan permintaan edit minimal 3 karakter")
    .max(500, "Alasan permintaan edit maksimal 500 karakter"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireMobileSession(request);
  if (!guard.ok) return guard.response;

  const officerId = guard.session.user.id;
  const { id: rawReportId } = await context.params;
  const reportId = rawReportId.toLowerCase();

  if (!UUID_REGEX.test(reportId)) {
    return NextResponse.json(
      { error: "Parameter ID laporan harus berupa UUID yang valid." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = createEditRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Alasan permintaan edit wajib diisi.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { reason } = parsed.data;

    const [report] = await db
      .select({
        id: reports.id,
        officerId: reports.officerId,
        reviewStatus: reports.reviewStatus,
      })
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);

    if (!report) {
      return NextResponse.json(
        { error: "Laporan tidak ditemukan." },
        { status: 404 }
      );
    }

    if (report.officerId !== officerId) {
      return NextResponse.json(
        {
          error:
            "Anda tidak memiliki izin mengajukan permintaan edit untuk laporan milik petugas lain.",
          code: "REPORT_FORBIDDEN",
        },
        { status: 403 }
      );
    }

    if (report.reviewStatus === "disahkan") {
      return NextResponse.json(
        {
          error:
            "Laporan yang sudah disahkan tidak dapat diajukan izin edit tambahan.",
          code: "REPORT_ALREADY_APPROVED",
        },
        { status: 409 }
      );
    }

    const [pendingExisting] = await db
      .select({ id: editRequests.id })
      .from(editRequests)
      .where(
        and(
          eq(editRequests.reportId, reportId),
          eq(editRequests.status, "menunggu")
        )
      )
      .limit(1);

    if (pendingExisting) {
      return NextResponse.json(
        {
          error:
            "Sudah ada permintaan izin edit yang menunggu persetujuan Koordinator untuk laporan ini.",
          code: "EDIT_REQUEST_ALREADY_PENDING",
        },
        { status: 409 }
      );
    }

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(editRequests)
        .values({
          reportId,
          requestedBy: officerId,
          reason,
          status: "menunggu",
        })
        .returning();

      await writeAuditLog(
        {
          actorId: officerId,
          action: "create",
          entity: "edit_requests",
          entityId: inserted.id,
          afterData: {
            id: inserted.id,
            reportId,
            requestedBy: officerId,
            reason,
            status: inserted.status,
          },
        },
        tx
      );

      return inserted;
    });

    return NextResponse.json(
      {
        editRequest: {
          id: created.id,
          reportId: created.reportId,
          requestedBy: created.requestedBy,
          reason: created.reason,
          status: created.status,
          decidedBy: created.decidedBy,
          decidedAt: created.decidedAt ? created.decidedAt.toISOString() : null,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error saat mengajukan permintaan edit mobile:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mengajukan permintaan izin edit." },
      { status: 500 }
    );
  }
}
