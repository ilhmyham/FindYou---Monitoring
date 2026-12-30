import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { anomalies, users } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";

const handleAnomalySchema = z.object({
  note: z
    .string()
    .trim()
    .min(1, "Catatan penanganan anomali wajib diisi.")
    .max(1000, "Catatan penanganan maksimal 1000 karakter."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { id: rawId } = await context.params;
  const anomalyId = Number(rawId);
  if (!Number.isInteger(anomalyId) || anomalyId <= 0) {
    return NextResponse.json(
      { error: "Parameter ID anomali tidak valid." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = handleAnomalySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Payload penanganan tidak valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const actor = guard.session.user;

  try {
    const [existing] = await db
      .select({
        id: anomalies.id,
        officerId: anomalies.officerId,
        type: anomalies.type,
        startedAt: anomalies.startedAt,
        handledBy: anomalies.handledBy,
        handledAt: anomalies.handledAt,
        note: anomalies.note,
        coordinatorId: users.coordinatorId,
        officerName: users.name,
      })
      .from(anomalies)
      .innerJoin(users, eq(anomalies.officerId, users.id))
      .where(eq(anomalies.id, anomalyId))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Data anomali tidak ditemukan." },
        { status: 404 }
      );
    }

    // RBAC: Koordinator hanya boleh menandai anomali petugas bawahannya sendiri
    if (
      actor.role === "koordinator" &&
      existing.coordinatorId !== actor.id
    ) {
      return NextResponse.json(
        {
          error:
            "Anda hanya dapat menangani anomali milik petugas di bawah koordinasi Anda.",
        },
        { status: 403 }
      );
    }

    const now = new Date();

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(anomalies)
        .set({
          handledBy: actor.id,
          handledAt: now,
          note: parsed.data.note,
        })
        .where(and(eq(anomalies.id, anomalyId), isNull(anomalies.handledAt)))
        .returning();

      if (!row) {
        return null;
      }

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "update",
          entity: "anomalies",
          entityId: row.id,
          beforeData: {
            id: existing.id,
            officerId: existing.officerId,
            type: existing.type,
            startedAt: existing.startedAt.toISOString(),
            handledBy: existing.handledBy,
            handledAt: existing.handledAt
              ? existing.handledAt.toISOString()
              : null,
            note: existing.note,
          },
          afterData: {
            id: row.id,
            officerId: row.officerId,
            type: row.type,
            startedAt: row.startedAt.toISOString(),
            handledBy: row.handledBy,
            handledAt: row.handledAt ? row.handledAt.toISOString() : null,
            note: row.note,
          },
        },
        tx
      );

      return row;
    });

    if (!updated) {
      return NextResponse.json(
        {
          error: "Anomali ini sudah ditangani sebelumnya.",
          code: "ANOMALY_ALREADY_HANDLED",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      data: {
        id: updated.id,
        officerId: updated.officerId,
        type: updated.type,
        startedAt: updated.startedAt.toISOString(),
        handledBy: updated.handledBy,
        handlerName: actor.name,
        handledAt: updated.handledAt ? updated.handledAt.toISOString() : null,
        note: updated.note,
      },
    });
  } catch (error) {
    console.error("Gagal menangani anomali:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan penanganan anomali." },
      { status: 500 }
    );
  }
}
