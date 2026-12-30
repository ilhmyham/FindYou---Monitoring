import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { offices } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";

const updateOfficeSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Nama kantor minimal 2 karakter.")
      .max(160, "Nama kantor maksimal 160 karakter.")
      .optional(),
    latitude: z
      .number()
      .finite("Latitude harus berupa angka valid.")
      .min(-90, "Latitude minimal -90.")
      .max(90, "Latitude maksimal 90.")
      .optional(),
    longitude: z
      .number()
      .finite("Longitude harus berupa angka valid.")
      .min(-180, "Longitude minimal -180.")
      .max(180, "Longitude maksimal 180.")
      .optional(),
    radiusM: z
      .number()
      .int("Radius kantor harus berupa bilangan bulat.")
      .min(10, "Radius kantor minimal 10 meter.")
      .max(5000, "Radius kantor maksimal 5000 meter.")
      .optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Minimal satu field kantor harus diubah.",
  });

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { id: rawId } = await context.params;
  const officeId = Number(rawId);
  if (!Number.isInteger(officeId) || officeId <= 0) {
    return NextResponse.json(
      { error: "Parameter ID kantor tidak valid." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = updateOfficeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Data kantor tidak valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: offices.id,
          name: offices.name,
          latitude: offices.latitude,
          longitude: offices.longitude,
          radiusM: offices.radiusM,
        })
        .from(offices)
        .where(eq(offices.id, officeId))
        .limit(1);

      if (!existing) {
        return null;
      }

      const [updated] = await tx
        .update(offices)
        .set({
          name: parsed.data.name ?? existing.name,
          latitude: parsed.data.latitude ?? existing.latitude,
          longitude: parsed.data.longitude ?? existing.longitude,
          radiusM: parsed.data.radiusM ?? existing.radiusM,
        })
        .where(eq(offices.id, officeId))
        .returning({
          id: offices.id,
          name: offices.name,
          latitude: offices.latitude,
          longitude: offices.longitude,
          radiusM: offices.radiusM,
        });

      await writeAuditLog(
        {
          actorId: guard.session.user.id,
          action: "update",
          entity: "offices",
          entityId: officeId,
          beforeData: existing,
          afterData: updated,
        },
        tx
      );

      return updated;
    });

    if (!result) {
      return NextResponse.json(
        { error: "Data kantor tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ data: result });
  } catch (error) {
    console.error("Gagal memperbarui data kantor:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan data kantor." },
      { status: 500 }
    );
  }
}
