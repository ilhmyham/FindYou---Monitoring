import { NextResponse } from "next/server";
import { db } from "@/db";
import { writeAuditLog } from "@/lib/audit";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import {
  getOperationalSettings,
  saveOperationalSettings,
  updateOperationalSettingsSchema,
} from "@/lib/settings/config";

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  try {
    const data = await getOperationalSettings();
    return NextResponse.json(
      { data },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal memuat pengaturan sistem:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memuat pengaturan sistem." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const parsed = updateOperationalSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Data pengaturan tidak valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const updated = await db.transaction(async (tx) => {
      const { before, after } = await saveOperationalSettings(parsed.data, tx);

      await writeAuditLog(
        {
          actorId: guard.session.user.id,
          action: "update",
          entity: "settings",
          entityId: "operational_settings",
          beforeData: before as unknown as Record<string, unknown>,
          afterData: after as unknown as Record<string, unknown>,
        },
        tx
      );

      return after;
    });

    return NextResponse.json({ data: updated });
  } catch (error) {
    console.error("Gagal memperbarui pengaturan sistem:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan pengaturan sistem." },
      { status: 500 }
    );
  }
}
