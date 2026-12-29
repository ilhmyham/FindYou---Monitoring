import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  arrears,
  customers,
  editRequests,
  reports,
  users,
  type RequestStatus,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { canActorDecideForCoordinator } from "@/lib/approvals/queries";

const decideBodySchema = z.object({
  decision: z.enum(["disetujui", "ditolak"], {
    message: "Keputusan izin edit harus bernilai 'disetujui' atau 'ditolak'.",
  }),
  note: z
    .string()
    .trim()
    .max(500, "Catatan keputusan maksimal 500 karakter.")
    .optional()
    .nullable(),
});

function parsePositiveId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

type DecideTxResult =
  | { kind: "not_found" }
  | { kind: "forbidden" }
  | { kind: "report_approved" }
  | { kind: "conflict"; currentStatus: RequestStatus }
  | {
      kind: "ok";
      editRequest: {
        id: number;
        reportId: string;
        requestedBy: number;
        reason: string;
        status: RequestStatus;
        decidedBy: number | null;
        decidedAt: string | null;
      };
    };

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const actor = guard.session.user;
  const { id: rawId } = await context.params;
  const requestId = parsePositiveId(rawId);

  if (!requestId) {
    return NextResponse.json(
      { error: "Parameter ID permintaan izin edit tidak valid." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = decideBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Payload keputusan izin edit tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { decision } = parsed.data;
    const trimmedNote = (parsed.data.note ?? "").trim();
    const normalizedNote = trimmedNote.length > 0 ? trimmedNote : null;
    const now = new Date();

    const result: DecideTxResult = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: editRequests.id,
          reportId: editRequests.reportId,
          requestedBy: editRequests.requestedBy,
          reason: editRequests.reason,
          status: editRequests.status,
          coordinatorId: users.coordinatorId,
          customerId: customers.id,
          idpel: customers.idpel,
        })
        .from(editRequests)
        .innerJoin(reports, eq(editRequests.reportId, reports.id))
        .innerJoin(arrears, eq(reports.arrearsId, arrears.id))
        .innerJoin(customers, eq(arrears.customerId, customers.id))
        .innerJoin(users, eq(reports.officerId, users.id))
        .where(and(eq(editRequests.id, requestId), isNull(customers.deletedAt)))
        .limit(1);

      if (!existing) {
        return { kind: "not_found" };
      }

      // Periksa otorisasi lintas Koordinator di server
      if (!canActorDecideForCoordinator(actor, existing.coordinatorId)) {
        return { kind: "forbidden" };
      }

      // Kunci baris laporan terkait agar tidak berpacu dengan pengesahan laporan
      const [lockedReport] = await tx
        .select({
          id: reports.id,
          reviewStatus: reports.reviewStatus,
        })
        .from(reports)
        .where(eq(reports.id, existing.reportId))
        .for("update")
        .limit(1);

      if (!lockedReport) {
        return { kind: "not_found" };
      }

      if (lockedReport.reviewStatus === "disahkan") {
        return { kind: "report_approved" };
      }

      // Update kondisional WHERE id = $1 AND status = 'menunggu' untuk cegah race condition / double-click
      const [updated] = await tx
        .update(editRequests)
        .set({
          status: decision,
          decidedBy: actor.id,
          decidedAt: now,
        })
        .where(
          and(
            eq(editRequests.id, requestId),
            eq(editRequests.status, "menunggu")
          )
        )
        .returning();

      if (!updated) {
        const [latest] = await tx
          .select({ status: editRequests.status })
          .from(editRequests)
          .where(eq(editRequests.id, requestId))
          .limit(1);
        return {
          kind: "conflict",
          currentStatus: latest?.status ?? existing.status,
        };
      }

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "update",
          entity: "edit_requests",
          entityId: requestId,
          beforeData: {
            status: "menunggu",
            decidedBy: null,
            decidedAt: null,
            reportId: existing.reportId,
            requestedBy: existing.requestedBy,
            idpel: existing.idpel,
          },
          afterData: {
            status: decision,
            decidedBy: actor.id,
            decidedAt: now.toISOString(),
            reportId: existing.reportId,
            requestedBy: existing.requestedBy,
            idpel: existing.idpel,
            decisionNote: normalizedNote,
          },
        },
        tx
      );

      return {
        kind: "ok",
        editRequest: {
          id: updated.id,
          reportId: updated.reportId,
          requestedBy: updated.requestedBy,
          reason: updated.reason,
          status: updated.status,
          decidedBy: updated.decidedBy,
          decidedAt: updated.decidedAt ? updated.decidedAt.toISOString() : null,
        },
      };
    });

    switch (result.kind) {
      case "not_found":
        return NextResponse.json(
          { error: "Permintaan izin edit tidak ditemukan." },
          { status: 404 }
        );
      case "forbidden":
        return NextResponse.json(
          {
            error:
              "Anda hanya dapat memutuskan permintaan izin edit milik petugas di bawah tim Anda sendiri.",
            code: "EDIT_REQUEST_DECIDE_FORBIDDEN",
          },
          { status: 403 }
        );
      case "report_approved":
        return NextResponse.json(
          {
            error:
              "Laporan terkait sudah disahkan sehingga permintaan izin edit tidak dapat diproses lagi.",
            code: "REPORT_ALREADY_APPROVED",
          },
          { status: 409 }
        );
      case "conflict":
        return NextResponse.json(
          {
            error: `Permintaan izin edit ini sudah diputuskan sebelumnya (status saat ini: ${result.currentStatus}).`,
            code: "EDIT_REQUEST_ALREADY_DECIDED",
            currentStatus: result.currentStatus,
          },
          { status: 409 }
        );
      case "ok":
        return NextResponse.json(
          {
            data: result.editRequest,
            message:
              decision === "disetujui"
                ? "Permintaan izin edit tambahan berhasil disetujui. Petugas kini dapat melakukan 1x edit tambahan."
                : "Permintaan izin edit tambahan telah ditolak.",
          },
          { headers: { "Cache-Control": "no-store" } }
        );
    }
  } catch (error) {
    console.error("Gagal memutuskan permintaan izin edit:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan keputusan izin edit." },
      { status: 500 }
    );
  }
}
