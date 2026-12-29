import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { arrears, customers, users } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";

const assignSchema = z.object({
  newOfficerId: z
    .number({ message: "Petugas tujuan wajib dipilih." })
    .int("ID petugas tujuan tidak valid.")
    .positive("ID petugas tujuan tidak valid."),
});

function parseId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function PATCH(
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
  const arrearsId = parseId(rawId);

  if (!arrearsId) {
    return NextResponse.json(
      { error: "ID tunggakan tidak valid." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Data pemindahan tidak valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { newOfficerId } = parsed.data;

  try {
    const [existing] = await db
      .select({
        id: arrears.id,
        customerId: arrears.customerId,
        idpel: customers.idpel,
        blAkhir: arrears.blAkhir,
        officerId: arrears.officerId,
        oldOfficerName: users.name,
        oldOfficerUsername: users.username,
        oldCoordinatorId: users.coordinatorId,
      })
      .from(arrears)
      .innerJoin(customers, eq(arrears.customerId, customers.id))
      .innerJoin(users, eq(arrears.officerId, users.id))
      .where(and(eq(arrears.id, arrearsId), isNull(customers.deletedAt)))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Data tunggakan tidak ditemukan." },
        { status: 404 }
      );
    }

    // Periksa hak akses scope koordinator terhadap pemilik tunggakan asal
    if (
      actor.role === "koordinator" &&
      existing.oldCoordinatorId !== actor.id
    ) {
      return NextResponse.json(
        {
          error:
            "Anda hanya boleh memindahkan IDPEL milik petugas di bawah tim Anda sendiri.",
        },
        { status: 403 }
      );
    }

    const [targetOfficer] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        coordinatorId: users.coordinatorId,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, newOfficerId))
      .limit(1);

    if (
      !targetOfficer ||
      targetOfficer.role !== "petugas" ||
      !targetOfficer.isActive ||
      targetOfficer.deletedAt !== null
    ) {
      return NextResponse.json(
        {
          error:
            "Petugas tujuan harus berupa akun petugas yang masih aktif.",
        },
        { status: 400 }
      );
    }

    // Periksa hak akses scope koordinator terhadap petugas tujuan
    if (
      actor.role === "koordinator" &&
      targetOfficer.coordinatorId !== actor.id
    ) {
      return NextResponse.json(
        {
          error:
            "Anda hanya boleh memindahkan IDPEL ke sesama petugas di bawah tim Anda sendiri.",
        },
        { status: 403 }
      );
    }

    if (targetOfficer.id === existing.officerId) {
      return NextResponse.json(
        { error: "Petugas tujuan sama dengan petugas yang menangani saat ini." },
        { status: 400 }
      );
    }

    const updated = await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(arrears)
        .set({ officerId: targetOfficer.id })
        .where(eq(arrears.id, existing.id))
        .returning({
          id: arrears.id,
          customerId: arrears.customerId,
          officerId: arrears.officerId,
          blAkhir: arrears.blAkhir,
        });

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "update",
          entity: "arrears",
          entityId: existing.id,
          beforeData: {
            idpel: existing.idpel,
            bl_akhir: existing.blAkhir.trim(),
            officer_id: existing.officerId,
            officer_name: existing.oldOfficerName,
            coordinator_id: existing.oldCoordinatorId,
          },
          afterData: {
            idpel: existing.idpel,
            bl_akhir: existing.blAkhir.trim(),
            officer_id: targetOfficer.id,
            officer_name: targetOfficer.name,
            coordinator_id: targetOfficer.coordinatorId,
          },
        },
        tx
      );

      return saved;
    });

    return NextResponse.json({
      data: {
        ...updated,
        officerName: targetOfficer.name,
        officerUsername: targetOfficer.username,
        coordinatorId: targetOfficer.coordinatorId,
      },
      message: `IDPEL ${existing.idpel} berhasil dipindahkan ke ${targetOfficer.name}.`,
    });
  } catch (error) {
    console.error("Gagal memindahkan petugas IDPEL:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memindahkan petugas." },
      { status: 500 }
    );
  }
}
